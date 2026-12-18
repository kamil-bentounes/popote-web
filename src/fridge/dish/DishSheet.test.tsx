import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { dishOptions, type DishDetail, type DishPortion, type ReleasedMeal } from '../../api/ressources/dish'
import { foyerOptions } from '../../api/ressources/foyer'
import type { FridgeView } from '../../api/ressources/fridge'
import { creeRouteur } from '../../router'
import { fridge as texts } from '../../textes/fridge'
import { week } from '../../textes/week'
import { verifieAxe } from '../../test/axe'
import { focusLikeBrowsers } from '../../test/focus'
import { dish, dishDetail, dishPortion, fridgeView, HOUSEHOLD, LEA, SAM, TODAY } from '../../test/fridge'
import { todayState } from '../../test/today'
import { MotionProvider } from '../../ui/MotionProvider'
import type { FreezeFree } from './useGestureChoice'

// La fiche d'un plat sur le VRAI arbre de routes et le vrai client : seul le réseau est simulé.
const API = 'http://localhost:3000/api/v1'
const ME = { id: SAM, email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const problem = (status: number) => HttpResponse.json({ title: 'x', code: 'x' }, { status, headers: { 'Content-Type': 'application/problem+json' } })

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

type DishAnswer = DishDetail | (() => Response | Promise<Response>)

/** Le frigo et la fiche que l'API rend ; les lectures reçues, dans l'ordre. */
function answers(view: FridgeView, detail: DishAnswer) {
  const reads = { fridge: [] as (string | null)[], dishes: [] as string[] }
  serveur.use(
    http.get(`${API}/me/fridge`, ({ request }) => {
      reads.fridge.push(new URL(request.url).searchParams.get('arrival'))
      return HttpResponse.json(view)
    }),
    http.get(`${API}/dishes/:dishId`, ({ params }) => {
      reads.dishes.push(String(params.dishId))
      return typeof detail === 'function' ? detail() : HttpResponse.json(detail)
    }),
  )
  return reads
}

/** `strict: false` : le mode strict rejoue les effets une fois tous montés, ce que l'appli construite ne fait pas. */
function mount(path: string, { strict = true } = {}) {
  // La fraîcheur de l'appli (`creeQueryClient`) : une lecture faite par le chargeur n'est pas refaite au montage.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [path] }) })
  const app = (
    <QueryClientProvider client={queryClient}>
      <MotionProvider reduit>
        <RouterProvider router={routeur} />
      </MotionProvider>
    </QueryClientProvider>
  )
  render(strict ? <StrictMode>{app}</StrictMode> : app)
  return routeur
}

const plain = (text: string | null | undefined) => (text ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()
const sheet = () => screen.getByRole('dialog')
const bubbleText = () => plain(screen.getAllByRole('status').find((region) => region.closest('.bulle') !== null)?.textContent)
const tokenList = () => within(sheet()).getByRole('list', { name: texts.dish.portions })
/** Ce qu'un lecteur d'écran lit de chaque jeton (le dessin du jeton lui est caché). */
const tokens = () =>
  within(tokenList())
    .getAllByRole('listitem')
    .map((item) => plain(item.querySelector('.sr-seul')?.textContent))

const CURRY = dish('curry', { urgency: { code: 'freezer_until', until: '2027-02-13' } })
const VIEW = fridgeView({ fridge: { dishes: [dish('gratin')] }, freezer: { dishes: [CURRY] } })
const curryDetail = (options: Parameters<typeof dishDetail>[1] = {}) =>
  dishDetail('curry', { ...options, dish: { dish_id: CURRY.dish_id, label: 'Curry de lentilles', ...options.dish } })
const curryCard = () => screen.getByRole('link', { name: /^curry,/ })

/** Ouvre le frigo, puis la fiche du curry depuis l'onglet Congélateur. */
async function opensCurry(path = '/frigo', detail: DishAnswer = curryDetail()) {
  const reads = answers(VIEW, detail)
  const routeur = mount(path)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('tab', { name: texts.place.freezer }))
  await user.click(curryCard())
  await screen.findByRole('dialog')
  return { reads, routeur, user }
}

describe('la fiche d’un plat (§ 9)', () => {
  it('toucher la carte d’un plat ouvre sa fiche par-dessus le frigo, lue une fois', async () => {
    const { reads, routeur } = await opensCurry()

    expect(await screen.findByRole('dialog', { name: 'Curry de lentilles' })).toBeInTheDocument()
    expect(routeur.state.location.pathname).toBe(`/frigo/plat/${CURRY.dish_id}`)
    expect(screen.getByRole('tab', { name: texts.place.freezer, hidden: true })).toBeInTheDocument()
    expect(reads.dishes).toEqual([CURRY.dish_id])
    expect(reads.fridge).toEqual([null])
  })

  it.each([
    ['lue à l’ouverture', false],
    ['lue d’avance', true],
  ])('ouverte sans geste à reprendre (%s), le focus va au nom du plat, pas à la première part', async (_case, preloaded) => {
    focusLikeBrowsers()
    answers(VIEW, curryDetail())
    const routeur = mount('/frigo', { strict: !preloaded })
    await screen.findByRole('tab', { name: texts.place.freezer })
    if (preloaded) {
      const { queryClient } = routeur.options.context
      await act(() => Promise.all([queryClient.ensureQueryData(dishOptions(CURRY.dish_id)), queryClient.ensureQueryData(foyerOptions)]))
    }

    await act(() => routeur.navigate({ to: '/frigo/plat/$dishId', params: { dishId: CURRY.dish_id } }))

    await within(await screen.findByRole('dialog')).findByRole('list', { name: texts.dish.portions })
    expect(within(sheet()).getByRole('heading', { level: 2, name: 'Curry de lentilles' })).toHaveFocus()
  })

  it('dit le jour de cuisson et la date de la part la plus pressée encore bonne', async () => {
    const expired = dishPortion({ state: 'to_discard', due_on: '2026-11-15', urgency: { code: 'to_discard', since: '2026-11-15' } })
    await opensCurry('/frigo', curryDetail({ portions: [expired, dishPortion({ due_on: '2026-11-19' })] }))

    expect(await within(sheet()).findByText('Cuisinées dimanche 15')).toBeInTheDocument()
    expect(within(sheet()).getByText('À manger avant jeudi')).toBeInTheDocument()
  })

  it.each([
    ['achetée, d’une seule part', { dish: { bought: true, cooked_on: '2026-11-12' } }, ['Achetée le 12 novembre', 'À manger avant jeudi']],
    ['achetée, de deux parts', { dish: { bought: true, cooked_on: '2026-11-12' }, portions: [dishPortion(), dishPortion()] }, ['Achetées le 12 novembre', 'À manger avant jeudi']],
    ['d’une seule part au congélateur', { portions: [dishPortion({ place: 'freezer', state: 'freezer', due_on: '2027-02-13' })] }, ['Cuisinée dimanche 15', 'À manger avant le 13 février']],
    ['bonne au-delà de six jours', { portions: [dishPortion({ state: 'taken_out', due_on: '2026-11-26' })] }, ['Cuisinée dimanche 15', 'À manger avant jeudi 26']],
    ['sans jour de cuisson', { dish: { cooked_on: null } }, ['À manger avant jeudi']],
    ['dont toutes les parts sont à jeter', { portions: [dishPortion({ state: 'to_discard', urgency: { code: 'to_discard', since: '2026-11-15' } })] }, ['Cuisinée dimanche 15']],
  ] as const)('une fiche %s', async (_case, options, lines) => {
    await opensCurry('/frigo', curryDetail(options))
    await within(sheet()).findByRole('list', { name: texts.dish.portions })

    const shown = [...sheet().querySelectorAll('[data-dish-dates] > p')].map((line) => plain(line.textContent))
    expect(shown).toEqual(lines)
  })

  it('un jeton par part : pour qui, son poids, ses valeurs, et son état s’il n’est pas au frigo', async () => {
    const formerMember = '00000000-0000-4000-8000-0000000000a9'
    await opensCurry(
      '/frigo',
      curryDetail({
        portions: [
          dishPortion({ for_person_id: SAM, grams: 324, kcal: 480, protein_g: 28 }),
          dishPortion({
            for_person_id: LEA,
            grams: 254.6,
            kcal: 380.2,
            protein_g: 22.4,
            place: 'freezer',
            state: 'freezer',
            planned_on: { day: '2026-11-17', meal: 'dinner', person_id: LEA, slot_version: 3 },
          }),
          dishPortion({ for_person_id: null, grams: 300, kcal: 450, protein_g: 25, state: 'taken_out' }),
          dishPortion({ for_person_id: formerMember, grams: 310, kcal: 460, protein_g: 26, state: 'to_discard' }),
        ],
      }),
    )
    await within(sheet()).findByRole('list', { name: texts.dish.portions })

    expect(tokens()).toEqual([
      'Une part dressée pour Sam, 324 g, 480 kcal, 28 g de protéines',
      'Une part dressée pour Léa, 255 g, 380 kcal, 22 g de protéines, au congélateur, prévue mardi soir pour Léa',
      'Une part, 300 g, 450 kcal, 25 g de protéines, sortie',
      'Une part, 310 g, 460 kcal, 26 g de protéines, à jeter',
    ])
    const drawings = within(tokenList())
      .getAllByRole('listitem')
      .map((item) => plain(item.querySelector('[aria-hidden="true"]')?.textContent))
    expect(drawings).toEqual(['S 324 g 480 kcal, 28 g', 'L 255 g 380 kcal, 22 g prévue mardi soir pour Léa', '300 g 450 kcal, 25 g sortie', '310 g 460 kcal, 26 g à jeter'])
    expect(within(tokenList()).getAllByRole('listitem')[1]!.querySelector('svg')).not.toBeNull()
  })

  it('le jeton d’une part prévue aujourd’hui, demain ou hier le dit ainsi, comme la semaine : un nom de jour se lirait la semaine prochaine', async () => {
    const plannedOn = (day: string, meal: 'lunch' | 'dinner') => dishPortion({ for_person_id: SAM, planned_on: { day, meal, person_id: SAM, slot_version: 1 } })
    await opensCurry('/frigo', curryDetail({ portions: [plannedOn('2026-11-15', 'dinner'), plannedOn('2026-11-16', 'lunch'), plannedOn('2026-11-14', 'dinner'), plannedOn('2026-11-18', 'lunch')] }))
    await within(sheet()).findByRole('list', { name: texts.dish.portions })

    expect(tokens().map((token) => token.replace(/^.*, /, ''))).toEqual(['prévue ce soir', 'prévue demain midi', 'prévue hier soir', 'prévue mercredi midi'])
  })

  it('deux parts prévues au même repas pour deux membres : chaque jeton dit à qui est le repas, sauf le mien (§ 9)', async () => {
    const tomorrowEvening = (person_id: string) => ({ day: '2026-11-16', meal: 'dinner' as const, person_id, slot_version: 1 })
    await opensCurry('/frigo', curryDetail({ portions: [dishPortion({ for_person_id: SAM, planned_on: tomorrowEvening(SAM) }), dishPortion({ for_person_id: null, planned_on: tomorrowEvening(LEA) })] }))
    await within(sheet()).findByRole('list', { name: texts.dish.portions })

    expect(tokens().map((token) => token.replace(/^.*, /, ''))).toEqual(['prévue demain soir', 'prévue demain soir pour Léa'])
    const drawings = within(tokenList())
      .getAllByRole('listitem')
      .map((item) => plain(item.querySelector('[aria-hidden="true"]')?.textContent))
    expect(drawings.map((drawing) => drawing.replace(/^.* g /, ''))).toEqual(['prévue demain soir', 'prévue demain soir pour Léa'])
  })

  it('le repas d’un membre sans prénom ne le nomme pas', async () => {
    serveur.use(http.get(`${API}/household`, () => HttpResponse.json({ ...HOUSEHOLD, members: [HOUSEHOLD.members[0], { ...HOUSEHOLD.members[1], first_name: null }] })))
    await opensCurry('/frigo', curryDetail({ portions: [dishPortion({ for_person_id: null, planned_on: { day: '2026-11-16', meal: 'dinner', person_id: LEA, slot_version: 1 } })] }))
    await within(sheet()).findByRole('list', { name: texts.dish.portions })

    expect(tokens()).toEqual(['Une part, 324 g, 480 kcal, 28 g de protéines, prévue demain soir'])
  })

  it('une part dressée pour un membre sans prénom le dit, sans initiale', async () => {
    serveur.use(http.get(`${API}/household`, () => HttpResponse.json({ ...HOUSEHOLD, members: [HOUSEHOLD.members[0], { ...HOUSEHOLD.members[1], first_name: null }] })))
    await opensCurry('/frigo', curryDetail({ portions: [dishPortion({ for_person_id: LEA })] }))
    await within(sheet()).findByRole('list', { name: texts.dish.portions })

    expect(tokens()).toEqual(['Une part dressée pour un membre sans prénom, 324 g, 480 kcal, 28 g de protéines'])
    expect(plain(within(tokenList()).getByRole('listitem').querySelector('[aria-hidden="true"]')?.textContent)).toBe('324 g 480 kcal, 28 g')
  })

  it('une part achetée sans poids ne dit pas de poids, ni à l’oreille ni sur le dessin', async () => {
    await opensCurry('/frigo', curryDetail({ portions: [dishPortion({ for_person_id: SAM, grams: null })] }))
    await within(sheet()).findByRole('list', { name: texts.dish.portions })

    expect(tokens()).toEqual(['Une part dressée pour Sam, 480 kcal, 28 g de protéines'])
    expect(plain(within(tokenList()).getByRole('listitem').querySelector('[aria-hidden="true"]')?.textContent)).toBe('S 480 kcal, 28 g')
  })

  it('une part aux valeurs inconnues le dit, sans compter 0 kcal', async () => {
    await opensCurry('/frigo', curryDetail({ portions: [dishPortion({ for_person_id: SAM, grams: 503, kcal: 0, protein_g: 0, values_unknown: true })] }))
    await within(sheet()).findByRole('list', { name: texts.dish.portions })

    expect(tokens()).toEqual(['Une part dressée pour Sam, 503 g, valeurs inconnues'])
    expect(plain(within(tokenList()).getByRole('listitem').querySelector('[aria-hidden="true"]')?.textContent)).toBe('S 503 g valeurs inconnues')
  })

  it('le nom d’un plat se lit comme du texte, jamais comme du HTML', async () => {
    await opensCurry('/frigo', curryDetail({ dish: { label: '<b>Curry</b>' } }))

    expect(await screen.findByRole('dialog', { name: '<b>Curry</b>' })).toBeInTheDocument()
    expect(sheet().querySelector('b')).toBeNull()
  })

  it('« Fermer » revient au frigo, sur le même onglet, le focus sur la carte du plat, sans laisser la fiche dans l’historique', async () => {
    const { routeur, user } = await opensCurry()

    await user.click(await within(sheet()).findByRole('button', { name: texts.dish.close }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(routeur.state.location.pathname).toBe('/frigo')
    expect(routeur.history.canGoBack()).toBe(false)
    expect(screen.getByRole('tab', { name: texts.place.freezer })).toHaveAttribute('aria-selected', 'true')
    await waitFor(() => expect(curryCard()).toHaveFocus())
  })

  it('un plat au frigo et au congélateur : le focus revient à la carte touchée, celle de l’onglet ouvert', async () => {
    answers(fridgeView({ fridge: { dishes: [CURRY] }, freezer: { dishes: [CURRY] } }), curryDetail())
    const routeur = mount('/frigo')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('tab', { name: texts.place.freezer }))
    const touched = within(screen.getByRole('tabpanel', { name: texts.place.freezer })).getByRole('link', { name: /^curry,/ })
    await user.click(touched)

    await user.click(await within(sheet()).findByRole('button', { name: texts.dish.close }))

    await waitFor(() => expect(routeur.state.location.pathname).toBe('/frigo'))
    await waitFor(() => expect(touched).toHaveFocus())
  })

  it('Échap ferme la fiche de la même façon', async () => {
    const { routeur } = await opensCurry()

    // Ce qu'Échap fait au navigateur (happy-dom ne le fait pas) : un `cancel` qu'on peut annuler. L'e2e appuie la vraie touche.
    fireEvent(sheet(), new Event('cancel', { cancelable: true }))

    await waitFor(() => expect(routeur.state.location.pathname).toBe('/frigo'))
    expect(routeur.history.canGoBack()).toBe(false)
    await waitFor(() => expect(curryCard()).toHaveFocus())
  })

  it('ouverte par son adresse, la fiche se ferme sur le frigo, avec son arrivée', async () => {
    answers(VIEW, curryDetail())
    const routeur = mount(`/frigo/plat/${CURRY.dish_id}?depuis=rappel-a-sortir`)
    const user = userEvent.setup()

    const opened = await screen.findByRole('dialog', { name: 'Curry de lentilles' })
    await user.click(await within(opened).findByRole('button', { name: texts.dish.close }))

    await waitFor(() => expect(routeur.state.location.pathname).toBe('/frigo'))
    expect(routeur.history.canGoBack()).toBe(false)
    expect(routeur.state.location.search).toEqual({ depuis: 'rappel-a-sortir' })
    expect(screen.getByRole('tab', { name: texts.place.fridge })).toHaveAttribute('aria-selected', 'true')
  })

  it('arrivée par le rappel « À sortir », le frigo garde son arrivée sous la fiche et après elle', async () => {
    const { reads, routeur, user } = await opensCurry('/frigo?depuis=rappel-a-sortir')
    const bubble = bubbleText()

    await user.click(await within(sheet()).findByRole('button', { name: texts.dish.close }))

    await waitFor(() => expect(routeur.state.location.pathname).toBe('/frigo'))
    expect(routeur.state.location.search).toEqual({ depuis: 'rappel-a-sortir' })
    expect(reads.fridge).toEqual(['take_out_reminder'])
    expect(bubbleText()).toBe(bubble)
  })

  it('avant la réponse : le nom de sa carte et la forme vide, aucun jeton inventé', async () => {
    await opensCurry('/frigo', async () => {
      await delay('infinite')
      return HttpResponse.json({})
    })

    expect(screen.getByRole('dialog', { name: 'curry' })).toBeInTheDocument()
    expect(within(sheet()).queryByRole('list')).toBeNull()
  })

  it('hors ligne, un plat pas encore lu : la fiche porte le nom de sa carte et dit qu’elle attend le réseau, puis le lit à son retour', async () => {
    answers(VIEW, curryDetail())
    mount('/frigo')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('tab', { name: texts.place.freezer }))
    act(() => onlineManager.setOnline(false))
    await user.click(curryCard())

    expect(await screen.findByRole('dialog', { name: 'curry' })).toBeInTheDocument()
    expect(within(sheet()).getByText(texts.dish.offline)).toBeInTheDocument()
    act(() => onlineManager.setOnline(true))
    expect(await within(sheet()).findByRole('list', { name: texts.dish.portions })).toBeInTheDocument()
    expect(sheet()).toHaveAccessibleName('Curry de lentilles')
    expect(within(sheet()).queryByText(texts.dish.offline)).toBeNull()
  })

  it('un plat qui n’est plus là le dit, sans « Réessayer »', async () => {
    await opensCurry('/frigo', () => problem(404))

    expect(await within(sheet()).findByText(texts.dish.gone)).toBeInTheDocument()
    expect(within(sheet()).queryByRole('button', { name: texts.dish.retry })).toBeNull()
  })

  it('une lecture en échec n’est pas un plat vide : « Réessayer » relit', async () => {
    let failing = true
    const { reads, user } = await opensCurry('/frigo', () => (failing ? problem(503) : HttpResponse.json(curryDetail())))

    expect(await within(sheet()).findByText(texts.dish.unread)).toBeInTheDocument()
    expect(within(sheet()).queryByRole('list')).toBeNull()
    failing = false
    await user.click(within(sheet()).getByRole('button', { name: texts.dish.retry }))

    expect(await within(sheet()).findByRole('list', { name: texts.dish.portions })).toBeInTheDocument()
    expect(reads.dishes).toHaveLength(2)
  })

  it('une relecture en panne garde la fiche déjà lue', async () => {
    let failing = false
    serveur.use(http.get(`${API}/household`, () => (failing ? problem(503) : HttpResponse.json(HOUSEHOLD))))
    const { routeur } = await opensCurry('/frigo', () => (failing ? problem(503) : HttpResponse.json(curryDetail())))
    await within(sheet()).findByRole('list', { name: texts.dish.portions })

    failing = true
    await act(async () => {
      await routeur.options.context.queryClient.refetchQueries({ type: 'active' })
      // Les observateurs apprennent l'échec au tour suivant (`notifyManager` de TanStack Query) : l'attendre avant de regarder.
      await new Promise((nextTurn) => setTimeout(nextTurn, 0))
    })

    expect(within(sheet()).queryByText(texts.dish.unread)).toBeNull()
    expect(tokens()).toEqual(['Une part dressée pour Sam, 324 g, 480 kcal, 28 g de protéines'])
  })

  it('sans le foyer, aucun jeton sans son prénom : « Réessayer » relit le foyer', async () => {
    let failing = true
    serveur.use(http.get(`${API}/household`, () => (failing ? problem(503) : HttpResponse.json(HOUSEHOLD))))
    const { user } = await opensCurry()

    expect(await within(sheet()).findByText(texts.dish.unread)).toBeInTheDocument()
    expect(within(sheet()).queryByRole('list')).toBeNull()
    failing = false
    await user.click(within(sheet()).getByRole('button', { name: texts.dish.retry }))

    await waitFor(() => expect(tokens()).toEqual(['Une part dressée pour Sam, 324 g, 480 kcal, 28 g de protéines']))
  })

  it('une adresse qui n’est pas celle d’un plat mène à la page introuvable, sans lire l’API', async () => {
    const reads = answers(VIEW, curryDetail())
    mount('/frigo/plat/pas-un-plat')

    expect(await screen.findByRole('heading', { name: 'Page introuvable' })).toBeInTheDocument()
    expect(reads.dishes).toEqual([])
  })

  it('n’a aucune violation axe, ouverte', async () => {
    await opensCurry()
    await within(sheet()).findByRole('list', { name: texts.dish.portions })

    expect(await verifieAxe(document.body)).toEqual([])
  })
})

describe('les gestes de la fiche : sortir, congeler, jeter, annuler (§ 9, § 10)', () => {
  const GESTURE = '00000000-0000-4000-8000-0000000000c1'
  const KEY = /^"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"$/
  const NONE = { eat: false, freeze: 'no', take_out: false, discard: false, correct: false, remove: false, ate_expired: false } as const
  const MINE = dishPortion({ for_person_id: SAM, version: 3 })
  const HERS = dishPortion({ for_person_id: LEA, version: 2 })
  const PLANNED = dishPortion({ for_person_id: LEA, version: 4, planned_on: { day: '2026-11-17', meal: 'dinner', person_id: LEA, slot_version: 7 } })
  const PLANNED_LATER = dishPortion({ for_person_id: SAM, version: 1, planned_on: { day: '2026-11-19', meal: 'lunch', person_id: SAM, slot_version: 2 } })
  const EXPIRED = dishPortion({
    for_person_id: null,
    version: 5,
    state: 'to_discard',
    cooked_on: '2026-11-12',
    due_on: '2026-11-15',
    urgency: { code: 'to_discard', since: '2026-11-15' },
    allowed: { ...NONE, discard: true, ate_expired: true },
  })
  const frozen = (overrides: Partial<DishPortion> = {}) =>
    dishPortion({ place: 'freezer', state: 'freezer', due_on: '2027-02-13', allowed: { ...NONE, take_out: true, discard: true }, ...overrides })
  const chosen = (...portions: DishPortion[]) => portions.map(({ portion_id, version }) => ({ portion_id, version }))
  const refusal = (code: string, extra: object = {}) =>
    HttpResponse.json({ title: 'x', status: 409, code, ...extra }, { status: 409, headers: { 'Content-Type': 'application/problem+json' } })
  const done = (after: DishDetail | null, extra: object = {}) =>
    HttpResponse.json({ outcome: 'done', gesture_id: GESTURE, undo_until: '2026-11-15T19:00:30Z', dish: after, week_patch: {}, released_meals: [], offers: [], ...extra }, { status: 201 })

  type Answer = () => Response | Promise<Response>

  /**
   * Ce que l'API reçoit et répond : les parts qu'un geste prendrait, l'aperçu d'une correction du jour de cuisson, le geste (la fiche
   * relue après lui), son annulation.
   */
  function gestureApi(options: { selection?: (count: number) => DishPortion[]; preview?: (cookedOn: string) => Response | Promise<Response>; gesture?: Answer; cancellation?: Answer } = {}) {
    const selections: string[] = []
    const previews: { cookedOn: string; portionIds: string[] }[] = []
    const sent: { route: string; key: string | null; body: Record<string, unknown> }[] = []
    const cancellations: { gestureId: string; key: string | null }[] = []
    serveur.use(
      http.get(`${API}/dishes/:dishId/selections`, ({ request }) => {
        const query = new URL(request.url).searchParams
        const count = Number(query.get('count'))
        selections.push(`${query.get('gesture')} ${count}`)
        return HttpResponse.json({ portions: chosen(...(options.selection?.(count) ?? [MINE, HERS].slice(0, count))) })
      }),
      http.get(`${API}/dishes/:dishId/correction-preview`, ({ request }) => {
        const query = new URL(request.url).searchParams
        const cookedOn = String(query.get('cooked_on'))
        previews.push({ cookedOn, portionIds: query.getAll('portion_id') })
        return options.preview?.(cookedOn) ?? HttpResponse.json({ released_meals: [] })
      }),
      http.post(`${API}/dishes/:dishId/:route`, async ({ request, params }) => {
        sent.push({ route: String(params.route), key: request.headers.get('Idempotency-Key'), body: (await request.json()) as Record<string, unknown> })
        return options.gesture?.() ?? done(curryDetail({ portions: [HERS] }))
      }),
      http.post(`${API}/gestures/:gestureId/cancellations`, ({ request, params }) => {
        cancellations.push({ gestureId: String(params.gestureId), key: request.headers.get('Idempotency-Key') })
        return (
          options.cancellation?.() ??
          HttpResponse.json({ dish: curryDetail({ portions: [MINE, HERS] }), restored: [MINE.portion_id], not_restored: [], lost_meals: [] })
        )
      }),
    )
    return { selections, previews, sent, cancellations }
  }

  const gestures = texts.gestures
  async function opensWith(...portions: DishPortion[]) {
    const opened = await opensCurry('/frigo', curryDetail({ portions }))
    await within(sheet()).findByRole('list', { name: texts.dish.portions })
    return opened
  }
  const button = (name: string | RegExp) => within(sheet()).getByRole('button', { name })
  const said = () => plain(within(sheet()).getByRole('status').textContent)
  /** Ce qu'un lecteur d'écran lit des jetons choisis. */
  const pressed = () => within(tokenList()).queryAllByRole('button', { pressed: true }).map((token) => plain(token.querySelector('.sr-seul')?.textContent))
  const tokenOf = (index: number) => within(tokenList()).getAllByRole('listitem')[index]!
  /** Touche le geste, attend les parts choisies, puis touche le bouton qui le confirme. */
  async function performs(user: ReturnType<typeof userEvent.setup>, gesture: string, confirm: string) {
    await user.click(button(gesture))
    await user.click(await within(sheet()).findByRole('button', { name: confirm }))
  }

  it.each([
    ['des parts bonnes au frigo', [MINE, EXPIRED], ['En manger une', 'Congeler', 'Jeter', 'Je l’ai mangée', 'Corriger']],
    ['une part sortie : « Congeler » n’est pas offert', [dishPortion({ state: 'taken_out', allowed: { ...NONE, eat: true, discard: true } })], ['En manger une', 'Jeter']],
    ['des parts au congélateur', [frozen()], ['Sortir', 'Jeter']],
    ['une recette dont on ne sait pas si elle se congèle', [dishPortion({ allowed: { ...MINE.allowed, freeze: 'check' } })], ['En manger une', 'Congeler à vérifier', 'Jeter', 'Corriger']],
    ['seulement des parts à jeter : rien ne se mange ni ne se corrige, « Je l’ai mangée » à côté de « Jeter »', [EXPIRED], ['Jeter', 'Je l’ai mangée']],
    ['une part qui ne peut que se retirer', [dishPortion({ allowed: { ...NONE, remove: true } })], ['Corriger']],
    ['une part qui ne se touche plus d’ici', [dishPortion({ allowed: NONE })], []],
  ] as const)('%s : les gestes que les parts permettent, ni plus ni moins', async (_case, portions, offered) => {
    await opensWith(...portions)

    const names = within(sheet())
      .getAllByRole('button')
      .map((shown) => plain(shown.textContent))
    expect(names.filter((name) => name !== texts.dish.close)).toEqual(offered)
  })

  it('« Jeter » : « Combien ? » montre les parts que le serveur choisit ; « Jeter 2 parts » les jette à leur version, sous une clé', async () => {
    const api = gestureApi({ selection: (count) => [EXPIRED, MINE].slice(0, count) })
    const { user } = await opensWith(MINE, EXPIRED)

    await user.click(button('Jeter'))

    expect(await within(sheet()).findByRole('heading', { name: gestures.howMany })).toHaveFocus()
    expect(await within(sheet()).findByRole('button', { name: 'Jeter 1 part' })).toBeInTheDocument()
    expect(pressed()).toEqual(['Une part, 324 g, 480 kcal, 28 g de protéines, à jeter'])
    expect(button(gestures.less)).toHaveAttribute('aria-disabled', 'true')
    await user.click(button(gestures.less))
    await user.click(button(gestures.more))
    await within(sheet()).findByRole('button', { name: 'Jeter 2 parts' })
    expect(pressed()).toHaveLength(2)
    expect(button(gestures.more)).toHaveAttribute('aria-disabled', 'true')
    await user.click(button(gestures.more))
    expect(api.selections).toEqual(['discard 1', 'discard 2'])

    await user.click(button('Jeter 2 parts'))

    await waitFor(() => expect(said()).toBe('Merci ! Frigo propre.'))
    expect(api.sent).toHaveLength(1)
    expect(api.sent[0]!.route).toBe('discards')
    expect(api.sent[0]!.key).toMatch(KEY)
    expect(api.sent[0]!.body).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), parts: chosen(EXPIRED, MINE) })
    expect(tokens()).toEqual(['Une part dressée pour Léa, 324 g, 480 kcal, 28 g de protéines'])
    expect(tokenOf(0)).toHaveFocus()

    // Un nouveau « Combien ? » efface la phrase et « Annuler » du geste d'avant.
    await user.click(button('Jeter'))
    expect(said()).toBe('')
    expect(within(sheet()).queryByRole('button', { name: gestures.undo })).toBeNull()
  })

  it('« Jeter » une seconde fois sur la même fiche reprend la part que le serveur prendrait maintenant, pas celle déjà jetée', async () => {
    let left = [MINE, HERS]
    const api = gestureApi({
      selection: (count) => left.slice(0, count),
      gesture: () => {
        left = left.slice(1)
        return done(curryDetail({ portions: left }))
      },
    })
    const { user } = await opensWith(MINE, HERS)
    await performs(user, 'Jeter', 'Jeter 1 part')
    await waitFor(() => expect(api.sent).toHaveLength(1))
    await waitFor(() => expect(within(sheet()).queryByRole('heading', { name: gestures.howMany })).toBeNull())

    await user.click(button('Jeter'))
    await waitFor(() => expect(pressed()).toEqual(['Une part dressée pour Léa, 324 g, 480 kcal, 28 g de protéines']))
    await user.click(button('Jeter 1 part'))

    await waitFor(() => expect(api.sent).toHaveLength(2))
    expect(api.sent[1]!.body).toEqual({ id: expect.any(String), parts: chosen(HERS) })
    expect(api.selections).toEqual(['discard 1', 'discard 1'])
  })

  it('toucher un jeton change les parts prises ; une part que le geste ne prend pas ne se touche pas', async () => {
    const api = gestureApi({ selection: () => [MINE] })
    const { user } = await opensWith(MINE, HERS, EXPIRED)
    await user.click(button('Congeler'))
    await within(sheet()).findByRole('button', { name: 'Congeler 1 part' })

    await user.click(within(tokenOf(1)).getByRole('button'))
    expect(button('Congeler 2 parts')).toBeInTheDocument()
    await user.click(within(tokenOf(0)).getByRole('button'))
    expect(pressed()).toEqual(['Une part dressée pour Léa, 324 g, 480 kcal, 28 g de protéines'])
    // La dernière part prise le reste : un geste prend au moins une part.
    await user.click(within(tokenOf(1)).getByRole('button'))
    expect(pressed()).toHaveLength(1)
    expect(within(tokenOf(2)).queryByRole('button')).toBeNull()

    await user.click(button('Congeler 1 part'))

    await waitFor(() => expect(api.sent).toHaveLength(1))
    expect(api.sent[0]!.body).toEqual({ id: expect.any(String), parts: chosen(HERS), release_planned: false })
  })

  it('« Combien ? » change de nombre : le serveur choisit de nouveau, le choix touché s’oublie', async () => {
    const api = gestureApi({ selection: (count) => [MINE, HERS].slice(0, count) })
    const { user } = await opensWith(MINE, HERS)
    await user.click(button('Jeter'))
    await within(sheet()).findByRole('button', { name: 'Jeter 1 part' })
    await user.click(within(tokenOf(1)).getByRole('button'))
    await user.click(within(tokenOf(0)).getByRole('button'))

    expect(pressed()).toEqual(['Une part dressée pour Léa, 324 g, 480 kcal, 28 g de protéines'])

    await user.click(button(gestures.more))
    await within(sheet()).findByRole('button', { name: 'Jeter 2 parts' })
    await user.click(button(gestures.less))

    await within(sheet()).findByRole('button', { name: 'Jeter 1 part' })
    await waitFor(() => expect(pressed()).toEqual(['Une part dressée pour Sam, 324 g, 480 kcal, 28 g de protéines']))
    expect(api.selections).toEqual(['discard 1', 'discard 2', 'discard 1'])
  })

  it('ce que le geste vide de la semaine est dit avant, chaque repas une fois, dans l’ordre de la semaine', async () => {
    const sameMeal = dishPortion({ for_person_id: SAM, version: 1, planned_on: { ...PLANNED.planned_on!, person_id: SAM } })
    const sameDayLunch = dishPortion({ for_person_id: SAM, version: 1, planned_on: { ...PLANNED.planned_on!, meal: 'lunch', person_id: SAM } })
    const portions = [PLANNED_LATER, PLANNED, sameMeal, sameDayLunch]
    gestureApi({ selection: (count) => portions.slice(0, count) })
    const { user } = await opensWith(...portions)

    await user.click(button('Jeter'))

    expect(await within(sheet()).findByText('Je la retire de jeudi midi.')).toBeInTheDocument()
    for (const count of ['Jeter 2 parts', 'Jeter 3 parts', 'Jeter 4 parts']) {
      await user.click(button(gestures.more))
      await within(sheet()).findByRole('button', { name: count })
    }
    expect(within(sheet()).getByText('Je les retire de mardi midi, de votre mardi soir et de jeudi midi.')).toBeInTheDocument()
  })

  it('le repas de l’autre membre qu’un geste vide se dit à son nom, avant (§ 9)', async () => {
    gestureApi({ selection: () => [PLANNED] })
    const { user } = await opensWith(PLANNED)

    await user.click(button('Jeter'))

    expect(await within(sheet()).findByText('Je la retire du mardi soir de Léa.')).toBeInTheDocument()
  })

  it.each([
    [gestures.release, true],
    ['Non, je la ressortirai', false],
  ])('congeler une part prévue demande d’abord « Je la retire du mardi soir de Léa ? » : « %s »', async (answer, release) => {
    const api = gestureApi({ selection: () => [PLANNED] })
    const { user } = await opensWith(PLANNED, MINE)
    await user.click(button('Congeler'))
    await within(sheet()).findByRole('button', { name: 'Congeler 1 part' })
    // Congeler ne vide un repas que si la personne le dit : rien ne s'annonce avant la question.
    expect(within(sheet()).queryByText(/retire/)).toBeNull()

    await user.click(button('Congeler 1 part'))

    expect(within(sheet()).getByText('Je la retire du mardi soir de Léa ?')).toHaveFocus()
    expect(api.sent).toEqual([])
    await user.click(button(answer))
    await waitFor(() => expect(api.sent).toHaveLength(1))
    expect(api.sent[0]!.route).toBe('freezings')
    expect(api.sent[0]!.body).toMatchObject({ parts: chosen(PLANNED), release_planned: release })
  })

  it('congelées : « 2 parts au congélateur. » et la date la plus proche, lue sur la fiche relue', async () => {
    const after = [frozen({ portion_id: MINE.portion_id, due_on: '2027-03-01' }), frozen({ portion_id: HERS.portion_id, due_on: '2027-02-13' }), frozen({ due_on: '2027-01-02' })]
    const api = gestureApi({ gesture: () => done(curryDetail({ portions: after })) })
    const { user } = await opensWith(MINE, HERS)
    await user.click(button('Congeler'))
    await user.click(await within(sheet()).findByRole('button', { name: gestures.more }))

    await user.click(await within(sheet()).findByRole('button', { name: 'Congeler 2 parts' }))

    await waitFor(() => expect(said()).toBe('2 parts au congélateur. Bonnes avant le 13 février.'))
    expect(api.sent[0]!.body).toMatchObject({ release_planned: false })
  })

  it('« Sortir 2 parts » : « 2 parts sorties ! »', async () => {
    const first = frozen()
    const second = frozen()
    const api = gestureApi({ selection: (count) => [first, second].slice(0, count) })
    const { user } = await opensWith(first, second)
    await user.click(button('Sortir'))
    await user.click(await within(sheet()).findByRole('button', { name: gestures.more }))

    await user.click(await within(sheet()).findByRole('button', { name: 'Sortir 2 parts' }))

    await waitFor(() => expect(said()).toBe('2 parts sorties !'))
    expect(api.sent[0]!.route).toBe('take-outs')
    expect(api.sent[0]!.body).toEqual({ id: expect.any(String), parts: chosen(first, second) })
  })

  describe('« Sortir » une part prévue plus loin que sa nouvelle date (§ 4.6)', () => {
    // Prévue samedi soir, sortie dimanche : à manger d'ici mardi, samedi soir la lâche et Popote propose demain midi.
    const SATURDAY = frozen({ for_person_id: SAM, version: 2, planned_on: { day: '2026-11-21', meal: 'dinner', person_id: SAM, slot_version: 5 }, take_out_releases_meal: true })
    const SATURDAY_DINNER = { day: '2026-11-21', meal: 'dinner', person_id: SAM }
    const TOMORROW_LUNCH = { day: '2026-11-16', meal: 'lunch', person_id: SAM, portion_id: SATURDAY.portion_id, slot_version: 3 }
    const takenOut = dishPortion({ portion_id: SATURDAY.portion_id, version: 3, state: 'taken_out', due_on: '2026-11-17' })
    const tookOut =
      (offers: object[], released: object[] = [SATURDAY_DINNER]) =>
      () =>
        done(curryDetail({ portions: [takenOut] }), { released_meals: released, offers })
    const question = (text: string) => within(sheet()).getByText(text)
    const yes = () => within(sheet()).queryByRole('button', { name: week.catchUp.yes })

    /** Ce que reçoit `meal-changes`, et sa réponse. */
    function mealChangeApi(answer: Answer = () => HttpResponse.json({ consequences: [], week_patch: {} }, { status: 201 })) {
      const changes: { key: string | null; body: Record<string, unknown> }[] = []
      serveur.use(
        http.post(`${API}/meal-changes`, async ({ request }) => {
          changes.push({ key: request.headers.get('Idempotency-Key'), body: (await request.json()) as Record<string, unknown> })
          return answer()
        }),
      )
      return changes
    }

    it('« Combien ? » dit avant le repas qu’elle quittera ; une part prévue d’ici sa nouvelle date ne quitte rien', async () => {
      const tomorrow = frozen({ for_person_id: SAM, planned_on: { day: '2026-11-16', meal: 'dinner', person_id: SAM, slot_version: 1 } })
      gestureApi({ selection: (count) => [tomorrow, SATURDAY].slice(0, count) })
      const { user } = await opensWith(tomorrow, SATURDAY)

      await user.click(button('Sortir'))
      await within(sheet()).findByRole('button', { name: 'Sortir 1 part' })
      expect(within(sheet()).queryByText(/retire/)).toBeNull()

      await user.click(button(gestures.more))
      await within(sheet()).findByRole('button', { name: 'Sortir 2 parts' })
      expect(within(sheet()).getByText('Je la retire de samedi soir.')).toBeInTheDocument()
    })

    it('dit le repas qu’elle quitte, puis demande où la mettre : le focus sur la question', async () => {
      gestureApi({ selection: () => [SATURDAY], gesture: tookOut([TOMORROW_LUNCH]) })
      const { user } = await opensWith(SATURDAY)

      await performs(user, 'Sortir', 'Sortir 1 part')

      await waitFor(() => expect(said()).toBe('Une part sortie ! Je la retire de samedi soir.'))
      expect(question('Je te la mets demain midi ?')).toHaveFocus()
      expect(button(week.catchUp.yes)).toBeInTheDocument()
      expect(button(week.catchUp.no)).toBeInTheDocument()
      expect(await verifieAxe(document.body)).toEqual([])
    })

    it('sans offre (demain est plein), elle ne demande rien et le focus va sur la part', async () => {
      gestureApi({ selection: () => [SATURDAY], gesture: tookOut([]) })
      const { user } = await opensWith(SATURDAY)

      await performs(user, 'Sortir', 'Sortir 1 part')

      await waitFor(() => expect(said()).toBe('Une part sortie ! Je la retire de samedi soir.'))
      expect(tokenOf(0)).toHaveFocus()
      expect(yes()).toBeNull()
    })

    it('« Oui » pose la part sur le repas proposé, à la version lue, sous une clé ; « Annuler » ne s’offre plus', async () => {
      gestureApi({ selection: () => [SATURDAY], gesture: tookOut([TOMORROW_LUNCH]) })
      const changes = mealChangeApi()
      const { routeur, user } = await opensWith(SATURDAY)
      routeur.options.context.queryClient.setQueryData(['week'], {})
      await performs(user, 'Sortir', 'Sortir 1 part')

      await user.click(await within(sheet()).findByRole('button', { name: week.catchUp.yes }))

      await waitFor(() => expect(said()).toBe('Curry demain midi.'))
      const plan = { kind: 'portion', dish_id: CURRY.dish_id, portion_id: SATURDAY.portion_id }
      expect(changes).toEqual([
        {
          key: expect.stringMatching(KEY),
          body: { id: expect.any(String), day: '2026-11-16', meal: 'lunch', persons: [{ person_id: SAM, slot_version: 3, plan }] },
        },
      ])
      expect(within(sheet()).getByRole('status')).toHaveFocus()
      expect(yes()).toBeNull()
      expect(within(sheet()).queryByRole('button', { name: gestures.undo })).toBeNull()
      expect(routeur.options.context.queryClient.getQueryState(['week'])?.isInvalidated).toBe(true)
    })

    it('« Non » laisse la part libre, rien n’est écrit, et la question suivante vient à sa place', async () => {
      const second = frozen({ for_person_id: LEA, planned_on: { day: '2026-11-21', meal: 'dinner', person_id: LEA, slot_version: 5 } })
      const offers = [TOMORROW_LUNCH, { ...TOMORROW_LUNCH, person_id: LEA, portion_id: second.portion_id, slot_version: 4 }]
      gestureApi({ selection: () => [SATURDAY, second], gesture: tookOut(offers, [SATURDAY_DINNER, { ...SATURDAY_DINNER, person_id: LEA }]) })
      const changes = mealChangeApi()
      const { user } = await opensWith(SATURDAY, second)
      await user.click(button('Sortir'))
      await user.click(await within(sheet()).findByRole('button', { name: gestures.more }))
      await user.click(await within(sheet()).findByRole('button', { name: 'Sortir 2 parts' }))
      // Deux parts, un seul repas, le sien et celui de Léa : il se dit une fois, pour les deux.
      await waitFor(() => expect(said()).toBe('2 parts sorties ! Je les retire de votre samedi soir.'))

      await user.click(button(week.catchUp.no))

      expect(question('Je la mets à Léa demain midi ?')).toHaveFocus()
      await user.click(button(week.catchUp.no))
      expect(yes()).toBeNull()
      expect(within(sheet()).getByRole('status')).toHaveFocus()
      expect(changes).toEqual([])
    })

    it('pour un membre sans prénom, la question ne nomme personne', async () => {
      const unnamed = '00000000-0000-4000-8000-0000000000a9'
      gestureApi({ selection: () => [SATURDAY], gesture: tookOut([{ ...TOMORROW_LUNCH, person_id: unnamed }]) })
      const { user } = await opensWith(SATURDAY)

      await performs(user, 'Sortir', 'Sortir 1 part')

      await waitFor(() => expect(question('Je la mets demain midi ?')).toHaveFocus())
    })

    it('le repas a changé entre-temps : rien n’est posé, Popote le dit et ne propose plus rien', async () => {
      gestureApi({ selection: () => [SATURDAY], gesture: tookOut([TOMORROW_LUNCH]) })
      mealChangeApi(() => refusal('semaine_changee'))
      const { user } = await opensWith(SATURDAY)
      await performs(user, 'Sortir', 'Sortir 1 part')

      await user.click(await within(sheet()).findByRole('button', { name: week.catchUp.yes }))

      await waitFor(() => expect(said()).toBe('Ça a changé. Rien n’est fait.'))
      expect(within(sheet()).getByRole('status')).toHaveFocus()
      expect(yes()).toBeNull()
    })

    it('« Annuler » la sortie retire la question : la part revient au congélateur et à son repas', async () => {
      gestureApi({
        selection: () => [SATURDAY],
        gesture: tookOut([TOMORROW_LUNCH]),
        cancellation: () =>
          HttpResponse.json({ dish: curryDetail({ portions: [SATURDAY] }), restored: [SATURDAY.portion_id], not_restored: [], lost_meals: [] }),
      })
      const { user } = await opensWith(SATURDAY)
      await performs(user, 'Sortir', 'Sortir 1 part')

      await user.click(await within(sheet()).findByRole('button', { name: gestures.undo }))

      await waitFor(() => expect(said()).toBe('Annulé.'))
      expect(yes()).toBeNull()
    })
  })

  describe('ouverte par « Congèle-les » de la semaine (§ 5, priorité 3)', () => {
    /** Le frigo, puis la fiche du curry comme l'ouvre la bulle de la semaine. */
    async function opensToFreeze(portions: DishPortion[], { preloaded = false, freezeFree = { wontLast: null } as FreezeFree } = {}) {
      // La coque pose le focus au contenu quand le chemin change ; derrière la feuille modale, un navigateur le refuse.
      focusLikeBrowsers()
      answers(VIEW, curryDetail({ portions }))
      // Rejoués, les effets de la fiche passeraient après l'ouverture de la feuille et cacheraient l'ordre de l'appli construite.
      const routeur = mount('/frigo', { strict: !preloaded })
      await screen.findByRole('tab', { name: texts.place.freezer })
      const target = { to: '/frigo/plat/$dishId', params: { dishId: CURRY.dish_id }, state: { freezeFree } } as const
      if (preloaded) {
        const { queryClient } = routeur.options.context
        await act(() => Promise.all([queryClient.ensureQueryData(dishOptions(CURRY.dish_id)), queryClient.ensureQueryData(foyerOptions)]))
      }
      await act(() => routeur.navigate(target))
      await within(await screen.findByRole('dialog')).findByRole('list', { name: texts.dish.portions })
      return { user: userEvent.setup() }
    }

    it('« Combien ? » s’ouvre sur les parts libres que la bulle nomme, jamais sur une part prévue', async () => {
      // Le serveur prendrait d'abord la part prévue : la fiche ne lui demande pas lesquelles prendre.
      const api = gestureApi({ selection: () => [PLANNED, MINE] })
      const { user } = await opensToFreeze([PLANNED, MINE, HERS, EXPIRED])

      await waitFor(() => expect(within(sheet()).getByRole('heading', { name: gestures.howMany })).toHaveFocus())
      expect(pressed()).toEqual([tokens()[1], tokens()[2]])
      await user.click(button('Congeler 2 parts'))

      await waitFor(() => expect(api.sent).toHaveLength(1))
      expect(api.sent[0]).toMatchObject({ route: 'freezings', body: { parts: chosen(MINE, HERS), release_planned: false } })
    })

    it('d’une proposition pas encore acceptée, « Combien ? » s’ouvre sur les parts qui ne tiendront pas, jamais sur celles qu’elle place (verif-parcours, l.876)', async () => {
      // La part de Sam, que la proposition met à dimanche soir, est encore libre tant qu'elle n'est pas acceptée.
      const lasting = dishPortion({ for_person_id: LEA, version: 6, due_on: '2026-11-21' })
      const api = gestureApi({ selection: () => [MINE] })
      const wontLast = { dueOn: MINE.due_on, count: 1, placed: [MINE.portion_id] }
      const { user } = await opensToFreeze([MINE, HERS, lasting], { freezeFree: { wontLast } })

      await waitFor(() => expect(within(sheet()).getByRole('heading', { name: gestures.howMany })).toHaveFocus())
      expect(pressed()).toEqual([tokens()[1]])
      await user.click(button('Congeler 1 part'))

      await waitFor(() => expect(api.sent).toHaveLength(1))
      expect(api.sent[0]).toMatchObject({ route: 'freezings', body: { parts: chosen(HERS), release_planned: false } })
    })

    it('le plat déjà lu (le lien survolé l’a préchargé), le focus reste sur « Combien ? » une fois la feuille ouverte', async () => {
      gestureApi()
      await opensToFreeze([MINE, HERS], { preloaded: true })

      await waitFor(() => expect(within(sheet()).getByRole('heading', { name: gestures.howMany })).toHaveFocus())
    })

    it('rouverte par l’historique d’avant que la semaine dise quoi congeler, la fiche s’ouvre sur ses gestes', async () => {
      gestureApi()
      await opensToFreeze([MINE, HERS], { freezeFree: true as unknown as FreezeFree })

      expect(button('Congeler')).toBeInTheDocument()
      expect(within(sheet()).queryByRole('heading', { name: gestures.howMany })).toBeNull()
    })

    it('sans part libre (placées entre-temps), la fiche s’ouvre sur ses gestes', async () => {
      gestureApi()
      await opensToFreeze([PLANNED])

      expect(button('Congeler')).toBeInTheDocument()
      expect(within(sheet()).queryByRole('heading', { name: gestures.howMany })).toBeNull()
    })
  })

  it('« Retour » revient aux gestes, le focus sur celui qui a ouvert « Combien ? »', async () => {
    const api = gestureApi()
    const { user } = await opensWith(MINE, HERS)
    await user.click(button('Congeler'))
    await within(sheet()).findByRole('button', { name: 'Congeler 1 part' })

    await user.click(button(gestures.back))

    expect(button('Congeler')).toHaveFocus()
    expect(within(sheet()).queryByRole('heading', { name: gestures.howMany })).toBeNull()
    expect(api.sent).toEqual([])
    // Hors de « Combien ? », la fiche ne demande aucun choix au serveur.
    expect(api.selections).toEqual(['freeze 1'])
  })

  it('le geste fait, le frigo se relit et la semaine est à relire', async () => {
    gestureApi()
    const { reads, routeur, user } = await opensWith(MINE, HERS)
    const { queryClient } = routeur.options.context
    queryClient.setQueryData(['week'], {})

    await performs(user, 'Jeter', 'Jeter 1 part')

    await waitFor(() => expect(reads.fridge).toHaveLength(2))
    expect(queryClient.getQueryState(['week'])?.isInvalidated).toBe(true)
  })

  const TUESDAY_DINNER = { day: '2026-11-17', meal: 'dinner', person_id: SAM } as const

  it('« Annuler » rend les parts et le repas qu’elles quittaient : la fiche relue, le focus sur le jeton rendu', async () => {
    const api = gestureApi({
      gesture: () => done(curryDetail({ portions: [HERS] }), { released_meals: [TUESDAY_DINNER] }),
      cancellation: () =>
        HttpResponse.json({ dish: curryDetail({ portions: [HERS, MINE] }), restored: [MINE.portion_id], not_restored: [], lost_meals: [] }),
    })
    const { reads, user } = await opensWith(MINE, HERS)
    await performs(user, 'Jeter', 'Jeter 1 part')

    await user.click(await within(sheet()).findByRole('button', { name: gestures.undo }))

    await waitFor(() => expect(said()).toBe('Annulé.'))
    expect(api.cancellations).toEqual([{ gestureId: GESTURE, key: expect.stringMatching(KEY) }])
    expect(tokens()).toHaveLength(2)
    expect(tokenOf(1)).toHaveFocus()
    expect(within(sheet()).queryByRole('button', { name: gestures.undo })).toBeNull()
    await waitFor(() => expect(reads.fridge).toHaveLength(3))
  })

  it.each([
    { lost: [TUESDAY_DINNER], phrase: 'Annulé. Une part revient libre : le repas de mardi soir a changé entre-temps.' },
    {
      lost: [TUESDAY_DINNER, { day: '2026-11-19', meal: 'lunch', person_id: LEA } as const],
      phrase: 'Annulé. 2 parts reviennent libres : les repas de mardi soir et du jeudi midi de Léa ont changé entre-temps.',
    },
  ])('« Annuler » laisse libre une part dont le repas a changé depuis, et le nomme : « $phrase »', async ({ lost, phrase }) => {
    gestureApi({
      gesture: () => done(curryDetail({ portions: [] }), { released_meals: lost }),
      cancellation: () =>
        HttpResponse.json({
          dish: curryDetail({ portions: [MINE, HERS] }),
          restored: [MINE.portion_id, HERS.portion_id],
          not_restored: [],
          lost_meals: lost,
        }),
    })
    const { user } = await opensWith(MINE, HERS)
    await user.click(button('Jeter'))
    await user.click(await within(sheet()).findByRole('button', { name: gestures.more }))
    await user.click(await within(sheet()).findByRole('button', { name: 'Jeter 2 parts' }))

    await user.click(await within(sheet()).findByRole('button', { name: gestures.undo }))

    await waitFor(() => expect(said()).toBe(phrase))
  })

  it('« Annuler » laisse une part changée depuis, et le dit', async () => {
    gestureApi({
      gesture: () => done(null),
      cancellation: () =>
        HttpResponse.json({ dish: curryDetail({ portions: [MINE] }), restored: [MINE.portion_id], not_restored: [HERS.portion_id], lost_meals: [] }),
    })
    const { user } = await opensWith(MINE, HERS)
    await user.click(button('Jeter'))
    await user.click(await within(sheet()).findByRole('button', { name: gestures.more }))
    await user.click(await within(sheet()).findByRole('button', { name: 'Jeter 2 parts' }))

    await user.click(await within(sheet()).findByRole('button', { name: gestures.undo }))

    // Aucun repas n'était vidé : la part rendue ne revient pas « sans repas prévu ».
    await waitFor(() => expect(said()).toBe('Annulé. Une part avait changé : je la laisse.'))
  })

  it('« Annuler » disparaît pendant l’envoi ; refusé sans raison connue, « Pas noté. » et il revient', async () => {
    let answer: (response: Response) => void = () => {}
    const api = gestureApi({ cancellation: () => new Promise<Response>((resolve) => (answer = resolve)) })
    const { user } = await opensWith(MINE, HERS)
    await performs(user, 'Jeter', 'Jeter 1 part')

    await user.click(await within(sheet()).findByRole('button', { name: gestures.undo }))

    await waitFor(() => expect(within(sheet()).queryByRole('button', { name: gestures.undo })).toBeNull())
    answer(problem(422))
    await waitFor(() => expect(said()).toBe(gestures.write.refused))
    expect(button(gestures.undo)).toBeInTheDocument()
    expect(api.cancellations).toHaveLength(1)
  })

  it('« Annuler » trop tard : la fiche relue, et « Trop tard pour annuler. »', async () => {
    gestureApi({ cancellation: () => refusal('annulation_trop_tard', { dish: curryDetail({ portions: [HERS] }) }) })
    const { user } = await opensWith(MINE, HERS)
    await performs(user, 'Jeter', 'Jeter 1 part')

    await user.click(await within(sheet()).findByRole('button', { name: gestures.undo }))

    await waitFor(() => expect(said()).toBe('Trop tard pour annuler.'))
    expect(tokens()).toHaveLength(1)
  })

  it('« Annuler » reste offert 6 secondes, pas plus', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      gestureApi()
      const { user } = await opensWith(MINE, HERS)
      await performs(user, 'Jeter', 'Jeter 1 part')
      await within(sheet()).findByRole('button', { name: gestures.undo })

      act(() => void vi.advanceTimersByTime(5_000))
      expect(button(gestures.undo)).toBeInTheDocument()
      act(() => void vi.advanceTimersByTime(1_100))
      expect(within(sheet()).queryByRole('button', { name: gestures.undo })).toBeNull()
      expect(said()).toBe('Merci ! Frigo propre.')
    } finally {
      vi.useRealTimers()
    }
  })

  it('la dernière part jetée : plus de jeton, la phrase garde le focus, « Annuler » reste offert', async () => {
    gestureApi({ gesture: () => done(null) })
    const { user } = await opensWith(MINE)

    await performs(user, 'Jeter', 'Jeter 1 part')

    await waitFor(() => expect(said()).toBe('Merci ! Frigo propre.'))
    expect(within(sheet()).queryByRole('list')).toBeNull()
    expect(within(sheet()).getByRole('status')).toHaveFocus()
    expect(button(gestures.undo)).toBeInTheDocument()
  })

  it('les parts ont changé entre-temps : rien n’est écrit, la fiche se met à jour et le dit', async () => {
    gestureApi({ gesture: () => refusal('parts_changees', { dish: curryDetail({ portions: [HERS] }) }) })
    const { user } = await opensWith(MINE, HERS)

    await performs(user, 'Jeter', 'Jeter 1 part')

    await waitFor(() => expect(said()).toBe('Les parts ont changé. Rien n’est fait : voici la fiche à jour.'))
    expect(tokens()).toEqual(['Une part dressée pour Léa, 324 g, 480 kcal, 28 g de protéines'])
    expect(within(sheet()).queryByRole('heading', { name: gestures.howMany })).toBeNull()
    expect(within(sheet()).queryByRole('button', { name: gestures.undo })).toBeNull()
    expect(within(sheet()).getByRole('status')).toHaveFocus()
  })

  it('un plat qui n’est plus là (404) : la fiche le dit', async () => {
    let gone = false
    gestureApi({
      gesture: () => {
        gone = true
        return problem(404)
      },
    })
    const { user } = await opensCurry('/frigo', () => (gone ? problem(404) : HttpResponse.json(curryDetail({ portions: [MINE] }))))
    await within(sheet()).findByRole('list', { name: texts.dish.portions })

    await performs(user, 'Jeter', 'Jeter 1 part')

    expect(await within(sheet()).findByText(texts.dish.gone)).toBeInTheDocument()
  })

  it('l’issue inconnue : « Pas sûr que ce soit noté. » ; « Réessayer » rejoue le même geste sous la même clé', async () => {
    let answers = 0
    const api = gestureApi({ gesture: () => (++answers === 1 ? refusal('requete_en_cours') : done(curryDetail({ portions: [HERS] }))) })
    const { user } = await opensWith(MINE, HERS)
    await performs(user, 'Jeter', 'Jeter 1 part')

    expect(await within(sheet()).findByText(gestures.write.uncertain)).toBeInTheDocument()
    await user.click(button(gestures.write.retry))

    await waitFor(() => expect(said()).toBe('Merci ! Frigo propre.'))
    expect(api.sent).toHaveLength(2)
    expect(api.sent[1]).toEqual(api.sent[0])
  })

  it('refusé sans raison connue : « Pas noté. », « Combien ? » reste, et un nouvel appui part sous un autre identifiant', async () => {
    let answers = 0
    const api = gestureApi({ gesture: () => (++answers === 1 ? problem(422) : done(curryDetail({ portions: [HERS] }))) })
    const { user } = await opensWith(MINE, HERS)
    await performs(user, 'Jeter', 'Jeter 1 part')

    expect(await within(sheet()).findByText(gestures.write.refused)).toBeInTheDocument()
    await user.click(button('Jeter 1 part'))

    await waitFor(() => expect(said()).toBe('Merci ! Frigo propre.'))
    expect(api.sent).toHaveLength(2)
    expect(api.sent[1]!.key).not.toBe(api.sent[0]!.key)
    expect(api.sent[1]!.body.id).not.toBe(api.sent[0]!.body.id)
  })

  it('hors ligne : « En attente. », puis le geste part au retour du réseau', async () => {
    const api = gestureApi()
    const { user } = await opensWith(MINE, HERS)
    await user.click(button('Jeter'))
    await within(sheet()).findByRole('button', { name: 'Jeter 1 part' })
    onlineManager.setOnline(false)

    await user.click(button('Jeter 1 part'))

    expect(await within(sheet()).findByText(gestures.write.pending)).toBeInTheDocument()
    expect(api.sent).toEqual([])
    onlineManager.setOnline(true)
    await waitFor(() => expect(said()).toBe('Merci ! Frigo propre.'))
    expect(api.sent).toHaveLength(1)
  })

  it('un double appui ne jette qu’une fois', async () => {
    let answer: (response: Response) => void = () => {}
    const api = gestureApi({ gesture: () => new Promise<Response>((resolve) => (answer = resolve)) })
    const { user } = await opensWith(MINE, HERS)
    await user.click(button('Jeter'))

    await user.dblClick(await within(sheet()).findByRole('button', { name: 'Jeter 1 part' }))
    await waitFor(() => expect(api.sent).toHaveLength(1))
    answer(done(curryDetail({ portions: [HERS] })))

    await waitFor(() => expect(said()).toBe('Merci ! Frigo propre.'))
    expect(api.sent).toHaveLength(1)
  })

  it('un 409 qui n’est pas un problème de l’API n’est pas un refus connu : « Pas noté. », et la fiche n’est pas remplacée', async () => {
    gestureApi({ gesture: () => HttpResponse.json({ code: 'parts_changees', dish: curryDetail({ portions: [] }) }, { status: 409 }) })
    const { user } = await opensWith(MINE, HERS)

    await performs(user, 'Jeter', 'Jeter 1 part')

    expect(await within(sheet()).findByText(gestures.write.refused)).toBeInTheDocument()
    expect(tokens()).toHaveLength(2)
    expect(button('Jeter 1 part')).toBeInTheDocument()
  })

  it('une relecture de la fiche après le geste ne reprend pas le focus', async () => {
    gestureApi()
    const { routeur, user } = await opensWith(MINE, HERS)
    await performs(user, 'Jeter', 'Jeter 1 part')
    await waitFor(() => expect(tokenOf(0)).toHaveFocus())
    button(gestures.undo).focus()

    act(() => void routeur.options.context.queryClient.setQueryData(['dish', CURRY.dish_id], curryDetail({ portions: [MINE, HERS] })))

    await waitFor(() => expect(tokens()).toHaveLength(2))
    expect(button(gestures.undo)).toHaveFocus()
  })

  it('le choix illisible n’est pas un choix vide : « Réessayer » le relit', async () => {
    let failing = true
    const api = gestureApi()
    serveur.use(http.get(`${API}/dishes/:dishId/selections`, () => (failing ? problem(503) : HttpResponse.json({ portions: chosen(MINE) }))))
    const { user } = await opensWith(MINE, HERS)
    await user.click(button('Jeter'))

    expect(await within(sheet()).findByText(gestures.unread)).toBeInTheDocument()
    expect(within(sheet()).queryByRole('button', { name: /^Jeter \d/ })).toBeNull()
    failing = false
    await user.click(button(texts.dish.retry))

    expect(await within(sheet()).findByRole('button', { name: 'Jeter 1 part' })).toBeInTheDocument()
    expect(api.selections).toEqual([])
  })

  it('le serveur ne prendrait plus aucune part : « Combien ? » le dit, n’offre rien à envoyer, et la fiche se relit', async () => {
    const api = gestureApi({ selection: () => [] })
    const { reads, user } = await opensWith(MINE, HERS)

    await user.click(button('Jeter'))

    expect(await within(sheet()).findByText(gestures.noneLeft)).toBeInTheDocument()
    expect(within(sheet()).queryByRole('button', { name: /^Jeter \d/ })).toBeNull()
    await waitFor(() => expect(reads.dishes).toHaveLength(2))
    expect(api.sent).toEqual([])
  })

  it('n’a aucune violation axe, « Combien ? » ouvert', async () => {
    gestureApi()
    const { user } = await opensWith(MINE, PLANNED)
    await user.click(button('Jeter'))
    await within(sheet()).findByRole('button', { name: 'Jeter 1 part' })

    expect(await verifieAxe(document.body)).toEqual([])
  })

  describe('« En manger une » et « Je l’ai mangée » (§ 9, § 10)', () => {
    const ENTRY = '00000000-0000-4000-8000-0000000000e1'
    const TONIGHT = dishPortion({ for_person_id: SAM, version: 6, planned_on: { day: TODAY, meal: 'dinner', person_id: SAM, slot_version: 1 } })
    const toDiscardSince = (since: string, overrides: Partial<DishPortion> = {}) =>
      dishPortion({
        for_person_id: null,
        version: 5,
        state: 'to_discard',
        cooked_on: '2026-11-05',
        due_on: since,
        urgency: { code: 'to_discard', since },
        allowed: EXPIRED.allowed,
        ...overrides,
      })
    /** À jeter depuis jeudi, liée au repas de mercredi soir, pas noté. */
    const LINKED = toDiscardSince('2026-11-12', { planned_on: { day: '2026-11-11', meal: 'dinner', person_id: SAM, slot_version: 3 } })
    /** À jeter depuis sept jours : plus aucun repas où la noter. */
    const LONG_AGO = toDiscardSince('2026-11-08')
    const eaten = (after: DishDetail | null) =>
      HttpResponse.json(
        { entry: { id: ENTRY, version: 1, kind: 'meal', day: TODAY, meal: 'dinner' }, dish: after, lost_meals: [], replacement_offers: [], release_offer: null, patch: {} },
        { status: 201 },
      )
    const removed = (after: DishDetail | null) => HttpResponse.json({ dish: after, week_patch: {}, released_meals: [] })
    /** Un repas pas noté des sept derniers jours, tel que le rattrapage le donne. */
    const notNoted = (day: string, meal: 'lunch' | 'dinner') => ({ day, meal, kind: 'empty', dish: null, portion: null, other_label: null, slot_version: 0 })

    /** Le repas qu'« Aujourd'hui » montre, et les repas pas notés de la personne ; les lectures reçues. */
    function mealsApi(options: { meal?: 'lunch' | 'dinner'; today?: () => Response; notNoted?: ReturnType<typeof notNoted>[] } = {}) {
      const reads = { today: 0, catchUp: [] as (string | null)[] }
      serveur.use(
        http.get(`${API}/me/today`, () => {
          reads.today += 1
          return options.today?.() ?? HttpResponse.json(todayState({ day: TODAY, meal: options.meal ?? 'dinner' }))
        }),
        http.get(`${API}/me/catch-up`, ({ request }) => {
          reads.catchUp.push(new URL(request.url).searchParams.get('for_person_id'))
          return HttpResponse.json({ meals: options.notNoted ?? [] })
        }),
      )
      return reads
    }

    it('« En manger une » note les parts choisies sur le repas montré, à leur version, sous une clé ; le plat prévu à ce repas redevient libre', async () => {
      mealsApi()
      const api = gestureApi({ selection: () => [MINE], gesture: () => eaten(curryDetail({ portions: [HERS] })) })
      const { user } = await opensWith(MINE, HERS)

      await user.click(button('En manger une'))

      expect(await within(sheet()).findByRole('heading', { name: gestures.howMany })).toHaveFocus()
      await user.click(await within(sheet()).findByRole('button', { name: 'Manger 1 part ce soir' }))

      await waitFor(() => expect(said()).toBe('Bon appétit !'))
      expect(api.selections).toEqual(['eat 1'])
      expect(api.sent).toHaveLength(1)
      expect(api.sent[0]!.route).toBe('eatings')
      expect(api.sent[0]!.key).toMatch(KEY)
      expect(api.sent[0]!.body).toEqual({
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        parts: chosen(MINE),
        day: TODAY,
        meal: 'dinner',
        part_fate: 'fridge',
        expired_ok: false,
      })
      expect(tokens()).toEqual(['Une part dressée pour Léa, 324 g, 480 kcal, 28 g de protéines'])
      expect(tokenOf(0)).toHaveFocus()
      // « Annuler » ne suit que « Jeté », « Sortir » et « Congeler » (§ 10).
      expect(within(sheet()).queryByRole('button', { name: gestures.undo })).toBeNull()
    })

    it('plusieurs parts au même repas, celle de l’autre comprise : « Manger 2 parts ce midi » quand « Aujourd’hui » montre le midi', async () => {
      mealsApi({ meal: 'lunch' })
      const api = gestureApi({ selection: (count) => [MINE, HERS].slice(0, count), gesture: () => eaten(null) })
      const { user } = await opensWith(MINE, HERS)
      await user.click(button('En manger une'))
      await within(sheet()).findByRole('button', { name: 'Manger 1 part ce midi' })

      await user.click(button(gestures.more))
      await user.click(await within(sheet()).findByRole('button', { name: 'Manger 2 parts ce midi' }))

      await waitFor(() => expect(said()).toBe('Bon appétit !'))
      expect(api.sent[0]!.body).toMatchObject({ parts: chosen(MINE, HERS), day: TODAY, meal: 'lunch' })
    })

    it('dit avant les repas que les parts quittent, sauf celui où on les mange', async () => {
      mealsApi()
      gestureApi({ selection: () => [PLANNED, TONIGHT], gesture: () => eaten(curryDetail({ portions: [MINE] })) })
      const { user } = await opensWith(MINE, PLANNED, TONIGHT)
      await user.click(button('En manger une'))
      await user.click(button(gestures.more))

      expect(await within(sheet()).findByRole('button', { name: 'Manger 2 parts ce soir' })).toBeInTheDocument()
      expect(within(sheet()).getByText('Je la retire du mardi soir de Léa.')).toBeInTheDocument()
    })

    it('le repas montré pas lu : rien ne se mange, et « Réessayer » le relit', async () => {
      let fails = true
      mealsApi({ today: () => (fails ? problem(503) : HttpResponse.json(todayState({ day: TODAY, meal: 'dinner' }))) })
      const api = gestureApi({ selection: () => [MINE] })
      const { user } = await opensWith(MINE)
      await user.click(button('En manger une'))

      expect(await within(sheet()).findByText(gestures.unreadMeals)).toBeInTheDocument()
      expect(within(sheet()).queryByRole('button', { name: /^Manger/ })).toBeNull()
      fails = false
      await user.click(button(texts.dish.retry))

      expect(await within(sheet()).findByRole('button', { name: 'Manger 1 part ce soir' })).toBeInTheDocument()
      expect(api.sent).toEqual([])
    })

    it.each([
      ['parts_changees', 'Les parts ont changé. Rien n’est fait : voici la fiche à jour.'],
      ['part_non_eligible', 'Les parts ont changé. Rien n’est fait : voici la fiche à jour.'],
      ['repas_change', 'Le repas a changé. Rien n’est fait : voici la fiche à jour.'],
      ['repas_deja_note', 'Ce repas est déjà noté. Rien n’est fait.'],
    ])('refusé (%s) : rien n’est mangé, la fiche relue se montre et la phrase dit pourquoi', async (code, phrase) => {
      mealsApi()
      gestureApi({ selection: () => [MINE], gesture: () => refusal(code, { dish: curryDetail({ portions: [HERS] }) }) })
      const { user } = await opensWith(MINE, HERS)

      await performs(user, 'En manger une', 'Manger 1 part ce soir')

      await waitFor(() => expect(said()).toBe(phrase))
      expect(tokens()).toEqual(['Une part dressée pour Léa, 324 g, 480 kcal, 28 g de protéines'])
      expect(within(sheet()).queryByRole('heading', { name: gestures.howMany })).toBeNull()
    })

    it('« Je l’ai mangée » d’une part liée à un repas passé pas noté : « Tu l’as mangée mercredi soir ? », « Oui » la note sur ce repas', async () => {
      const reads = mealsApi()
      const api = gestureApi({ gesture: () => eaten(curryDetail({ portions: [MINE] })) })
      const { user } = await opensWith(MINE, LINKED)

      await user.click(button('Je l’ai mangée'))

      expect(within(sheet()).getByRole('heading', { name: 'Tu l’as mangée mercredi soir\u202f?' })).toHaveFocus()
      await user.click(button(gestures.ateYes))

      await waitFor(() => expect(said()).toBe('C’est noté.'))
      expect(api.sent).toHaveLength(1)
      expect(api.sent[0]!.route).toBe('eatings')
      expect(api.sent[0]!.key).toMatch(KEY)
      expect(api.sent[0]!.body).toEqual({
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        parts: chosen(LINKED),
        day: '2026-11-11',
        meal: 'dinner',
        part_fate: 'fridge',
        expired_ok: true,
      })
      expect(api.selections).toEqual([])
      expect(reads.catchUp).toEqual([])
      expect(within(sheet()).queryByRole('button', { name: gestures.undo })).toBeNull()
    })

    it.each([
      ['à jeter depuis aujourd’hui : les repas pas notés, les plus récents d’abord', EXPIRED, [notNoted('2026-11-13', 'lunch'), notNoted('2026-11-14', 'dinner')], ['samedi soir', 'vendredi midi']],
      ['à jeter depuis sept jours : « Il y a plus longtemps » en plus', LONG_AGO, [notNoted('2026-11-14', 'dinner')], ['samedi soir', 'Il y a plus longtemps']],
      ['à jeter depuis sept jours, tous les repas notés', LONG_AGO, [], ['Il y a plus longtemps']],
      [
        'cuisinée jeudi : seulement les repas depuis jeudi, ceux d’avant ne l’ont pas vue',
        toDiscardSince('2026-11-15', { cooked_on: '2026-11-12' }),
        [notNoted('2026-11-11', 'dinner'), notNoted('2026-11-12', 'lunch'), notNoted('2026-11-12', 'dinner'), notNoted('2026-11-13', 'lunch')],
        ['vendredi midi', 'jeudi soir', 'jeudi midi'],
      ],
      [
        'sans jour de cuisson : tous les repas pas notés',
        toDiscardSince('2026-11-15', { cooked_on: null }),
        [notNoted('2026-11-11', 'dinner'), notNoted('2026-11-13', 'lunch')],
        ['vendredi midi', 'mercredi soir'],
      ],
    ])('« Je l’ai mangée » d’une part liée à aucun repas, %s', async (_case, portion, meals, offered) => {
      const reads = mealsApi({ notNoted: meals })
      gestureApi()
      const { user } = await opensWith(MINE, portion)

      await user.click(button('Je l’ai mangée'))

      expect(within(sheet()).getByRole('heading', { name: gestures.ateWhen })).toHaveFocus()
      await within(sheet()).findByRole('button', { name: offered[0] })
      const answers = within(sheet())
        .getAllByRole('button')
        .filter((shown) => !tokenList().contains(shown))
        .map((shown) => plain(shown.textContent))
        .filter((name) => name !== gestures.back && name !== texts.dish.close)
      expect(answers).toEqual(offered)
      expect(pressed()).toEqual(['Une part, 324 g, 480 kcal, 28 g de protéines, à jeter'])
      expect(reads.catchUp).toEqual([SAM])
    })

    it('« Je l’ai mangée » prend une part à la fois : toucher un autre jeton à jeter la remplace, et la question suit', async () => {
      mealsApi()
      const api = gestureApi({ gesture: () => eaten(curryDetail({ portions: [MINE] })) })
      const { user } = await opensWith(EXPIRED, LINKED, MINE)
      await user.click(button('Je l’ai mangée'))
      expect(within(sheet()).getByRole('heading', { name: gestures.ateWhen })).toBeInTheDocument()

      await user.click(within(tokenOf(1)).getByRole('button'))

      expect(pressed()).toHaveLength(1)
      expect(within(tokenOf(1)).getByRole('button')).toHaveAttribute('aria-pressed', 'true')
      expect(within(sheet()).getByRole('heading', { name: 'Tu l’as mangée mercredi soir\u202f?' })).toBeInTheDocument()
      expect(within(tokenOf(2)).queryByRole('button')).toBeNull()
      await user.click(button(gestures.ateYes))

      await waitFor(() => expect(api.sent).toHaveLength(1))
      expect(api.sent[0]!.body).toMatchObject({ parts: chosen(LINKED), day: '2026-11-11', meal: 'dinner', expired_ok: true })
    })

    it('« Je l’ai mangée » sur un repas pas noté la note sur ce repas, comptée mangée, pas jetée', async () => {
      mealsApi({ notNoted: [notNoted('2026-11-13', 'lunch'), notNoted('2026-11-14', 'dinner')] })
      const api = gestureApi({ gesture: () => eaten(curryDetail({ portions: [MINE] })) })
      const { user } = await opensWith(MINE, EXPIRED)
      await user.click(button('Je l’ai mangée'))

      await user.click(await within(sheet()).findByRole('button', { name: 'vendredi midi' }))

      await waitFor(() => expect(said()).toBe('C’est noté.'))
      expect(api.sent[0]!.route).toBe('eatings')
      expect(api.sent[0]!.body).toMatchObject({ parts: chosen(EXPIRED), day: '2026-11-13', meal: 'lunch', expired_ok: true })
    })

    it('« Je l’ai mangée » refusé parce que la part a été cuisinée après ce repas : la phrase le dit, pas « Les parts ont changé »', async () => {
      mealsApi({ notNoted: [notNoted('2026-11-13', 'lunch')] })
      gestureApi({ gesture: () => refusal('part_non_eligible', { dish: curryDetail({ portions: [MINE, EXPIRED] }), parts: [{ portion_id: EXPIRED.portion_id, reason: 'cooked_after' }] }) })
      const { user } = await opensWith(MINE, EXPIRED)
      await user.click(button('Je l’ai mangée'))

      await user.click(await within(sheet()).findByRole('button', { name: 'vendredi midi' }))

      await waitFor(() => expect(said()).toBe('Ce plat n’était pas encore là à ce repas. Rien n’est fait.'))
    })

    it('« Il y a plus longtemps » retire la part sans repas, pas comptée jetée (cas 52)', async () => {
      mealsApi()
      const api = gestureApi({ gesture: () => removed(curryDetail({ portions: [MINE] })) })
      const { user } = await opensWith(MINE, LONG_AGO)
      await user.click(button('Je l’ai mangée'))

      await user.click(await within(sheet()).findByRole('button', { name: gestures.ateEarlier }))

      await waitFor(() => expect(said()).toBe('C’est noté.'))
      expect(api.sent).toHaveLength(1)
      expect(api.sent[0]!.route).toBe('removals')
      expect(api.sent[0]!.key).toMatch(KEY)
      expect(api.sent[0]!.body).toEqual({ parts: chosen(LONG_AGO), reason: 'ate_it' })
    })

    it('à jeter depuis peu et tous les repas notés : rien à choisir, la phrase le dit', async () => {
      mealsApi()
      gestureApi()
      const { user } = await opensWith(MINE, EXPIRED)

      await user.click(button('Je l’ai mangée'))

      expect(await within(sheet()).findByText(gestures.allNoted)).toBeInTheDocument()
    })

    it('à jeter depuis peu, des repas pas notés mais tous d’avant le plat : la phrase ne dit pas que tout est noté', async () => {
      mealsApi({ notNoted: [notNoted('2026-11-12', 'dinner'), notNoted('2026-11-13', 'lunch')] })
      gestureApi()
      const { user } = await opensWith(MINE, toDiscardSince('2026-11-15', { cooked_on: '2026-11-15' }))

      await user.click(button('Je l’ai mangée'))

      expect(await within(sheet()).findByText('Aucun repas pas noté depuis que ce plat est là. Mangée à un repas déjà noté ? Change ce repas dans Semaine.')).toBeInTheDocument()
      expect(within(sheet()).queryByText(gestures.allNoted)).toBeNull()
    })

    it('« Retour » revient aux gestes, le focus sur « Je l’ai mangée », sans rien écrire', async () => {
      mealsApi()
      const api = gestureApi()
      const { user } = await opensWith(MINE, LINKED)
      await user.click(button('Je l’ai mangée'))

      await user.click(button(gestures.back))

      expect(button('Je l’ai mangée')).toHaveFocus()
      expect(api.sent).toEqual([])
    })

    it('n’a aucune violation axe, « Combien ? » d’« En manger une » puis « Tu l’as mangée quand ? » ouverts', async () => {
      mealsApi({ notNoted: [notNoted('2026-11-14', 'dinner')] })
      gestureApi({ selection: () => [MINE] })
      const { user } = await opensWith(MINE, EXPIRED)
      await user.click(button('En manger une'))
      await within(sheet()).findByRole('button', { name: 'Manger 1 part ce soir' })
      expect(await verifieAxe(document.body)).toEqual([])

      await user.click(button(gestures.back))
      await user.click(button('Je l’ai mangée'))
      await within(sheet()).findByRole('button', { name: 'samedi soir' })

      expect(await verifieAxe(document.body)).toEqual([])
    })
  })

  describe('« Corriger » : le jour de cuisson, pour qui, « Il y en a moins » (§ 9)', () => {
    /** Corriger et retirer ne s'annulent pas : leur réponse ne porte aucun identifiant de geste. */
    const fixed = (after: DishDetail | null) => HttpResponse.json({ dish: after, week_patch: {}, released_meals: [] })
    const correctionApi = (options: Parameters<typeof gestureApi>[0] = {}) => gestureApi({ gesture: () => fixed(curryDetail({ portions: [HERS] })), ...options })
    const CAN_ONLY_REMOVE = { ...NONE, remove: true }
    const CAN_ONLY_CORRECT = { ...NONE, correct: true }
    const corrections = () => within(sheet()).getAllByRole('button').map((shown) => plain(shown.textContent))
    const chips = (name: string) =>
      within(within(sheet()).getByRole('group', { name }))
        .getAllByRole('button')
        .map((chip) => `${plain(chip.textContent)}${chip.getAttribute('aria-pressed') === 'true' ? ' ✓' : ''}`)
    async function corrects(user: ReturnType<typeof userEvent.setup>, option: string) {
      await user.click(button('Corriger'))
      await user.click(button(option))
    }

    it('« Corriger » demande « Corriger quoi ? » ; « Retour » revient aux gestes, le focus sur « Corriger », sans rien demander au serveur', async () => {
      const api = correctionApi()
      const { user } = await opensWith(MINE, HERS)

      await user.click(button('Corriger'))

      expect(within(sheet()).getByRole('heading', { name: 'Corriger quoi\u202f?' })).toHaveFocus()
      expect(corrections()).toEqual(['Le jour de cuisson', 'Pour qui', 'Il y en a moins', gestures.back, texts.dish.close])
      await user.click(button(gestures.back))
      expect(button('Corriger')).toHaveFocus()
      expect(api.selections).toEqual([])
    })

    it.each([
      ['un plat acheté n’a pas de jour de cuisson à corriger', { bought: true }, [MINE], ['Pour qui', 'Il y en a moins']],
      ['un plat sans jour de cuisson non plus', { cooked_on: null }, [MINE], ['Pour qui', 'Il y en a moins']],
      ['des parts qui ne se corrigent pas : seulement « Il y en a moins »', {}, [dishPortion({ allowed: CAN_ONLY_REMOVE })], ['Il y en a moins']],
      ['des parts qui ne se retirent pas : pas d’« Il y en a moins »', {}, [dishPortion({ allowed: CAN_ONLY_CORRECT })], ['Le jour de cuisson', 'Pour qui']],
    ] as const)('%s', async (_case, dishFields, portions, offered) => {
      const { user } = await opensCurry('/frigo', curryDetail({ dish: dishFields, portions }))
      await within(sheet()).findByRole('list', { name: texts.dish.portions })

      await user.click(button('Corriger'))

      expect(corrections()).toEqual([...offered, gestures.back, texts.dish.close])
    })

    it('un foyer d’une seule personne : « Pour qui » n’est pas offert', async () => {
      serveur.use(http.get(`${API}/household`, () => HttpResponse.json({ ...HOUSEHOLD, members: HOUSEHOLD.members.slice(0, 1) })))
      const { user } = await opensWith(MINE)

      await user.click(button('Corriger'))

      expect(corrections()).toEqual(['Le jour de cuisson', 'Il y en a moins', gestures.back, texts.dish.close])
    })

    it('« Le jour de cuisson » prend toutes les parts qui se corrigent, propose les six jours d’avant, et envoie le jour choisi sans identifiant à annuler', async () => {
      const api = correctionApi({ selection: (count) => [MINE, HERS].slice(0, count) })
      const { user } = await opensWith(MINE, HERS, EXPIRED)

      await corrects(user, 'Le jour de cuisson')

      expect(within(sheet()).getByRole('heading', { name: gestures.howMany })).toHaveFocus()
      expect(await within(sheet()).findByRole('button', { name: 'Corriger 2 parts' })).toHaveAttribute('aria-disabled', 'true')
      expect(api.selections).toEqual(['correct 2'])
      expect(chips('Cuisinées quel jour\u202f?')).toEqual(['samedi 14', 'vendredi 13', 'jeudi 12', 'mercredi 11', 'mardi 10', 'lundi 9'])
      // Rien ne part tant qu'aucun jour n'est choisi, pas même l'aperçu.
      await user.click(button('Corriger 2 parts'))
      expect(api.sent).toEqual([])
      expect(api.previews).toEqual([])

      await user.click(button('vendredi 13'))
      await waitFor(() => expect(api.previews).toEqual([{ cookedOn: '2026-11-13', portionIds: [MINE.portion_id, HERS.portion_id] }]))
      expect(chips('Cuisinées quel jour\u202f?')).toEqual(['samedi 14', 'vendredi 13 ✓', 'jeudi 12', 'mercredi 11', 'mardi 10', 'lundi 9'])
      // Changer le nombre garde le jour choisi.
      await user.click(button(gestures.less))
      await within(sheet()).findByRole('button', { name: 'Corriger 1 part' })
      await user.click(button(gestures.more))
      await user.click(await within(sheet()).findByRole('button', { name: 'Corriger 2 parts' }))

      await waitFor(() => expect(said()).toBe('C’est corrigé.'))
      expect(api.sent).toEqual([{ route: 'corrections', key: expect.stringMatching(KEY), body: { parts: chosen(MINE, HERS), cooked_on: '2026-11-13' } }])
      expect(within(sheet()).queryByRole('button', { name: gestures.undo })).toBeNull()
      expect(within(sheet()).queryByRole('heading', { name: gestures.howMany })).toBeNull()
      expect(tokenOf(0)).toHaveFocus()

      // « Corriger » de nouveau efface la phrase du geste d'avant.
      await user.click(button('Corriger'))
      expect(said()).toBe('')
    })

    it('un jour de cuisson qui rend une part prévue déjà à jeter : la fiche dit avant, puis après, le repas qu’elle quitte (§ 4.2, § 9)', async () => {
      const left = { day: '2026-11-17', meal: 'dinner', person_id: LEA } satisfies ReleasedMeal
      const api = correctionApi({
        selection: () => [PLANNED],
        preview: (cookedOn) => HttpResponse.json({ released_meals: cookedOn === '2026-11-09' ? [left] : [] }),
        gesture: () => HttpResponse.json({ dish: curryDetail({ portions: [MINE] }), week_patch: {}, released_meals: [left] }),
      })
      const { user } = await opensWith(PLANNED, MINE)

      await corrects(user, 'Le jour de cuisson')
      await user.click(await within(sheet()).findByRole('button', { name: 'lundi 9' }))

      expect(await within(sheet()).findByText('Je la retire du mardi soir de Léa.')).toBeInTheDocument()
      expect(button('Corriger 1 part')).toHaveAttribute('aria-disabled', 'false')
      // Un jour qui ne la rend pas à jeter avant son repas ne dit plus rien.
      await user.click(button('samedi 14'))
      await waitFor(() => expect(api.previews.map(({ cookedOn }) => cookedOn)).toEqual(['2026-11-09', '2026-11-14']))
      await waitFor(() => expect(within(sheet()).queryByText('Je la retire du mardi soir de Léa.')).toBeNull())
      await user.click(button('lundi 9'))
      await within(sheet()).findByText('Je la retire du mardi soir de Léa.')
      await user.click(button('Corriger 1 part'))

      await waitFor(() => expect(said()).toBe('C’est corrigé. Je la retire du mardi soir de Léa.'))
      expect(api.previews.every(({ portionIds }) => portionIds.join() === PLANNED.portion_id)).toBe(true)
    })

    it('tant que l’aperçu du jour choisi n’est pas lu, la correction attend : elle ne part pas sans l’avoir dit', async () => {
      const api = correctionApi({
        selection: () => [PLANNED],
        preview: async () => {
          await delay('infinite')
          return HttpResponse.json({ released_meals: [] })
        },
      })
      const { user } = await opensWith(PLANNED, MINE)
      await corrects(user, 'Le jour de cuisson')

      await user.click(await within(sheet()).findByRole('button', { name: 'lundi 9' }))
      await waitFor(() => expect(api.previews).toHaveLength(1))
      await user.click(button('Corriger 1 part'))

      expect(button('Corriger 1 part')).toHaveAttribute('aria-disabled', 'true')
      expect(api.sent).toEqual([])
    })

    it.each([
      ['refusé (le serveur refusera aussi la correction)', () => problem(422)],
      ['en panne', () => problem(500)],
    ])('un aperçu %s ne bloque pas la correction : elle part, et dit après ce qu’elle a vidé', async (_case, preview) => {
      const left = { day: '2026-11-17', meal: 'dinner', person_id: LEA } satisfies ReleasedMeal
      const api = correctionApi({
        selection: () => [PLANNED],
        preview,
        gesture: () => HttpResponse.json({ dish: curryDetail({ portions: [MINE] }), week_patch: {}, released_meals: [left] }),
      })
      const { user } = await opensWith(PLANNED, MINE)
      await corrects(user, 'Le jour de cuisson')
      await user.click(await within(sheet()).findByRole('button', { name: 'lundi 9' }))
      await waitFor(() => expect(button('Corriger 1 part')).toHaveAttribute('aria-disabled', 'false'))

      await user.click(button('Corriger 1 part'))

      await waitFor(() => expect(said()).toBe('C’est corrigé. Je la retire du mardi soir de Léa.'))
      expect(api.sent).toHaveLength(1)
    })

    it('hors ligne, l’aperçu ne retient pas la correction : elle attend le réseau comme tout geste, puis dit ce qu’elle a vidé', async () => {
      const left = { day: '2026-11-17', meal: 'dinner', person_id: LEA } satisfies ReleasedMeal
      const api = correctionApi({
        selection: () => [PLANNED],
        gesture: () => HttpResponse.json({ dish: curryDetail({ portions: [MINE] }), week_patch: {}, released_meals: [left] }),
      })
      const { user } = await opensWith(PLANNED, MINE)
      await corrects(user, 'Le jour de cuisson')
      await within(sheet()).findByRole('button', { name: 'Corriger 1 part' })
      onlineManager.setOnline(false)

      await user.click(button('lundi 9'))
      await user.click(button('Corriger 1 part'))

      expect(await within(sheet()).findByText(gestures.write.pending)).toBeInTheDocument()
      expect(api.previews).toEqual([])
      onlineManager.setOnline(true)
      await waitFor(() => expect(said()).toBe('C’est corrigé. Je la retire du mardi soir de Léa.'))
      expect(api.sent).toHaveLength(1)
    })

    it.each([
      ['Vous deux', null],
      ['Léa', LEA],
    ])('« Pour qui » : « %s » part pour la part que le serveur choisit', async (whom, person) => {
      const api = correctionApi({ selection: () => [MINE] })
      const { user } = await opensWith(MINE, HERS)

      await corrects(user, 'Pour qui')

      await within(sheet()).findByRole('button', { name: 'Corriger 1 part' })
      expect(api.selections).toEqual(['correct 1'])
      expect(chips('Pour qui\u202f?')).toEqual(['Vous deux', 'Sam', 'Léa'])
      await user.click(button(whom))
      expect(chips('Pour qui\u202f?').filter((chip) => chip.endsWith('✓'))).toEqual([`${whom} ✓`])
      await user.click(button('Corriger 1 part'))

      await waitFor(() => expect(api.sent).toHaveLength(1))
      expect(api.sent[0]!.route).toBe('corrections')
      expect(api.sent[0]!.body).toEqual({ parts: chosen(MINE), for_person_id: person })
    })

    it('« Pour qui » nomme un membre sans prénom sans initiale inventée', async () => {
      serveur.use(
        http.get(`${API}/household`, () => HttpResponse.json({ ...HOUSEHOLD, members: [HOUSEHOLD.members[0], { ...HOUSEHOLD.members[1], first_name: null }] })),
      )
      correctionApi({ selection: () => [MINE] })
      const { user } = await opensWith(MINE)

      await corrects(user, 'Pour qui')

      await within(sheet()).findByRole('button', { name: 'Corriger 1 part' })
      expect(chips('Pour qui\u202f?')).toEqual(['Vous deux', 'Sam', 'Un membre sans prénom'])
    })

    it('« Il y en a moins » dit avant les repas que les parts quittent, retire sans compter comme jeté, sans « Annuler »', async () => {
      const api = correctionApi({ selection: (count) => [PLANNED, MINE].slice(0, count) })
      const { user } = await opensWith(PLANNED, MINE, HERS)

      await corrects(user, 'Il y en a moins')

      expect(await within(sheet()).findByText('Je la retire du mardi soir de Léa.')).toBeInTheDocument()
      expect(api.selections).toEqual(['remove 1'])
      await user.click(button(gestures.more))

      await user.dblClick(await within(sheet()).findByRole('button', { name: 'Retirer 2 parts' }))

      await waitFor(() => expect(said()).toBe('2 parts retirées.'))
      expect(api.sent).toEqual([{ route: 'removals', key: expect.stringMatching(KEY), body: { parts: chosen(PLANNED, MINE), reason: 'fewer' } }])
      expect(within(sheet()).queryByRole('button', { name: gestures.undo })).toBeNull()
    })

    it('« Retirer 1 part » : « Une part retirée. »', async () => {
      correctionApi({ selection: () => [MINE] })
      const { user } = await opensWith(MINE, HERS)
      await corrects(user, 'Il y en a moins')

      await user.click(await within(sheet()).findByRole('button', { name: 'Retirer 1 part' }))

      await waitFor(() => expect(said()).toBe('Une part retirée.'))
    })

    it.each([
      ['Le jour de cuisson', 'Corriger 1 part'],
      ['Il y en a moins', 'Retirer 1 part'],
    ])('« Retour » de « Combien ? » revient à « Corriger quoi ? », le focus sur « %s »', async (option, confirm) => {
      const api = correctionApi({ selection: () => [MINE] })
      const { user } = await opensWith(MINE)
      await corrects(user, option)
      await within(sheet()).findByRole('button', { name: confirm })

      await user.click(button(gestures.back))

      expect(button(option)).toHaveFocus()
      expect(within(sheet()).getByRole('heading', { name: 'Corriger quoi\u202f?' })).toBeInTheDocument()
      expect(api.sent).toEqual([])
    })

    it('rouvert après « Retour », « Le jour de cuisson » a oublié le jour choisi', async () => {
      correctionApi({ selection: () => [MINE] })
      const { user } = await opensWith(MINE)
      await corrects(user, 'Le jour de cuisson')
      await user.click(await within(sheet()).findByRole('button', { name: 'samedi 14' }))
      await user.click(button(gestures.back))

      await user.click(button('Le jour de cuisson'))

      await within(sheet()).findByRole('button', { name: 'Corriger 1 part' })
      expect(chips('Cuisinée quel jour\u202f?')).not.toContain('samedi 14 ✓')
      expect(button('Corriger 1 part')).toHaveAttribute('aria-disabled', 'true')
    })

    it('une correction refusée (un jour plus tard que la cuisson d’une part) : « Pas noté. », « Combien ? » et le jour choisi restent', async () => {
      const api = correctionApi({ selection: () => [MINE], gesture: () => HttpResponse.json({ title: 'x', status: 422, code: 'correction_non_prudente' }, { status: 422, headers: { 'Content-Type': 'application/problem+json' } }) })
      const { user } = await opensWith(MINE)
      await corrects(user, 'Le jour de cuisson')
      await user.click(button('jeudi 12'))

      await user.click(await within(sheet()).findByRole('button', { name: 'Corriger 1 part' }))

      expect(await within(sheet()).findByText(gestures.write.refused)).toBeInTheDocument()
      expect(chips('Cuisinée quel jour\u202f?').filter((chip) => chip.endsWith('✓'))).toEqual(['jeudi 12 ✓'])
      expect(button('Corriger 1 part')).toHaveAttribute('aria-disabled', 'false')
      expect(api.sent).toHaveLength(1)
    })

    it('les parts ont changé entre-temps : rien n’est retiré, la fiche se met à jour et le dit', async () => {
      correctionApi({ selection: () => [MINE], gesture: () => refusal('part_non_eligible', { dish: curryDetail({ portions: [HERS] }), parts: [{ portion_id: MINE.portion_id, reason: 'eaten' }] }) })
      const { user } = await opensWith(MINE, HERS)
      await corrects(user, 'Il y en a moins')

      await user.click(await within(sheet()).findByRole('button', { name: 'Retirer 1 part' }))

      await waitFor(() => expect(said()).toBe('Les parts ont changé. Rien n’est fait : voici la fiche à jour.'))
      expect(tokens()).toEqual(['Une part dressée pour Léa, 324 g, 480 kcal, 28 g de protéines'])
      expect(within(sheet()).queryByRole('heading', { name: 'Corriger quoi\u202f?' })).toBeNull()
    })

    it('n’a aucune violation axe, « Corriger quoi ? » puis le choix du jour ouverts', async () => {
      correctionApi({ selection: () => [MINE] })
      const { user } = await opensWith(MINE, HERS)
      await user.click(button('Corriger'))
      expect(await verifieAxe(document.body)).toEqual([])

      await user.click(button('Le jour de cuisson'))
      await user.click(await within(sheet()).findByRole('button', { name: 'mardi 10' }))

      expect(await verifieAxe(document.body)).toEqual([])
    })
  })
})
