import { onlineManager } from '@tanstack/react-query'
import { act, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CookingSession } from '../api/ressources/cooking'
import { KITCHEN_POLL_MS, type OtherCook } from '../api/ressources/cooking-kitchen'
import { verifieAxe } from '../test/axe'
import { API, fakeCooking, mount, problem, SAM as ME, session, sessionId } from '../test/cooking'
import { LEA } from '../test/foyer'
import { card, CURRY, fakeKitchen, kitchen, LASAGNES, LEA_COOK, sheet, timer, TOM } from '../test/kitchen'
import { plain } from '../test/plain'
import { DESKTOP, setViewport } from '../test/viewport'

// L'écran de cuisine (§ 11.1) sur le VRAI arbre de routes : seule l'API est simulée.
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  onlineManager.setOnline(true)
  server.use(http.get(`${API}/me`, () => HttpResponse.json(ME)))
})
afterEach(() => {
  vi.useRealTimers()
  server.resetHandlers()
})
afterAll(() => server.close())

const ID = sessionId(1)
const NOTHING = 'Rien pour toi pour l’instant.'
const recipe = (recipe_id: string, title: string, servings: number): CookingSession['recipes'][number] => ({
  recipe_id,
  title,
  image_id: null,
  servings,
  recipe_servings: 4,
})
const cooking = () => session(1, { state: 'cooking', recipes: [recipe(CURRY, 'Curry', 4), recipe(LASAGNES, 'Lasagnes', 6)] })

function open(script: Parameters<typeof fakeKitchen>[1]) {
  const sessions = fakeCooking(server, [cooking()])
  const api = fakeKitchen(server, script)
  return { api, sessions, ...mount(`/cuisiner/session/${ID}/cuisine`) }
}

const lea = (current: OtherCook['current']): OtherCook => ({ cook_id: LEA_COOK, person_id: LEA.id, display_name: null, name: null, current })
const tom = (current: OtherCook['current']): OtherCook => ({ cook_id: TOM, person_id: null, display_name: 'Tom', name: 'Tom', current })
const gesture = (name: string) => screen.findByRole('heading', { level: 2, name })
const cardOf = async (name: string) => (await gesture(name)).closest('article') as HTMLElement
// Les régions qui annoncent les cartes, sans nom ; la bulle de Popote, elle, se nomme.
const announced = () => within(screen.getByRole('main')).getAllByRole('status', { name: '' }).map((region) => plain(region.textContent))
const nextRead = () => act(() => vi.advanceTimersByTimeAsync(KITCHEN_POLL_MS))
// Le texte d'une place sans carte, gras compris ; les guillemets du catalogue sont suivis d'espaces insécables.
const waitingSaid = async () => (await screen.findByText(NOTHING, { selector: 'strong' })).parentElement?.textContent?.replace(/\s+/g, ' ')
const ingredientsOf = (title: string) => new RegExp(`^Les ingrédients de «\\s${title}\\s»$`)

