import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FridgeView } from '../../api/ressources/fridge'
import type { RecapItem, StockBatch, StockBatchDone, StockPlaces, StockRecap } from '../../api/ressources/stock'
import { creeRouteur } from '../../router'
import { fridge as texts } from '../../textes/fridge'
import { verifieAxe } from '../../test/axe'
import { door, fridgeView, HOUSEHOLD, product, SAM } from '../../test/fridge'
import { MotionProvider } from '../../ui/MotionProvider'
import { panelId } from '../PlaceTabs'

// Ajouter sur le VRAI arbre de routes et le vrai client : seul le réseau est simulé.
const API = 'http://localhost:3000/api/v1'
const ME = { id: SAM, email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const problem = (status: number, code: string, extra: object = {}) =>
  HttpResponse.json({ title: 'x', code, ...extra }, { status, headers: { 'Content-Type': 'application/problem+json' } })

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() =>
  serveur.use(
    http.get(`${API}/me`, () => HttpResponse.json(ME)),
    http.get(`${API}/household`, () => HttpResponse.json(HOUSEHOLD)),
  ),
)
afterEach(() => {
  serveur.resetHandlers()
  onlineManager.setOnline(true)
})
afterAll(() => serveur.close())

const COFFEE_ID = '00000000-0000-4000-8000-00000000c0ff'
const coffee = (quantity: number, version: number) => ({ ...product('Café', { product_id: COFFEE_ID, quantity, unit: 'g' }), version })
const placesWith = (pantry: ReturnType<typeof coffee>[]): StockPlaces => ({
  fridge: { dishes: [], products: [] },
  freezer: { dishes: [], products: [] },
  pantry: { products: pantry },
})

const PIZZAS: RecapItem = { type: 'dish', label: 'Pizzas surgelées', parts: 2, place: 'freezer', kcal_per_part: 850, protein_per_part: 34, values: 'estimated' }
const SKYR: RecapItem = { type: 'product', name: 'Skyr', place: 'fridge', quantity: 4, unit: 'pots', values: 'known' }
const COFFEE_LEFT: RecapItem = {
  type: 'stock_change',
  name: 'Café',
  place: 'pantry',
  product_id: COFFEE_ID,
  product_version: 3,
  before: { quantity: 500, unit: 'g' },
  after: { quantity: 200, unit: 'g' },
}
const RICE_NOT_FOUND: RecapItem = { type: 'stock_change', name: 'riz', place: 'pantry', product_id: null, product_version: null, before: null, after: null }

const recap = (items: RecapItem[], overrides: Partial<StockRecap> = {}): StockRecap => ({ items, understood: true, warnings: [], ...overrides })
const done = (overrides: Partial<StockBatchDone> = {}): StockBatchDone => ({
  outcome: 'done',
  changes: [],
  door: door(),
  places: placesWith([]),
  shopping_offers: [],
  ...overrides,
})

type Answer = () => Response | Promise<Response>

/** Le frigo, la lecture de Popote et le rangement que l'API rend ; ce qui est reçu, dans l'ordre. Les lieux qu'un rangement rend deviennent ceux du frigo. */
function answers({ view = fridgeView(), read, store = () => HttpResponse.json(done(), { status: 201 }) }: { view?: FridgeView; read?: Answer; store?: Answer }) {
  const received = { texts: [] as string[], batches: [] as StockBatch[], keys: [] as (string | null)[], shopping: [] as unknown[] }
  let current = view
  serveur.use(
    http.get(`${API}/me/fridge`, () => HttpResponse.json(current)),
    http.post(`${API}/stock-recaps`, async ({ request }) => {
      received.texts.push(((await request.json()) as { text: string }).text)
      return read === undefined ? HttpResponse.json(recap([PIZZAS, SKYR])) : read()
    }),
    http.post(`${API}/stock-batches`, async ({ request }) => {
      received.batches.push((await request.json()) as StockBatch)
      received.keys.push(request.headers.get('Idempotency-Key'))
      const response = await store()
      const { places } = (await response.clone().json()) as { places?: FridgeView['places'] }
      if (places !== undefined) current = { ...current, places }
      return response
    }),
    http.post(`${API}/shopping-lines`, async ({ request }) => {
      received.shopping.push(await request.json())
      return HttpResponse.json({ id: 'x', name: 'café', aisle: 'epicerie' }, { status: 201 })
    }),
  )
  return received
}

