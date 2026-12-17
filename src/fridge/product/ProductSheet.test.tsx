import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FridgeView } from '../../api/ressources/fridge'
import type { ProductChange, ProductDetail, StockPlaces } from '../../api/ressources/stock'
import { creeRouteur } from '../../router'
import { fridge as texts } from '../../textes/fridge'
import { verifieAxe } from '../../test/axe'
import { door, fridgeView, HOUSEHOLD, product, SAM } from '../../test/fridge'
import { DESKTOP, setViewport } from '../../test/viewport'
import { MotionProvider } from '../../ui/MotionProvider'
import { panelId } from '../PlaceTabs'

// La feuille d'un produit (§ 11.4) sur le VRAI arbre de routes et le vrai client : seul le réseau est simulé.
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

const coffee = (overrides: Partial<ProductDetail> = {}): ProductDetail => ({
  product_id: COFFEE_ID,
  version: 3,
  label: 'Café',
  quantity: 500,
  unit: 'g',
  due_on: '2027-03-01',
  to_check: false,
  place: 'pantry',
  freezable: false,
  ...overrides,
})

/** Les trois lieux, le produit rangé où il est ; vides sans lui. */
function placesWith(detail: ProductDetail | null): StockPlaces {
  const products = (place: ProductDetail['place']) =>
    detail === null || detail.place !== place
      ? []
      : [{ ...product(detail.label, { product_id: detail.product_id, quantity: detail.quantity, unit: detail.unit }), version: detail.version }]
  return { fridge: { dishes: [], products: products('fridge') }, freezer: { dishes: [], products: products('freezer') }, pantry: { products: products('pantry') } }
}

const saved = (detail: ProductDetail) => HttpResponse.json({ product: detail, places: placesWith(detail), door: door() })

const finished = () => ({
  outcome: 'done',
  finish_id: '00000000-0000-4000-8000-0000000f1415',
  undo_until: '2026-11-15T12:00:30Z',
  shopping_offer: { product_id: COFFEE_ID, label: 'café', food_id: null },
  places: placesWith(null),
  door: door(),
})

type Answer = () => Response | Promise<Response>

/** Le frigo, la feuille du produit et ses écritures ; ce qui est reçu, dans l'ordre. Les lieux qu'une écriture rend deviennent ceux du frigo. */
function answers({ detail = coffee(), read, change, finish, cancel }: { detail?: ProductDetail; read?: Answer; change?: Answer; finish?: Answer; cancel?: Answer } = {}) {
  const received = {
    changes: [] as ProductChange[],
    ifMatch: [] as (string | null)[],
    keys: [] as (string | null)[],
    finishes: [] as string[],
    cancellations: [] as string[],
    shopping: [] as unknown[],
  }
  let current: FridgeView = fridgeView({ places: placesWith(detail) })
  const follow = async (response: Response) => {
    const { places } = (await response.clone().json()) as { places?: StockPlaces }
    if (places !== undefined) current = { ...current, places }
    return response
  }
  serveur.use(
    http.get(`${API}/me/fridge`, () => HttpResponse.json(current)),
    http.get(`${API}/products/${COFFEE_ID}`, () => (read === undefined ? HttpResponse.json(detail) : read())),
    http.patch(`${API}/products/${COFFEE_ID}`, async ({ request }) => {
      received.changes.push((await request.json()) as ProductChange)
      received.ifMatch.push(request.headers.get('If-Match'))
      received.keys.push(request.headers.get('Idempotency-Key'))
      return follow(change === undefined ? saved(detail) : await change())
    }),
    http.post(`${API}/products/${COFFEE_ID}/finishes`, async ({ request }) => {
      received.finishes.push(((await request.json()) as { id: string }).id)
      received.keys.push(request.headers.get('Idempotency-Key'))
      return follow(finish === undefined ? HttpResponse.json(finished(), { status: 201 }) : await finish())
    }),
    http.post(`${API}/product-finishes/:finishId/cancellations`, async ({ params, request }) => {
      received.cancellations.push(params.finishId as string)
      received.keys.push(request.headers.get('Idempotency-Key'))
      const back = coffee({ version: 5 })
      return follow(cancel === undefined ? saved(back) : await cancel())
    }),
    http.post(`${API}/shopping-lines`, async ({ request }) => {
      received.shopping.push(await request.json())
      return HttpResponse.json({ id: 'x', name: 'café', aisle: 'epicerie' }, { status: 201 })
    }),
  )
  return received
}

