import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { DishDetail } from '../../api/ressources/dish'
import type { FridgeView } from '../../api/ressources/fridge'
import { creeRouteur } from '../../router'
import { fridge as texts } from '../../textes/fridge'
import { verifieAxe } from '../../test/axe'
import { dish, dishDetail, dishPortion, fridgeView, HOUSEHOLD, LEA, SAM } from '../../test/fridge'
import { MotionProvider } from '../../ui/MotionProvider'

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
afterEach(() => serveur.resetHandlers())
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

function mount(path: string) {
  // La fraîcheur de l'appli (`creeQueryClient`) : une lecture faite par le chargeur n'est pas refaite au montage.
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

  it('dit le jour de cuisson et la date de la part la plus pressée encore bonne', async () => {
    const expired = dishPortion({ state: 'to_discard', due_on: '2026-11-15', urgency: { code: 'to_discard', since: '2026-11-15' } })
    await opensCurry('/frigo', curryDetail({ portions: [expired, dishPortion({ due_on: '2026-11-19' })] }))

    expect(await within(sheet()).findByText('Cuisinées dimanche 15')).toBeInTheDocument()
    expect(within(sheet()).getByText('À manger avant jeudi')).toBeInTheDocument()
  })

  it.each([
    ['achetée', { dish: { bought: true, cooked_on: '2026-11-12' } }, ['Achetées le 12 novembre', 'À manger avant jeudi']],
    ['au congélateur', { portions: [dishPortion({ place: 'freezer', state: 'freezer', due_on: '2027-02-13' })] }, ['Cuisinées dimanche 15', 'À manger avant le 13 février']],
    ['bonne au-delà de six jours', { portions: [dishPortion({ state: 'taken_out', due_on: '2026-11-26' })] }, ['Cuisinées dimanche 15', 'À manger avant jeudi 26']],
    ['sans jour de cuisson', { dish: { cooked_on: null } }, ['À manger avant jeudi']],
    ['dont toutes les parts sont à jeter', { portions: [dishPortion({ state: 'to_discard', urgency: { code: 'to_discard', since: '2026-11-15' } })] }, ['Cuisinées dimanche 15']],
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
      'Une part dressée pour Léa, 255 g, 380 kcal, 22 g de protéines, au congélateur, prévue mardi soir',
      'Une part, 300 g, 450 kcal, 25 g de protéines, sortie',
      'Une part, 310 g, 460 kcal, 26 g de protéines, à jeter',
    ])
    const drawings = within(tokenList())
      .getAllByRole('listitem')
      .map((item) => plain(item.querySelector('[aria-hidden="true"]')?.textContent))
    expect(drawings).toEqual(['S 324 g 480 kcal, 28 g', 'L 255 g 380 kcal, 22 g prévue mardi soir', '300 g 450 kcal, 25 g sortie', '310 g 460 kcal, 26 g à jeter'])
    expect(within(tokenList()).getAllByRole('listitem')[1]!.querySelector('svg')).not.toBeNull()
  })

  it('une part dressée pour un membre sans prénom le dit, sans initiale', async () => {
    serveur.use(http.get(`${API}/household`, () => HttpResponse.json({ ...HOUSEHOLD, members: [HOUSEHOLD.members[0], { ...HOUSEHOLD.members[1], first_name: null }] })))
    await opensCurry('/frigo', curryDetail({ portions: [dishPortion({ for_person_id: LEA })] }))
    await within(sheet()).findByRole('list', { name: texts.dish.portions })

    expect(tokens()).toEqual(['Une part dressée pour un membre sans prénom, 324 g, 480 kcal, 28 g de protéines'])
    expect(plain(within(tokenList()).getByRole('listitem').querySelector('[aria-hidden="true"]')?.textContent)).toBe('324 g 480 kcal, 28 g')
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

  it('avant la réponse : un titre d’attente et la forme vide, aucun jeton inventé', async () => {
    await opensCurry('/frigo', async () => {
      await delay('infinite')
      return HttpResponse.json({})
    })

    expect(screen.getByRole('dialog', { name: texts.dish.untitled })).toBeInTheDocument()
    expect(within(sheet()).queryByRole('list')).toBeNull()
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