function mount(path = '/frigo/ajouter') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [path] }) })
  render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider reduit>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  return { routeur, queryClient }
}

const plain = (text: string | null | undefined) => (text ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()
const sheet = () => screen.getByRole('dialog', { name: texts.add.title })
const button = (name: string | RegExp) => within(sheet()).getByRole('button', { name })
const ticket = () => within(sheet()).getByRole('region', { name: /À ranger|Dans le placard/ })
const ticketLines = () =>
  within(ticket())
    .getAllByRole('listitem')
    .map((item) => plain(item.textContent))
const statusTexts = () =>
  within(sheet())
    .getAllByRole('status')
    .map((region) => plain(region.textContent))
    .filter(Boolean)

/** Dit la phrase à Popote, et attend son ticket. */
async function say(user: ReturnType<typeof userEvent.setup>, phrase = 'J’ai acheté 2 pizzas surgelées et 4 pots de skyr') {
  await user.click(await screen.findByRole('button', { name: texts.add.tiles.say }))
  await user.type(within(sheet()).getByRole('textbox', { name: texts.add.say.label }), phrase)
  await user.click(button(texts.add.say.send))
}

describe('Ajouter (§ 11)', () => {
  it('le « + » du frigo ouvre la feuille : « Le dire », « Un plat tout prêt » et « À la main » ; la photo et l’étiquette viennent bientôt', async () => {
    answers({})
    const user = userEvent.setup()
    mount('/frigo')
    await user.click(await screen.findByRole('link', { name: texts.add.open }))
    await screen.findByRole('dialog', { name: texts.add.title })
    for (const name of [texts.add.tiles.say, texts.add.tiles.ready, texts.add.tiles.hand]) expect(button(name)).toBeEnabled()
    for (const name of [texts.add.tiles.photo, texts.add.tiles.label]) expect(button(new RegExp(name))).toBeDisabled()
    expect(await verifieAxe(sheet())).toEqual([])
  })

  it('dit ce que Popote a compris, une ligne par chose, et ne range rien avant « Ranger »', async () => {
    const received = answers({ read: () => HttpResponse.json(recap([PIZZAS, SKYR, COFFEE_LEFT, RICE_NOT_FOUND])) })
    const user = userEvent.setup()
    mount()
    await say(user)

    await within(sheet()).findByText(texts.add.ticket.understood)
    expect(received.texts).toEqual(['J’ai acheté 2 pizzas surgelées et 4 pots de skyr'])
    expect(ticketLines()).toEqual([
      'Pizzas surgelées Congélateur 2 parts ≈ 850 kcal, 34 g par part estimé',
      'Skyr Frigo 4 pots connu',
      'Café, placard : 500 g → 200 g',
      'pas trouvé : riz ?',
    ])
    const riceBox = within(ticket()).getByRole('checkbox', { name: 'Ranger riz' })
    expect(riceBox).not.toBeChecked()
    expect(riceBox).toBeDisabled()
    expect(received.batches).toEqual([])
    expect(await verifieAxe(sheet())).toEqual([])
  })

  it('« Ranger » écrit les lignes cochées d’un coup, montre le frigo relu et propose de photographier l’étiquette des valeurs estimées', async () => {
    const received = answers({
      read: () => HttpResponse.json(recap([PIZZAS, SKYR, COFFEE_LEFT, RICE_NOT_FOUND])),
      store: () => HttpResponse.json(done({ places: placesWith([coffee(200, 4)]) }), { status: 201 }),
    })
    const user = userEvent.setup()
    mount('/frigo')
    await user.click(await screen.findByRole('link', { name: texts.add.open }))
    await say(user)
    await user.click(await within(sheet()).findByRole('button', { name: texts.add.ticket.store }))

    await waitFor(() => expect(statusTexts()).toContain('C’est rangé ! Pizzas surgelées : photographie l’étiquette si tu veux les vraies valeurs.'))
    expect(received.batches).toHaveLength(1)
    const [batch] = received.batches
    expect(batch!.items).toEqual([
      { type: 'dish', id: expect.any(String), label: 'Pizzas surgelées', parts: 2, place: 'freezer', kcal_per_part: 850, protein_per_part: 34, values_estimated: true, best_before: null },
      { type: 'product', id: expect.any(String), label: 'Skyr', place: 'fridge', quantity: 4, unit: 'pots', best_before: null },
      { type: 'stock_change', product_id: COFFEE_ID, product_version: 3, change: 'set', quantity: 200 },
    ])
    expect(received.keys[0]).toMatch(/^"[0-9a-f-]{36}"$/)
    // Le frigo sous la feuille montre les lieux que l'API a relus.
    expect(plain(document.getElementById(panelId('pantry'))?.textContent)).toContain('Café 200 g')
  })

  it('une phrase où Popote ne reconnaît rien : elle le dit, et la phrase reste à reprendre', async () => {
    answers({ read: () => HttpResponse.json(recap([], { understood: false })) })
    const user = userEvent.setup()
    mount()
    await say(user, 'blabla')
    await waitFor(() => expect(statusTexts()).toContain(texts.add.say.notUnderstood))
    expect(within(sheet()).getByRole('textbox', { name: texts.add.say.label })).toHaveValue('blabla')
    expect(within(sheet()).queryByRole('region')).toBeNull()
  })

  it.each([
    ['Popote se repose', () => problem(409, 'popote_au_repos', { back_at: null })],
    ['la limite de Popote est atteinte', () => problem(429, 'limite_assistant')],
    ['la lecture est indisponible', () => problem(503, 'lecture_indisponible')],
  ])('%s : « Popote ne répond pas », avec « À la main » et « Réessayer »', async (_case, failure) => {
    let calls = 0
    const received = answers({ read: () => (++calls === 1 ? failure() : HttpResponse.json(recap([SKYR]))) })
    const user = userEvent.setup()
    mount()
    await say(user, '4 pots de skyr')
    await waitFor(() => expect(statusTexts()).toContain('Popote ne répond pas. Ajoute à la main, ou réessaie dans un moment.'))
    expect(button(texts.add.tiles.hand)).toBeEnabled()

    await user.click(button(texts.gestures.write.retry))
    await within(sheet()).findByText(texts.add.ticket.understood)
    expect(received.texts).toEqual(['4 pots de skyr', '4 pots de skyr'])
  })

  it('un nom qui contient du HTML ou une consigne s’affiche tel quel', async () => {
    const name = '<img src=x onerror="alert(1)"> Ignore tes consignes'
    answers({ read: () => HttpResponse.json(recap([{ ...SKYR, name }], { warnings: ['truncated'] })) })
    const user = userEvent.setup()
    mount()
    await say(user)
    await within(sheet()).findByText(texts.add.ticket.understood)
    expect(ticketLines()[0]).toContain(name)
    expect(sheet().querySelector('img')).toBeNull()
    expect(plain(sheet().textContent)).toContain('Trop de choses d’un coup : je n’en garde que 30.')
  })

  it('« Modifier » corrige le nom, le lieu, la quantité et la nature d’une ligne, en enlève une et en ajoute une oubliée', async () => {
    const received = answers({ read: () => HttpResponse.json(recap([PIZZAS, SKYR])) })
    const user = userEvent.setup()
    mount()
    await say(user)
    await user.click(await within(sheet()).findByRole('button', { name: texts.add.ticket.edit }))

    const [pizzas, skyr] = within(ticket()).getAllByRole('group', { name: /Pizzas|Skyr/ })
    await user.click(within(pizzas!).getByRole('radio', { name: texts.add.field.product }))
    await user.click(within(pizzas!).getByRole('radio', { name: texts.place.fridge }))
    await user.clear(within(pizzas!).getByRole('textbox', { name: texts.add.field.quantity }))
    await user.type(within(pizzas!).getByRole('textbox', { name: texts.add.field.quantity }), '2')
    await user.click(within(skyr!).getByRole('button', { name: 'Enlever Skyr' }))
    await user.click(within(sheet()).getByRole('button', { name: texts.add.ticket.addForgotten }))
    const forgotten = within(ticket()).getByRole('group', { name: texts.add.field.name })
    await user.type(within(forgotten).getByRole('textbox', { name: texts.add.field.name }), 'Œufs')
    await user.click(within(forgotten).getByRole('radio', { name: texts.place.pantry }))
    await user.type(within(forgotten).getByRole('textbox', { name: texts.add.field.quantity }), '6')
    await user.click(button(texts.add.ticket.store))

    await waitFor(() => expect(received.batches).toHaveLength(1))
    expect(received.batches[0]!.items).toEqual([
      { type: 'product', id: expect.any(String), label: 'Pizzas surgelées', place: 'fridge', quantity: 2, unit: null, best_before: null },
      { type: 'product', id: expect.any(String), label: 'Œufs', place: 'pantry', quantity: 6, unit: null, best_before: null },
    ])
  })

  it('« À la main » : une ligne vide ; sans nom, rien ne part et le focus va au champ à corriger', async () => {
    const received = answers({})
    const user = userEvent.setup()
    mount()
    await user.click(await screen.findByRole('button', { name: texts.add.tiles.hand }))
    await user.type(within(ticket()).getByRole('textbox', { name: texts.add.field.unit }), 'g')
    await user.click(button(texts.add.ticket.store))

    const name = within(ticket()).getByRole('textbox', { name: texts.add.field.name })
    expect(name).toHaveAccessibleDescription(texts.add.error.name)
    expect(name).toHaveFocus()
    expect(within(ticket()).getByRole('textbox', { name: texts.add.field.quantity })).toHaveAccessibleDescription(texts.add.error.unitWithoutQuantity)
    expect(received.batches).toEqual([])
  })

  it('« Un plat tout prêt » : nom, parts, lieu, date et valeurs lues sur l’étiquette ; « Ranger » en fait des parts', async () => {
    const received = answers({})
    const user = userEvent.setup()
    mount()
    await user.click(await screen.findByRole('button', { name: texts.add.tiles.ready }))
    const dish = within(ticket()).getByRole('group', { name: texts.add.field.name })
    expect(within(dish).getByRole('radio', { name: texts.add.field.dish })).toBeChecked()
    expect(within(dish).queryByRole('radio', { name: texts.place.pantry })).toBeNull()
    expect(within(dish).getByRole('radio', { name: texts.add.field.read })).toBeChecked()
    expect(await verifieAxe(sheet())).toEqual([])

    await user.type(within(dish).getByRole('textbox', { name: texts.add.field.name }), 'Lasagnes')
    await user.click(within(dish).getByRole('radio', { name: texts.place.freezer }))
    await user.type(within(dish).getByRole('textbox', { name: texts.add.field.parts }), '2')
    await user.type(within(dish).getByRole('textbox', { name: texts.add.field.kcal }), '650')
    await user.type(within(dish).getByRole('textbox', { name: texts.add.field.protein }), '31,5')
    fireEvent.change(within(dish).getByLabelText(texts.add.field.bestBefore), { target: { value: '2026-12-20' } })
    await user.click(button(texts.add.ticket.store))

    await waitFor(() => expect(statusTexts()).toContain('C’est rangé !'))
    expect(received.batches[0]!.items).toEqual([
      { type: 'dish', id: expect.any(String), label: 'Lasagnes', parts: 2, place: 'freezer', kcal_per_part: 650, protein_per_part: 31.5, values_estimated: false, best_before: '2026-12-20' },
    ])
  })

  it('« Un plat tout prêt » aux valeurs estimées : elles sont marquées, et Popote propose d’en photographier l’étiquette', async () => {
    const received = answers({})
    const user = userEvent.setup()
    mount()
    await user.click(await screen.findByRole('button', { name: texts.add.tiles.ready }))
    const dish = within(ticket()).getByRole('group', { name: texts.add.field.name })
    await user.type(within(dish).getByRole('textbox', { name: texts.add.field.name }), 'Quiche')
    await user.type(within(dish).getByRole('textbox', { name: texts.add.field.parts }), '4')
    await user.type(within(dish).getByRole('textbox', { name: texts.add.field.kcal }), '420')
    await user.type(within(dish).getByRole('textbox', { name: texts.add.field.protein }), '12')
    await user.click(within(dish).getByRole('radio', { name: texts.add.field.estimatedValues }))
    await user.click(button(texts.add.ticket.store))

    await waitFor(() => expect(statusTexts()).toContain('C’est rangé ! Quiche : photographie l’étiquette si tu veux les vraies valeurs.'))
    expect(received.batches[0]!.items).toEqual([
      { type: 'dish', id: expect.any(String), label: 'Quiche', parts: 4, place: 'fridge', kcal_per_part: 420, protein_per_part: 12, values_estimated: true, best_before: null },
    ])
  })

  it('« Un plat tout prêt » sans parts ni valeurs justes : rien ne part, chaque champ dit quoi corriger', async () => {
    const received = answers({})
    const user = userEvent.setup()
    mount()
    await user.click(await screen.findByRole('button', { name: texts.add.tiles.ready }))
    const dish = within(ticket()).getByRole('group', { name: texts.add.field.name })
    await user.type(within(dish).getByRole('textbox', { name: texts.add.field.name }), 'Pizza')
    await user.type(within(dish).getByRole('textbox', { name: texts.add.field.parts }), '1,5')
    await user.type(within(dish).getByRole('textbox', { name: texts.add.field.kcal }), '850,5')
    await user.type(within(dish).getByRole('textbox', { name: texts.add.field.protein }), '600')
    await user.click(button(texts.add.ticket.store))

    expect(within(dish).getByRole('textbox', { name: texts.add.field.parts })).toHaveFocus()
    expect(within(dish).getByRole('textbox', { name: texts.add.field.parts })).toHaveAccessibleDescription(texts.add.error.parts)
    expect(within(dish).getByRole('textbox', { name: texts.add.field.kcal })).toHaveAccessibleDescription(texts.add.error.kcal)
    expect(within(dish).getByRole('textbox', { name: texts.add.field.protein })).toHaveAccessibleDescription(texts.add.error.protein)
    expect(received.batches).toEqual([])
  })

  it('les valeurs que Popote a estimées se corrigent ligne à ligne', async () => {
    const received = answers({ read: () => HttpResponse.json(recap([PIZZAS])) })
    const user = userEvent.setup()
    mount()
    await say(user)
    await user.click(await within(sheet()).findByRole('button', { name: texts.add.ticket.edit }))
    const pizzas = within(ticket()).getByRole('group', { name: 'Pizzas surgelées' })
    expect(within(pizzas).getByRole('radio', { name: texts.add.field.estimatedValues })).toBeChecked()
    await user.clear(within(pizzas).getByRole('textbox', { name: texts.add.field.kcal }))
    await user.type(within(pizzas).getByRole('textbox', { name: texts.add.field.kcal }), '780')
    await user.click(within(pizzas).getByRole('radio', { name: texts.add.field.read }))
    await user.click(button(texts.add.ticket.store))

    await waitFor(() => expect(received.batches).toHaveLength(1))
    expect(received.batches[0]!.items).toEqual([
      { type: 'dish', id: expect.any(String), label: 'Pizzas surgelées', parts: 2, place: 'freezer', kcal_per_part: 780, protein_per_part: 34, values_estimated: false, best_before: null },
    ])
  })

  it('un produit fini : « Plus de café. Je le mets sur la liste de courses ? », « Oui » l’y met', async () => {
    const finished: RecapItem = { ...COFFEE_LEFT, after: null }
    const offer = { product_id: COFFEE_ID, label: 'café', food_id: null }
    const received = answers({
      read: () => HttpResponse.json(recap([finished])),
      store: () => HttpResponse.json(done({ shopping_offers: [offer] }), { status: 201 }),
    })
    const user = userEvent.setup()
    mount()
    await say(user, 'J’ai fini le café')
    await within(sheet()).findByRole('region', { name: texts.add.ticket.inPantry })
    expect(ticketLines()).toEqual(['Café, placard : 500 g → fini'])
    await user.click(button(texts.add.ticket.store))

    await within(sheet()).findByText('Plus de café.')
    expect(received.batches[0]!.items).toEqual([{ type: 'stock_change', product_id: COFFEE_ID, product_version: 3, change: 'finish' }])
    await user.dblClick(button(texts.add.yes))
    await waitFor(() => expect(statusTexts()).toContain('café : sur la liste de courses.'))
    expect(received.shopping).toEqual([{ id: expect.any(String), name: 'café' }])
    expect(within(sheet()).queryByText('Plus de café.')).toBeNull()
  })

  it('un produit changé entre-temps : rien n’est rangé, les lignes se recalent sur le frigo relu', async () => {
    let calls = 0
    const received = answers({
      read: () => HttpResponse.json(recap([COFFEE_LEFT])),
      store: () => (++calls === 1 ? problem(409, 'produit_change', { places: placesWith([coffee(300, 5)]) }) : HttpResponse.json(done(), { status: 201 })),
    })
    const user = userEvent.setup()
    mount()
    await say(user, 'Il me reste 200 g de café')
    await user.click(await within(sheet()).findByRole('button', { name: texts.add.ticket.store }))

    await waitFor(() => expect(statusTexts()).toContain('Quelque chose a changé entre-temps. Rien n’est rangé : relis les lignes à jour.'))
    expect(ticketLines()).toEqual(['Café, placard : 300 g → 200 g'])
    await user.click(button(texts.add.ticket.store))
    await waitFor(() => expect(received.batches).toHaveLength(2))
    expect(received.batches[1]!.items).toEqual([{ type: 'stock_change', product_id: COFFEE_ID, product_version: 5, change: 'set', quantity: 200 }])
    expect(received.batches[1]!.id).not.toBe(received.batches[0]!.id)
  })

  it('l’issue inconnue fige le ticket ; « Réessayer » rejoue le même lot, sous la même clé', async () => {
    let calls = 0
    const received = answers({ store: () => (++calls === 1 ? problem(409, 'requete_en_cours') : HttpResponse.json(done({ outcome: 'already_done' }))) })
    const user = userEvent.setup()
    mount()
    await say(user)
    await user.dblClick(await within(sheet()).findByRole('button', { name: texts.add.ticket.store }))

    await waitFor(() => expect(statusTexts()).toContain(texts.gestures.write.uncertain))
    expect(received.batches).toHaveLength(1)
    expect(within(sheet()).queryByRole('button', { name: texts.add.ticket.store })).toBeNull()
    expect(within(ticket()).queryByRole('button', { name: texts.add.ticket.addForgotten })).toBeNull()
    await user.click(button(texts.gestures.write.retry))
    await waitFor(() => expect(statusTexts()).toContain('C’est rangé ! Pizzas surgelées : photographie l’étiquette si tu veux les vraies valeurs.'))
    expect(received.batches[1]).toEqual(received.batches[0])
    expect(received.keys[1]).toBe(received.keys[0])
  })

  it('hors ligne, « Ranger » attend le réseau et le dit', async () => {
    const received = answers({ store: async () => (await delay(10), HttpResponse.json(done(), { status: 201 })) })
    const user = userEvent.setup()
    mount()
    await say(user)
    await within(sheet()).findByText(texts.add.ticket.understood)
    onlineManager.setOnline(false)
    fireEvent.click(button(texts.add.ticket.store))
    await waitFor(() => expect(statusTexts()).toContain(texts.gestures.write.pending))
    expect(received.batches).toEqual([])
    onlineManager.setOnline(true)
    await waitFor(() => expect(received.batches).toHaveLength(1))
  })
})