function mount() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: ['/frigo'] }) })
  render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider reduit>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  return routeur
}

const plain = (text: string | null | undefined) => (text ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()
const sheet = () => screen.getByRole('dialog', { name: 'Café' })
const button = (name: string | RegExp) => within(sheet()).getByRole('button', { name })
const quantity = () => within(sheet()).getByRole('textbox', { name: texts.product.quantity })
const name = () => within(sheet()).getByRole('textbox', { name: texts.product.name })
const said = () =>
  within(sheet())
    .getAllByRole('status')
    .map((region) => plain(region.textContent))
    .filter(Boolean)
const shelf = (place: 'fridge' | 'freezer' | 'pantry') => plain(document.getElementById(panelId(place))?.textContent)

/** Ouvre le frigo sur le coin du produit, et touche le produit. */
async function touches(user: ReturnType<typeof userEvent.setup>, place: 'fridge' | 'pantry' = 'pantry') {
  const routeur = mount()
  await user.click(await screen.findByRole('tab', { name: texts.place[place] }))
  await touchesAgain(user, place)
  return routeur
}

const touchesAgain = async (user: ReturnType<typeof userEvent.setup>, place: 'fridge' | 'pantry' = 'pantry') =>
  user.click(await within(document.getElementById(panelId(place))!).findByRole('button', { name: /^Café/ }))

async function opens(user: ReturnType<typeof userEvent.setup>, place: 'fridge' | 'pantry' = 'pantry') {
  const routeur = await touches(user, place)
  await within(sheet()).findByRole('textbox', { name: texts.product.quantity })
  return routeur
}

describe('La feuille d’un produit (§ 11.4)', () => {
  it('toucher un produit ouvre sa feuille : la quantité en compteur, trois pastilles de lieu, la date', async () => {
    answers({ detail: coffee({ freezable: true }) })
    const user = userEvent.setup()
    await opens(user)

    expect(quantity()).toHaveValue('500')
    expect(within(sheet()).getByRole('radio', { name: texts.place.pantry })).toBeChecked()
    expect(within(sheet()).getAllByRole('radio').map((radio) => radio.getAttribute('value'))).toEqual(['fridge', 'freezer', 'pantry'])
    expect(within(sheet()).getByLabelText(texts.product.dueOn)).toHaveValue('2027-02-28')
    expect(await verifieAxe(sheet())).toEqual([])
  })

  it('le retour arrière du navigateur ferme la feuille et laisse sur le frigo ; fermée autrement, elle ne laisse pas de retour à faire', async () => {
    answers()
    const user = userEvent.setup()
    const routeur = await opens(user)

    act(() => routeur.history.back())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(routeur.state.location.pathname).toBe('/frigo')

    await touchesAgain(user)
    fireEvent(await screen.findByRole('dialog', { name: 'Café' }), new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(routeur.history.canGoBack()).toBe(false))
  })

  it('« Bon jusqu’au » nomme le dernier bon jour : l’API compte le jour où il cesse de l’être, la feuille passe de l’un à l’autre', async () => {
    const received = answers({ detail: coffee(), change: () => saved(coffee({ version: 4, due_on: '2027-03-11' })) })
    const user = userEvent.setup()
    await opens(user)

    fireEvent.change(within(sheet()).getByLabelText(texts.product.dueOn), { target: { value: '2027-03-10' } })
    await user.click(button(texts.product.save))

    await waitFor(() => expect(received.changes).toEqual([{ due_on: '2027-03-11' }]))
  })

  it('un produit décongelé n’a pas la pastille « Congélateur » ; un produit à vérifier le dit', async () => {
    answers({ detail: coffee({ place: 'fridge', to_check: true }) })
    const user = userEvent.setup()
    await opens(user, 'fridge')

    expect(within(sheet()).queryByRole('radio', { name: texts.place.freezer })).toBeNull()
    expect(plain(sheet().textContent)).toContain(plain(texts.product.toCheck))
  })

  it('« Enregistrer » n’envoie que ce qui change, sur la version lue, une seule fois, et le frigo montre ce que l’API a relu', async () => {
    const moved = coffee({ version: 4, quantity: 200, place: 'freezer', due_on: null })
    const received = answers({ detail: coffee({ freezable: true }), change: () => saved(moved) })
    const user = userEvent.setup()
    await opens(user)

    await user.clear(quantity())
    await user.type(quantity(), '200')
    await user.click(within(sheet()).getByRole('radio', { name: texts.place.freezer }))
    fireEvent.change(within(sheet()).getByLabelText(texts.product.dueOn), { target: { value: '' } })
    await user.dblClick(button(texts.product.save))

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Café' })).toBeNull())
    expect(received.changes).toEqual([{ quantity: 200, place: 'freezer', due_on: null }])
    expect(received.ifMatch).toEqual(['"v3"'])
    expect(received.keys[0]).toMatch(/^"[0-9a-f-]{36}"$/)
    expect(shelf('pantry')).not.toContain('Café')
    expect(shelf('freezer')).toContain('Café 200 g')
  })

  it('le nom se change : seul le nom, sans ses espaces autour, part, et l’étagère montre le nouveau', async () => {
    const renamed = coffee({ version: 4, label: 'Café moulu' })
    const received = answers({ change: () => saved(renamed) })
    const user = userEvent.setup()
    await opens(user)

    expect(name()).toHaveValue('Café')
    await user.clear(name())
    await user.type(name(), '  Café moulu ')
    await user.click(button(texts.product.save))

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Café' })).toBeNull())
    expect(received.changes).toEqual([{ label: 'Café moulu' }])
    expect(shelf('pantry')).toContain('Café moulu')
  })

  it('un nom vide, ou de blancs : rien ne part, le champ dit pourquoi et prend le focus avant la quantité', async () => {
    const received = answers()
    const user = userEvent.setup()
    await opens(user)
    await user.clear(name())
    await user.type(name(), '   ')
    await user.clear(quantity())
    await user.click(button(texts.product.save))

    expect(name()).toHaveAccessibleDescription(texts.add.error.name)
    expect(name()).toHaveFocus()
    expect(quantity()).toHaveAccessibleDescription(texts.add.error.unitWithoutQuantity)
    expect(received.changes).toEqual([])
  })

  it('le compteur ajoute ou retire un, sans descendre à zéro', async () => {
    const received = answers({ detail: coffee({ quantity: 3, unit: 'pots' }) })
    const user = userEvent.setup()
    await opens(user)

    await user.click(button(texts.product.less))
    await user.click(button(texts.product.less))
    expect(quantity()).toHaveValue('1')
    expect(button(texts.product.less)).toHaveAttribute('aria-disabled', 'true')
    await user.click(button(texts.product.less))
    expect(quantity()).toHaveValue('1')
    await user.click(button(texts.product.more))
    await user.click(button(texts.product.save))

    await waitFor(() => expect(received.changes).toEqual([{ quantity: 2 }]))
  })

  it('sous deux (0,25 l) : « Un de plus » puis « Un de moins » rend la quantité lue, et pas en dessous de 0,1', async () => {
    answers({ detail: coffee({ quantity: 0.25, unit: 'l' }) })
    const user = userEvent.setup()
    await opens(user)

    expect(button(texts.product.less)).toHaveAttribute('aria-disabled', 'true')
    await user.click(button(texts.product.more))
    expect(quantity()).toHaveValue('1,25')
    expect(button(texts.product.less)).not.toHaveAttribute('aria-disabled', 'true')
    await user.click(button(texts.product.less))
    expect(quantity()).toHaveValue('0,25')
    expect(button(texts.product.less)).toHaveAttribute('aria-disabled', 'true')
  })

  it('un produit au-delà de mille (2 400 g) : la date seule s’enregistre', async () => {
    const received = answers({ detail: coffee({ quantity: 2400 }) })
    const user = userEvent.setup()
    await opens(user)

    fireEvent.change(within(sheet()).getByLabelText(texts.product.dueOn), { target: { value: '2027-01-31' } })
    await user.click(button(texts.product.save))

    await waitFor(() => expect(received.changes).toEqual([{ due_on: '2027-02-01' }]))
  })

  it('un produit au-delà de mille (2 400 g) : « Un de moins » donne 2 399', async () => {
    const received = answers({ detail: coffee({ quantity: 2400 }) })
    const user = userEvent.setup()
    await opens(user)

    await user.click(button(texts.product.less))
    expect(quantity()).toHaveValue('2399')
    await user.click(button(texts.product.save))

    await waitFor(() => expect(received.changes).toEqual([{ quantity: 2399 }]))
  })

  it('au-delà de 100 000, ce que l’API range au plus : rien ne part, le champ dit les bornes et « Un de plus » s’éteint', async () => {
    const received = answers({ detail: coffee({ quantity: 100_000 }) })
    const user = userEvent.setup()
    await opens(user)

    expect(button(texts.product.more)).toHaveAttribute('aria-disabled', 'true')
    await user.clear(quantity())
    await user.type(quantity(), '100 000,5')
    await user.click(button(texts.product.save))

    expect(quantity()).toHaveAccessibleDescription('De 0,1 à 100 000.')
    expect(received.changes).toEqual([])
  })

  it('rien de changé : « Enregistrer » ferme la feuille sans rien écrire', async () => {
    const received = answers()
    const user = userEvent.setup()
    await opens(user)
    await user.click(button(texts.product.save))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Café' })).toBeNull())
    expect(received.changes).toEqual([])
    expect(within(document.getElementById(panelId('pantry'))!).getByRole('button', { name: /^Café/ })).toHaveFocus()
  })

  it('une quantité vide pour un produit qui a une unité : rien ne part, et le champ dit pourquoi', async () => {
    const received = answers()
    const user = userEvent.setup()
    await opens(user)
    await user.clear(quantity())
    await user.click(button(texts.product.save))

    expect(quantity()).toHaveAccessibleDescription(texts.add.error.unitWithoutQuantity)
    expect(quantity()).toHaveFocus()
    expect(received.changes).toEqual([])
  })

  it('le produit a changé entre-temps : rien n’est enregistré, la feuille montre le produit à jour, le renvoi part sur sa version', async () => {
    let calls = 0
    const received = answers({ change: () => (++calls === 1 ? problem(412, 'version_perimee', { current: coffee({ version: 5, quantity: 300 }) }) : saved(coffee())) })
    const user = userEvent.setup()
    await opens(user)
    await user.clear(quantity())
    await user.type(quantity(), '200')
    await user.click(button(texts.product.save))

    await waitFor(() => expect(said()).toContain('Ce produit a changé entre-temps. Rien n’est enregistré : le voici à jour.'))
    expect(quantity()).toHaveValue('300')
    await user.clear(quantity())
    await user.type(quantity(), '250')
    await user.click(button(texts.product.save))
    await waitFor(() => expect(received.changes).toHaveLength(2))
    expect(received.changes[1]).toEqual({ quantity: 250 })
    expect(received.ifMatch[1]).toBe('"v5"')
    expect(received.keys[1]).not.toBe(received.keys[0])
  })

  it('un produit décongelé ne retourne pas au congélateur : Popote le dit, la feuille reste ouverte', async () => {
    answers({ detail: coffee({ place: 'fridge', freezable: true }), change: () => problem(409, 'recongelation_interdite') })
    const user = userEvent.setup()
    await opens(user, 'fridge')
    await user.click(within(sheet()).getByRole('radio', { name: texts.place.freezer }))
    await user.click(button(texts.product.save))
    await waitFor(() => expect(said()).toContain('Il a été décongelé : il ne retourne pas au congélateur.'))
  })

  it('« Fini » : le produit disparaît sans confirmation, « Annuler » reste 6 secondes, puis Popote propose la liste de courses', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const received = answers()
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      await opens(user)
      await user.click(button(texts.product.finish))

      await waitFor(() => expect(said()).toContain('Café : c’est fini.'))
      expect(received.finishes).toEqual([expect.stringMatching(/^[0-9a-f-]{36}$/)])
      await waitFor(() => expect(shelf('pantry')).not.toContain('Café'))
      expect(button(texts.gestures.undo)).toBeInTheDocument()
      expect(within(sheet()).queryByText('Plus de café.')).toBeNull()

      act(() => void vi.advanceTimersByTime(6_100))
      expect(within(sheet()).queryByRole('button', { name: texts.gestures.undo })).toBeNull()
      await user.click(await within(sheet()).findByRole('button', { name: texts.add.yes }))
      await waitFor(() => expect(said()).toContain('café : sur la liste de courses.'))
      expect(received.shopping).toEqual([{ id: expect.any(String), name: 'café' }])
    } finally {
      vi.useRealTimers()
    }
  })

  it('un produit au pluriel : « Fini », « Annuler » et la liste de courses se disent sans accord faux ni majuscule au milieu', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const eggs = coffee({ label: 'Œufs', quantity: 6, unit: 'pièce' })
      answers({
        detail: eggs,
        finish: () => HttpResponse.json({ ...finished(), shopping_offer: { product_id: COFFEE_ID, label: 'Œufs', food_id: null } }, { status: 201 }),
        cancel: () => saved(eggs),
      })
      const eggsSheet = () => screen.getByRole('dialog', { name: 'Œufs' })
      const eggsSaid = () => within(eggsSheet()).queryAllByRole('status').map((region) => plain(region.textContent))
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      mount()
      await user.click(await screen.findByRole('tab', { name: texts.place.pantry }))
      await user.click(await within(document.getElementById(panelId('pantry'))!).findByRole('button', { name: /^Œufs/ }))
      await user.click(await within(eggsSheet()).findByRole('button', { name: texts.product.finish }))
      await waitFor(() => expect(eggsSaid()).toContain('Œufs : c’est fini.'))

      await user.click(within(eggsSheet()).getByRole('button', { name: texts.gestures.undo }))
      await waitFor(() => expect(eggsSaid()).toContain('Annulé. Œufs : de retour.'))

      await user.click(within(eggsSheet()).getByRole('button', { name: texts.product.finish }))
      await waitFor(() => expect(eggsSaid()).toContain('Œufs : c’est fini.'))
      act(() => void vi.advanceTimersByTime(6_100))
      const offer = await within(eggsSheet()).findByText('Plus d’œufs.')
      expect(plain(offer.closest('p')!.textContent)).toBe('Plus d’œufs. Sur la liste de courses ?')
    } finally {
      vi.useRealTimers()
    }
  })

  it('« Fini » puis « Annuler » : le produit revient au frigo, et sa feuille à jour', async () => {
    const received = answers()
    const user = userEvent.setup()
    await opens(user)
    await user.click(button(texts.product.finish))
    await user.click(await within(sheet()).findByRole('button', { name: texts.gestures.undo }))

    await waitFor(() => expect(said()).toContain('Annulé. Café : de retour.'))
    expect(received.cancellations).toEqual([finished().finish_id])
    await waitFor(() => expect(shelf('pantry')).toContain('Café 500 g'))
    expect(quantity()).toHaveValue('500')
    expect(within(sheet()).queryByText('Plus de café.')).toBeNull()
  })

  it('« Fini » puis « Annuler » hors ligne : le bouton parti, le focus va à la phrase « En attente. », et y reste quand l’annulation passe', async () => {
    const received = answers()
    const user = userEvent.setup()
    await opens(user)
    await user.click(button(texts.product.finish))
    const undo = await within(sheet()).findByRole('button', { name: texts.gestures.undo })
    act(() => onlineManager.setOnline(false))
    await user.click(undo)

    await waitFor(() => expect(said()).toEqual([texts.gestures.write.pending]))
    const phrase = within(sheet()).getByRole('status')
    expect(phrase).toHaveFocus()
    act(() => onlineManager.setOnline(true))
    await waitFor(() => expect(said()).toContain('Annulé. Café : de retour.'))
    expect(received.cancellations).toEqual([finished().finish_id])
    expect(phrase).toHaveFocus()
  })

  it.each([
    ['« Annuler »', 'va à la phrase', true],
    ['« Fermer »', 'y reste', false],
  ])('le focus sur %s quand les 6 secondes d’« Annuler » passent : il %s', async (_, __, onUndo) => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      answers()
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      await opens(user)
      await user.click(button(texts.product.finish))
      const focused = onUndo ? await within(sheet()).findByRole('button', { name: texts.gestures.undo }) : button(texts.product.close)
      focused.focus()
      const phrase = within(sheet()).getByRole('status')

      act(() => void vi.advanceTimersByTime(6_100))
      expect(within(sheet()).queryByRole('button', { name: texts.gestures.undo })).toBeNull()
      expect(onUndo ? phrase : focused).toHaveFocus()
    } finally {
      vi.useRealTimers()
    }
  })

  it('« Annuler » trop tard : Popote le dit, et propose la liste de courses', async () => {
    answers({ cancel: () => problem(409, 'annulation_trop_tard') })
    const user = userEvent.setup()
    await opens(user)
    await user.click(button(texts.product.finish))
    await user.click(await within(sheet()).findByRole('button', { name: texts.gestures.undo }))

    await waitFor(() => expect(said()).toContain('Trop tard pour annuler.'))
    expect(await within(sheet()).findByText('Plus de café.')).toBeInTheDocument()
  })

  it('« Fini » à l’issue inconnue : un seul envoi sous le double appui, « Réessayer » rejoue le même « Fini » sous la même clé', async () => {
    let calls = 0
    const received = answers({ finish: () => (++calls === 1 ? problem(409, 'requete_en_cours') : HttpResponse.json({ ...finished(), outcome: 'already_done' })) })
    const user = userEvent.setup()
    await opens(user)
    await user.dblClick(button(texts.product.finish))

    await waitFor(() => expect(said()).toContain(texts.gestures.write.uncertain))
    expect(received.finishes).toHaveLength(1)
    await user.click(button(texts.gestures.write.retry))
    await waitFor(() => expect(said()).toContain('Café : c’est fini.'))
    expect(received.finishes[1]).toBe(received.finishes[0])
    expect(received.keys[1]).toBe(received.keys[0])
  })

  it('« Fini » puis « Fermer » : le produit parti, le focus revient à l’onglet de son coin', async () => {
    answers()
    const user = userEvent.setup()
    await opens(user)
    await user.click(button(texts.product.finish))
    await waitFor(() => expect(said()).toContain('Café : c’est fini.'))
    await user.click(button(texts.product.close))

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Café' })).toBeNull())
    expect(screen.getByRole('tab', { name: texts.place.pantry })).toHaveFocus()
  })

  it('sur PC, « Fini » puis « Fermer » : le focus revient au titre de la colonne du produit', async () => {
    setViewport(DESKTOP)
    answers()
    const user = userEvent.setup()
    mount()
    await user.click(await within(await screen.findByRole('region', { name: texts.place.pantry })).findByRole('button', { name: /^Café/ }))
    await user.click(await within(sheet()).findByRole('button', { name: texts.product.finish }))
    await waitFor(() => expect(said()).toContain('Café : c’est fini.'))
    await user.click(button(texts.product.close))

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Café' })).toBeNull())
    expect(screen.getByRole('heading', { level: 2, name: texts.place.pantry })).toHaveFocus()
  })

  it('le produit ne se lit pas : Popote le dit, et « Réessayer » le relit', async () => {
    let calls = 0
    answers({ read: () => (++calls === 1 ? problem(503, 'indisponible') : HttpResponse.json(coffee())) })
    const user = userEvent.setup()
    await touches(user)

    await user.click(await within(sheet()).findByRole('button', { name: texts.gestures.write.retry }))
    expect(await within(sheet()).findByRole('textbox', { name: texts.product.quantity })).toHaveValue('500')
  })

  it('hors ligne, un produit pas encore lu : la feuille dit qu’elle attend le réseau, puis le lit à son retour', async () => {
    answers()
    const user = userEvent.setup()
    mount()
    await user.click(await screen.findByRole('tab', { name: texts.place.pantry }))
    act(() => onlineManager.setOnline(false))
    await touchesAgain(user)

    expect(await within(sheet()).findByText(texts.product.offline)).toBeInTheDocument()
    expect(within(sheet()).queryByText(texts.product.loading)).toBeNull()
    act(() => onlineManager.setOnline(true))
    expect(await within(sheet()).findByRole('textbox', { name: texts.product.quantity })).toHaveValue('500')
    expect(within(sheet()).queryByText(texts.product.offline)).toBeNull()
  })

  it('un produit parti entre-temps : la feuille le dit', async () => {
    answers({ read: () => problem(404, 'produit_introuvable') })
    const user = userEvent.setup()
    await touches(user)
    expect(await within(sheet()).findByText(texts.product.gone)).toBeInTheDocument()
  })
})