describe('l’écran de cuisine (/cuisiner/session/:id/cuisine)', () => {
  it('la carte : « À toi », le geste en très gros, l’appareil et sa température, la recette, la durée ; la région status l’annonce', async () => {
    open({
      screens: {
        me: kitchen({ current: card('c1', { text: 'Enfourne les lasagnes.', appliance: 'four', temperature: 180, duration_min: 35, recipe_ids: [LASAGNES] }) }),
      },
    })
    const shown = await cardOf('Enfourne les lasagnes.')
    expect(within(shown).getByText('À toi')).toBeInTheDocument()
    expect(within(shown).getByText('Four · 180 °C')).toBeInTheDocument()
    expect(within(shown).getByText('Lasagnes')).toBeInTheDocument()
    expect(within(shown).getByText('≈ 35 min')).toBeInTheDocument()
    expect(announced()).toEqual(['À toi : Enfourne les lasagnes.'])
  })

  it('une étape fusionnée porte ses recettes ; une étape ajoutée par le plan se nomme par ce qu’elle fait', async () => {
    const { api } = open({ screens: { me: kitchen({ current: card('c1', { text: 'Émince 3 oignons.', recipe_ids: [CURRY, LASAGNES], appliance: 'plaques' }) }) } })
    const merged = await cardOf('Émince 3 oignons.')
    expect(within(merged).getByText('Curry')).toBeInTheDocument()
    expect(within(merged).getByText('Lasagnes')).toBeInTheDocument()
    expect(within(merged).getByText('Plaques')).toBeInTheDocument()

    api.change('me', { current: card('c2', { label_code: 'preheat', text: null, appliance: 'four', temperature: 200, recipe_ids: [LASAGNES] }) })
    await nextRead()
    const added = await cardOf('Préchauffer')
    expect(within(added).getByText('Four · 200 °C')).toBeInTheDocument()
    expect(announced()).toEqual(['À toi : Préchauffer'])
  })

  it('en haut : les étapes faites, la fin prévue, et ce que fait l’autre, ou qu’il attend', async () => {
    const { api } = open({ screens: { me: kitchen({ current: card('c1'), others: [lea({ step_id: 'l1', label_code: null, text: 'Rince le riz.' })] }) } })
    expect(await screen.findByText('7 étapes faites sur 31')).toBeInTheDocument()
    expect(screen.getByText('Fin vers 12 h 20')).toBeInTheDocument()
    expect(screen.getByText('Léa : Rince le riz.')).toBeInTheDocument()

    api.change('me', { progress: { done: 1, total: 31 }, finish_at: null, others: [lea(null)] })
    await nextRead()
    expect(await screen.findByText('1 étape faite sur 31')).toBeInTheDocument()
    expect(screen.queryByText(/Fin vers/)).not.toBeInTheDocument()
    expect(screen.getByText('Léa : rien pour l’instant')).toBeInTheDocument()
  })

  it.each([
    ['un minuteur', 6, 'Rien pour toi pour l’instant. Encore 6 min pour « Lasagnes ».'],
    ['un minuteur qui sonne', 0, 'Rien pour toi pour l’instant. Le minuteur de « Lasagnes » sonne.'],
  ])('sans carte, attendre %s se dit', async (_what, readyIn, said) => {
    open({
      screens: { me: kitchen({ waiting_for: [{ step_id: 'l3', ready_in_min: readyIn }], timersIn: [timer('t1', readyIn * 60_000, { step_id: 'l3' })] }) },
    })
    expect(await waitingSaid()).toBe(said)
    expect(screen.queryByRole('article')).toBeNull()
    expect(announced()).toEqual([NOTHING])
  })

  it('sans carte, attendre l’étape de l’autre se dit ; sans rien d’autre à dire, la phrase est seule', async () => {
    const { api } = open({
      screens: { me: kitchen({ waiting_for: [{ step_id: 'l1', ready_in_min: null }], others: [lea({ step_id: 'l1', label_code: null, text: 'Rince le riz.' })] }) },
    })
    expect(await waitingSaid()).toBe('Rien pour toi pour l’instant. Léa s’en occupe.')

    api.change('me', { waiting_for: [], others: [] })
    await nextRead()
    await waitFor(() => expect(screen.queryByText(/s’en occupe/)).not.toBeInTheDocument())
    expect(await waitingSaid()).toBe(NOTHING)
  })

  it('se relit toutes les 3 s en rendant son ETag : une 304 garde l’écran, une nouvelle carte arrive toute seule et s’annonce', async () => {
    const { api } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    await gesture('Émince 3 oignons.')
    await nextRead()
    await waitFor(() => expect(api.reads.filter((read) => read.status === 304).length).toBeGreaterThan(0))
    expect(api.reads[0]).toEqual({ cookId: null, ifNoneMatch: null, status: 200 })
    expect(api.reads.slice(1).every((read) => read.ifNoneMatch === '"k1-"')).toBe(true)
    expect(screen.getByRole('heading', { level: 2, name: 'Émince 3 oignons.' })).toBeInTheDocument()

    api.change('me', { current: card('c2', { text: 'Râpe le fromage.' }) })
    await nextRead()
    await gesture('Râpe le fromage.')
    expect(announced()).toEqual(['À toi : Râpe le fromage.'])
  })

  it('touchée, la carte se retourne : le texte de l’étape et les ingrédients qu’elle nomme, aux parts de la session ; une recette dont elle ne nomme rien montre sa fiche', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1', { text: 'Émince 3 oignons.', recipe_ids: [CURRY, LASAGNES] }) }) },
      sheets: [
        sheet(CURRY, 'Curry', [
          { rank: 1, text: '3 oignons', name: 'oignons', quantity: 3, unit: null, state: 'recognized', food: { id: 'a1', name: 'Oignon, cru', everyday_name: 'oignon' } },
          { rank: 2, text: 'sel', name: 'sel', quantity: null, unit: null, state: 'seasoning', food: null },
        ]),
        sheet(LASAGNES, 'Lasagnes', [
          {
            rank: 1,
            text: '600 g de bœuf haché',
            name: 'bœuf haché',
            quantity: 900,
            unit: 'g',
            state: 'recognized',
            food: { id: 'a2', name: 'Bœuf, steak haché 15% MG, cru', everyday_name: 'bœuf haché' },
          },
        ]),
      ],
    })
    const flip = await screen.findByRole('button', { name: 'Retourner la carte' })
    expect(flip).toHaveAttribute('aria-expanded', 'false')
    expect(api.sheetReads).toEqual([])

    await user.click(flip)
    expect(flip).toHaveAttribute('aria-expanded', 'true')
    const curry = await screen.findByRole('list', { name: ingredientsOf('Curry') })
    // L'aliment par son nom de tous les jours, et une seule quantité, celle des parts de la session : les nombres de la recette, à
    // côté, se liraient d'un coup d'œil devant les fourneaux. Le sel, que l'étape ne nomme pas, n'y est pas.
    expect(within(curry).getAllByRole('listitem').map((line) => line.textContent)).toEqual(['Oignon3'])
    const lasagnes = await screen.findByRole('list', { name: ingredientsOf('Lasagnes') })
    expect(within(lasagnes).getByRole('listitem')).toHaveTextContent(/^Bœuf haché900 g$/)
    expect(screen.getByRole('heading', { level: 2, name: 'Émince 3 oignons.' })).toBeInTheDocument()
    expect([...api.sheetReads].sort()).toEqual([`${CURRY}?servings=4`, `${LASAGNES}?servings=6`])

    await user.click(flip)
    expect(flip).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('list', { name: ingredientsOf('Curry') })).not.toBeInTheDocument()
  })

  it('au dos, une ligne sans aliment reconnu se dit comme la recette l’écrit, mais sans ses nombres : une seule quantité, celle de la session', async () => {
    const { user } = open({
      screens: { me: kitchen({ current: card('c1', { text: 'Égouttez les artichauts, puis arrosez d’huile de noix et ajoutez le sel et le piment doux.', recipe_ids: [CURRY] }) }) },
      sheets: [
        sheet(CURRY, 'Curry', [
          { rank: 1, text: '80 g Artichauts marinés', name: 'Artichauts marinés', quantity: 320, unit: 'g', state: 'not_recognized', food: null },
          { rank: 2, text: '2 c. à soupe d’huile de noix', name: 'huile de noix', quantity: 8, unit: 'c. à soupe', state: 'not_recognized', food: null },
          { rank: 3, text: 'sel', name: 'sel', quantity: null, unit: null, state: 'seasoning', food: null },
          { rank: 4, text: '1 cuil. à café Piment doux', name: 'Piment doux', quantity: 4, unit: 'c. à café', state: 'to_confirm', food: null },
        ]),
      ],
    })

    await user.click(await screen.findByRole('button', { name: 'Retourner la carte' }))
    const curry = await screen.findByRole('list', { name: ingredientsOf('Curry') })

    const [artichokes, oil, salt, pepper] = within(curry).getAllByRole('listitem')
    expect(artichokes).toHaveTextContent(/^Artichauts marinés320 g$/)
    expect(oil).toHaveTextContent(/^Huile de noix8 c. à soupe$/)
    expect(salt).toHaveTextContent(/^sel$/)
    expect(pepper).toHaveTextContent(/^Piment doux4 c. à café$/)
  })

  it('au dos, les lignes que l’étape demande, portées par la carte : sans lire la fiche, même sans réseau ; une recette sans ligne liée montre sa fiche', async () => {
    const { api, user } = open({
      screens: {
        me: kitchen({
          current: card('c1', {
            text: 'Émince les oignons.',
            recipe_ids: [CURRY, LASAGNES],
            ingredients: [{ recipe_id: CURRY, text: '2 oignons', name: 'oignons', quantity: 3, unit: null, food: { id: 'a1', name: 'Oignon jaune, cru', everyday_name: 'oignon' } }],
          }),
        }),
      },
      sheets: [sheet(LASAGNES, 'Lasagnes', [{ rank: 1, text: 'sel', name: 'sel', quantity: null, unit: null, state: 'seasoning', food: null }])],
    })
    const flip = await screen.findByRole('button', { name: 'Retourner la carte' })
    onlineManager.setOnline(false)

    await user.click(flip)
    const curry = await screen.findByRole('list', { name: ingredientsOf('Curry') })
    expect(within(curry).getAllByRole('listitem').map((line) => line.textContent)).toEqual(['Oignon3'])
    expect(screen.getByRole('heading', { level: 3, name: ingredientsOf('Lasagnes') }).parentElement).toHaveTextContent('Je cherche les ingrédients…')

    onlineManager.setOnline(true)
    expect(await screen.findByRole('list', { name: ingredientsOf('Lasagnes') })).toHaveTextContent('sel')
    expect(api.sheetReads).toEqual([`${LASAGNES}?servings=6`])
  })

  it('au dos, la fiche d’une recette sans ligne liée dit « On fait sans » d’un aliment dont la session fait sans, à la place de sa quantité', async () => {
    const { user } = open({
      screens: {
        me: kitchen({ current: card('c1', { text: 'Couvre le chou-fleur d’emmental.', recipe_ids: [LASAGNES] }), without_food_ids: ['a3'] }),
      },
      sheets: [
        sheet(LASAGNES, 'Lasagnes', [
          { rank: 1, text: '1 chou-fleur', name: 'chou-fleur', quantity: 2, unit: null, state: 'recognized', food: { id: 'a4', name: 'Chou-fleur, cru', everyday_name: 'chou-fleur' } },
          { rank: 2, text: '100 g d’emmental', name: 'emmental', quantity: 133, unit: 'g', state: 'recognized', food: { id: 'a3', name: 'Emmental', everyday_name: 'emmental' } },
        ]),
      ],
    })

    await user.click(await screen.findByRole('button', { name: 'Retourner la carte' }))
    const lasagnes = await screen.findByRole('list', { name: ingredientsOf('Lasagnes') })
    expect(within(lasagnes).getAllByRole('listitem').map((line) => line.textContent)).toEqual(['Chou-fleur2', 'EmmentalOn fait sans'])
  })

  it('au dos, une fiche qui se cherche puis ne se lit pas le dit sous son titre ; les ingrédients des autres recettes restent', async () => {
    const { user } = open({
      screens: { me: kitchen({ current: card('c1', { recipe_ids: [CURRY, LASAGNES] }) }) },
      sheets: [sheet(LASAGNES, 'Lasagnes', [{ rank: 1, text: 'sel', name: 'sel', quantity: null, unit: null, state: 'seasoning', food: null }])],
    })
    let refuse = () => {}
    const refused = new Promise<void>((resolve) => {
      refuse = resolve
    })
    server.use(
      http.get(`${API}/recipes/${CURRY}`, async () => {
        await refused
        return problem(404, 'recette_introuvable')
      }),
    )
    await user.click(await screen.findByRole('button', { name: 'Retourner la carte' }))

    const curry = screen.getByRole('heading', { level: 3, name: /Curry/ }).parentElement as HTMLElement
    expect(curry).toHaveTextContent('Je cherche les ingrédients…')
    refuse()
    await waitFor(() => expect(curry).toHaveTextContent('Les ingrédients ne se lisent pas pour l’instant.'))
    expect(within(curry).queryByRole('list')).not.toBeInTheDocument()
    expect(await screen.findByRole('list', { name: ingredientsOf('Lasagnes') })).toHaveTextContent('sel')
  })

  it('pendant ce temps : un minuteur se décompte à l’heure du serveur, même quand l’appareil a 10 min de retard ou change d’heure', async () => {
    vi.useRealTimers()
    // Seules les horloges sont simulées, figées à une demi-seconde : la réponse et sa lecture sont au même instant.
    vi.useFakeTimers({ toFake: ['Date', 'performance'], now: new Date('2026-11-14T10:00:00.500Z') })
    open({ screens: { me: kitchen({ current: card('c1'), timersIn: [timer('t1', (24 * 60 + 10) * 1000), timer('t2', -5_000, { appliance: null, recipe_ids: [], step_id: null, state: 'ringing' })] }) }, clockAheadMs: 10 * 60_000 })
    const meanwhile = await screen.findByRole('list', { name: 'Pendant ce temps' })
    const [lasagnes, onDemand] = within(meanwhile).getAllByRole('listitem')
    expect(lasagnes).toHaveTextContent('Four · Lasagnes24:10')
    expect(onDemand).toHaveTextContent('Minuteursonne')

    vi.advanceTimersByTime(1_000)
    await waitFor(() => expect(lasagnes).toHaveTextContent('Four · Lasagnes24:09'))
    // L'heure du téléphone avance de 10 minutes d'un coup : le décompte suit l'horloge monotone, pas elle (§ 19).
    vi.setSystemTime(Date.now() + 10 * 60_000)
    vi.advanceTimersByTime(1_000)
    await waitFor(() => expect(lasagnes).toHaveTextContent('Four · Lasagnes24:08'))
  })

  it('pendant ce temps, sans minuteur : la place où ils s’afficheront', async () => {
    open({ screens: { me: kitchen({ current: card('c1') }) } })
    expect(await screen.findByText('Les minuteurs s’affichent ici')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Pendant ce temps' })).not.toBeInTheDocument()
  })

  it('un cuisinier sans compte ajouté sur ce téléphone a sa carte complète, lue avec son cook_id, sans ligne en haut', async () => {
    const { api } = open({
      screens: {
        me: kitchen({ current: card('c1'), others: [tom({ step_id: 't1', label_code: null, text: 'Lave la salade.' })] }),
        [TOM]: kitchen({ current: card('t1', { text: 'Lave la salade.', recipe_ids: [CURRY] }) }),
      },
    })
    const his = (await screen.findByRole('button', { name: 'Retourner la carte de Tom' })).closest('article') as HTMLElement
    expect(within(his).getByRole('heading', { level: 2, name: 'Lave la salade.' })).toBeInTheDocument()
    expect(within(his).getByText('À Tom')).toBeInTheDocument()
    expect(within(his).getByText('Curry')).toBeInTheDocument()
    expect(screen.queryByText('Tom : Lave la salade.')).not.toBeInTheDocument()
    expect(api.reads.some((read) => read.cookId === TOM && read.status === 200)).toBe(true)
    expect(announced()).toEqual(['À toi : Émince 3 oignons.', 'À Tom : Lave la salade.'])
  })

  // Une boîte à la largeur du texte prend celle de son plus long mot avec `break-words` : seul `wrap-anywhere` la laisse rétrécir.
  describe('un invité au prénom long sans espace (40 lettres, la limite du champ)', () => {
    const LONG = 'Bartholomeusvandenbergheschmidtlaurentin'
    const guest = (current: OtherCook['current'], display_name: string | null = LONG): OtherCook => ({
      cook_id: TOM,
      person_id: null,
      display_name,
      name: LONG,
      current,
    })

    it('sa pastille, « Aider … » et « … s’en va » coupent le prénom au lieu de sortir de l’écran', async () => {
      const { user } = open({
        screens: {
          me: kitchen({
            current: card('c1'),
            others: [guest({ step_id: 't1', label_code: null, text: 'Lave la salade.' })],
            others_todo: [{ step_id: 't2', label_code: null, text: 'Râpe le fromage.', cook_id: TOM }],
          }),
          [TOM]: kitchen({ current: card('t1', { text: 'Lave la salade.' }) }),
        },
      })
      expect(within(await cardOf('Lave la salade.')).getByText(`À ${LONG}`)).toHaveClass('wrap-anywhere')
      expect(screen.getByRole('button', { name: `Aider ${LONG}` })).toHaveClass('wrap-anywhere')
      await user.click(screen.getByRole('button', { name: 'Plus d’actions' }))
      expect(await screen.findByRole('button', { name: `${LONG} s’en va` })).toHaveClass('wrap-anywhere')
    })

    it('sur l’écran partagé, sans carte, « Rien pour … » coupe aussi le prénom, dans sa carte comme dans sa place vide', async () => {
      setViewport(DESKTOP)
      open({
        screens: {
          me: kitchen({ current: card('c1'), others: [guest(null), { ...guest(null, null), cook_id: LEA_COOK }] }),
          [TOM]: kitchen({ current: null }),
        },
      })
      const nothing = `Rien pour ${LONG} pour l’instant.`
      expect(await screen.findByText(nothing, { selector: 'p' })).toHaveClass('wrap-anywhere')
      expect(screen.getByText(nothing, { selector: 'strong' }).closest('p')).toHaveClass('wrap-anywhere')
    })
  })

  it('« On partage cet écran », dans « … », montre une carte par cuisinier ; « Chacun son téléphone » revient à la ligne de l’autre', async () => {
    const { user } = open({ screens: { me: kitchen({ current: card('c1'), others: [lea({ step_id: 'l1', label_code: null, text: 'Rince le riz.' })] }) } })
    await gesture('Émince 3 oignons.')
    await user.click(screen.getByRole('button', { name: 'Plus d’actions' }))
    await user.click(await screen.findByRole('button', { name: 'On partage cet écran' }))

    const hers = await cardOf('Rince le riz.')
    expect(within(hers).getByText('À Léa')).toBeInTheDocument()
    expect(screen.queryByText('Léa : Rince le riz.')).not.toBeInTheDocument()
    // Une API qui refuse encore sa cuisine (403) laisse la carte lue de la mienne, sans « Fait ».
    expect(screen.queryByRole('button', { name: 'Fait, pour Léa' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Plus d’actions' }))
    await user.click(await screen.findByRole('button', { name: 'Chacun son téléphone' }))
    expect(await screen.findByText('Léa : Rince le riz.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 2, name: 'Rince le riz.' })).not.toBeInTheDocument()
  })

  it('l’écran partagé donne à la carte de Léa sa cuisine et son « Fait », envoyé avec son cook_id', async () => {
    const { api, user } = open({
      screens: {
        me: kitchen({ current: card('c1'), others: [lea({ step_id: 'l1', label_code: null, text: 'Rince le riz.' })] }),
        [LEA_COOK]: kitchen({ current: card('l1', { text: 'Rince le riz.', recipe_ids: [CURRY] }) }),
      },
      onGesture: (_, change) => change(LEA_COOK, { current: card('l2', { text: 'Égoutte le riz.' }) }),
    })
    await gesture('Émince 3 oignons.')
    await user.click(screen.getByRole('button', { name: 'Plus d’actions' }))
    await user.click(await screen.findByRole('button', { name: 'On partage cet écran' }))

    const hers = (await screen.findByRole('button', { name: 'Retourner la carte de Léa' })).closest('article') as HTMLElement
    expect(within(hers).getByText('Curry')).toBeInTheDocument()
    expect(api.reads.some((read) => read.cookId === LEA_COOK && read.status === 200)).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Fait, pour Léa' }))

    await gesture('Égoutte le riz.')
    expect(api.gestures).toEqual([expect.objectContaining({ target_id: 'l1', cook_id: LEA_COOK })])
  })

  it('sur PC (900 px et plus), l’écran est partagé : une carte par cuisinier, et « … » ne propose pas de le partager', async () => {
    setViewport(DESKTOP)
    const { user } = open({ screens: { me: kitchen({ current: card('c1'), others: [lea({ step_id: 'l1', label_code: null, text: 'Rince le riz.' })] }) } })
    await gesture('Émince 3 oignons.')

    const hers = await cardOf('Rince le riz.')
    expect(within(hers).getByText('À Léa')).toBeInTheDocument()
    expect(screen.queryByText('Léa : Rince le riz.')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Plus d’actions' }))
    await screen.findByRole('dialog')
    expect(screen.queryByRole('button', { name: 'On partage cet écran' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Chacun son téléphone' })).not.toBeInTheDocument()
  })

  // La place d'un cuisinier rend plusieurs morceaux : posés tels quels dans la grille, chacun y prenait sa colonne.
  it('sur PC, la carte de Léa, son « Fait », son « Passer » et son « Un souci » tiennent dans une seule colonne de la grille', async () => {
    setViewport(DESKTOP)
    open({
      screens: {
        me: kitchen({ current: card('c1'), others: [lea({ step_id: 'l1', label_code: null, text: 'Rince le riz.' })] }),
        [LEA_COOK]: kitchen({ current: card('l1', { text: 'Rince le riz.', recipe_ids: [CURRY] }) }),
      },
    })
    // Sa cuisine lue, sa carte a ses gestes : celle d'avant, lue de la mienne, n'en avait pas.
    await screen.findByRole('button', { name: 'Fait, pour Léa' })
    const hers = await cardOf('Rince le riz.')
    const mine = await cardOf('Émince 3 oignons.')
    // La grille : le plus proche parent commun aux deux cartes ; ses enfants, ses colonnes.
    let grid = mine.parentElement as HTMLElement
    while (!grid.contains(hers)) grid = grid.parentElement as HTMLElement
    const columnOf = (element: Element) => [...grid.children].find((column) => column.contains(element))

    const column = columnOf(hers)
    for (const name of ['Fait, pour Léa', 'Passer, pour Léa', 'Un souci, pour Léa'])
      expect(columnOf(screen.getByRole('button', { name }))).toBe(column)
    expect(grid.children).toHaveLength(2)
  })

  it('sur l’écran partagé, l’invité de l’autre membre a sa carte à son prénom, sans que sa cuisine soit demandée : l’API la refuserait', async () => {
    setViewport(DESKTOP)
    const hisGuest: OtherCook = { cook_id: TOM, person_id: null, display_name: null, name: 'Tom', current: { step_id: 't1', label_code: null, text: 'Lave la salade.' } }
    const { api } = open({ screens: { me: kitchen({ current: card('c1'), others: [hisGuest] }) } })
    await gesture('Émince 3 oignons.')

    const his = await cardOf('Lave la salade.')
    expect(within(his).getByText('À Tom')).toBeInTheDocument()
    await nextRead()
    await nextRead()
    expect(api.reads.filter((read) => read.cookId === TOM)).toEqual([])
  })

  it('la cuisine finie sur l’autre téléphone mène au rangement dès la relecture suivante', async () => {
    const { api, sessions, routeur } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    await gesture('Émince 3 oignons.')
    sessions.change(ID, { state: 'to_store' })
    api.change('me', { session_state: 'to_store', current: null })
    await nextRead()
    await waitFor(() => expect(routeur.state.location.pathname).toBe(`/cuisiner/session/${ID}/ranger`))
  })

  it('l’écran sombre garde les étapes de la session et le retour à Cuisiner, et passe axe, carte retournée comprise', async () => {
    const { user, container } = open({
      screens: { me: kitchen({ current: card('c1'), others: [lea({ step_id: 'l1', label_code: null, text: 'Rince le riz.' })], timersIn: [timer('t1', 60_000)] }) },
      sheets: [sheet(CURRY, 'Curry', [])],
    })
    await gesture('Émince 3 oignons.')
    expect(screen.getByRole('navigation', { name: 'Les étapes de la session' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Retour à Cuisiner' })).toBeInTheDocument()
    expect(await verifieAxe(container)).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Retourner la carte' }))
    await screen.findByRole('list', { name: ingredientsOf('Curry') })
    expect(await verifieAxe(container)).toEqual([])
  })
})
