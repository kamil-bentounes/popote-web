import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { BudgetState } from '../../api/ressources/budget'
import type { components } from '../../api/schema'
import { creeRouteur } from '../../router'
import { verifieAxe } from '../../test/axe'
import { bubble, budgetState, euros } from '../../test/budget'
import { reading } from '../../test/budget-bank'
import { currentLeftover, LEA_PERSON, LEFTOVER_ID, PROPOSAL_ID, question, review, SAM_PERSON, shortfallReview } from '../../test/budget-point'
import { jointConnection } from '../../test/budget-settings'
import { MotionProvider } from '../../ui/MotionProvider'

type MonthReview = components['schemas']['PointDuMois']
type LeftoverQuestion = components['schemas']['QuestionDuReste']
type CurrentLeftover = components['schemas']['ResteCourant']

// L'écran « Le point du mois » sur le VRAI arbre de routes et le vrai client : seul le réseau est simulé, par une fausse API qui
// suit le contrat (`/budget/reviews/{month}`, `…/decision`, `…/validations`, `/budget/leftovers/…`), décide comme le ferait la
// vraie et note tout ce qu'on lui envoie.
const API = 'http://localhost:3000/api/v1'
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }

interface Sent {
  method: string
  path: string
  ifMatch: string | null
  key: string | null
  body: unknown
}

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  onlineManager.setOnline(true)
  serveur.use(http.get(`${API}/me`, () => HttpResponse.json(SAM)))
})
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const problem = (status: number, code: string, extra: object = {}) =>
  HttpResponse.json(
    { type: `https://notre-popote.fr/problemes/${code}`, title: 'x', status, code, detail: 'x', instance: 'x', ...extra },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  )

interface FakeOptions {
  point?: MonthReview | null
  leftover?: CurrentLeftover
  /** La question que la validation ouvre (l'API l'ajoute à celle qui attend encore) ; nulle quand l'arrondi ne rend 1 € à personne. */
  born?: LeftoverQuestion | null
}

function fakeApi({ point = review(), leftover = currentLeftover(), born = null }: FakeOptions = {}) {
  const api = {
    point,
    leftover,
    born,
    sent: [] as Sent[],
    budgetReads: 0,
    /** Ce que fait l'autre membre pendant que l'écran est ouvert. */
    onAnswer: null as null | ((answer: 'accept' | 'refuse') => Response | undefined),
  }
  const note = async (request: Request) => {
    const text = await request.clone().text()
    const body: unknown = text === '' ? null : JSON.parse(text)
    api.sent.push({
      method: request.method,
      path: new URL(request.url).pathname.replace('/api/v1', ''),
      ifMatch: request.headers.get('If-Match'),
      key: request.headers.get('Idempotency-Key'),
      body,
    })
    return body
  }
  const openQuestion = () => {
    const open = api.leftover.leftover
    return open !== null && open.state !== 'decided' ? open : null
  }
  // Ce que `GET /me/budget` dit du point : dû tant qu'il n'est pas validé, puis tant que sa question du reste attend (raison `leftover`).
  const reviewOfBudget = (): BudgetState['review'] => {
    const base = { defaulted: false, figures_read_at: null }
    const open = openQuestion()
    if (api.point === null) return { ...base, month: '2026-10', state: 'not_due', reason: 'review' }
    if (api.point.state === 'due') return { ...base, month: api.point.month, state: 'due', reason: 'review' }
    if (open) return { ...base, month: open.months[0]!, state: 'due', reason: 'leftover' }
    return { ...base, month: api.point.month, state: 'done', reason: 'review' }
  }
  serveur.use(
    http.get(`${API}/me/budget`, () => {
      api.budgetReads += 1
      return HttpResponse.json(
        budgetState({
          today: '2026-12-01',
          month: '2026-12',
          calendar: { state: 'open', prepared_on: '2026-11-29', next_prepare_on: '2026-12-29' },
          bubble: bubble({ situation: 'month_review', month: '2026-11' }),
          review: reviewOfBudget(),
        }),
      )
    }),
    http.get(`${API}/budget/reviews/:month`, ({ params }) => (api.point?.month === params.month ? HttpResponse.json(api.point) : problem(404, 'point_introuvable'))),
    http.put(`${API}/budget/reviews/:month/decision`, async ({ request }) => {
      const { choice } = (await note(request)) as { choice: 'cover_from_cushion' | 'pay_more' }
      const current = api.point!
      if (current.state === 'done') return problem(409, 'point_valide')
      if (request.headers.get('If-Match') !== `"v${current.version}"`) return problem(412, 'point_perime', { current })
      if (current.missing_transfers.length > 0) return problem(409, 'virement_manquant')
      api.point = {
        ...current,
        version: current.version + 1,
        decision: {
          amount: current.shortfall,
          choice,
          decided_by: SAM_PERSON,
          effective_month: null,
          proposal_id: choice === 'pay_more' ? PROPOSAL_ID : null,
          proposal_state: choice === 'pay_more' ? 'open' : null,
        },
      }
      return HttpResponse.json(api.point)
    }),
    http.post(`${API}/budget/reviews/:month/validations`, async ({ request }) => {
      await note(request)
      const current = api.point!
      if (current.state === 'done') return HttpResponse.json(current)
      if (request.headers.get('If-Match') !== `"v${current.version}"`) return problem(412, 'point_perime', { current })
      if (current.missing_transfers.length > 0) return problem(409, 'virement_manquant')
      api.point = { ...current, version: current.version + 1, state: 'done', validated_at: '2026-12-01T08:00:00Z', validated_by: SAM_PERSON, figures_outdated: false }
      if (api.born) api.leftover = { ...api.leftover, leftover: api.born }
      return HttpResponse.json(api.point, { status: 201 })
    }),
    http.get(`${API}/budget/leftovers/current`, () => HttpResponse.json(api.leftover)),
    http.post(`${API}/budget/leftovers/:id/proposals`, async ({ request, params }) => {
      await note(request)
      const open = openQuestion()
      if (open === null || open.id !== params.id) return problem(404, 'reste_introuvable')
      if (request.headers.get('If-Match') !== `"v${open.version}"`) return problem(412, 'reste_perime', { current: api.leftover })
      api.leftover = { ...api.leftover, leftover: { ...open, version: open.version + 1, state: 'proposed', proposer: SAM_PERSON, proposal_id: PROPOSAL_ID, last_refusal: null } }
      return HttpResponse.json(api.leftover, { status: 201 })
    }),
    http.post(`${API}/budget/proposals/:id/answers`, async ({ request, params }) => {
      const { answer } = (await note(request)) as { answer: 'accept' | 'refuse' }
      const other = api.onAnswer?.(answer)
      if (other) return other
      const open = openQuestion()
      const decision = api.point?.decision
      if (open !== null && open.proposal_id === params.id) {
        // Léa proposait de garder les 60 € en coussin : accepté, le reste y va et la question se ferme.
        api.leftover = {
          ...api.leftover,
          leftover:
            answer === 'accept'
              ? null
              : { ...open, version: open.version + 1, state: 'to_decide', proposal_id: null, proposer: null, last_refusal: { id: open.proposal_id, choice: 'cushion', by: SAM_PERSON } },
        }
      } else if (api.point && decision && decision.proposal_id === params.id) {
        api.point = { ...api.point, version: api.point.version + 1, decision: { ...decision, proposal_state: answer === 'accept' ? 'accepted' : 'refused', effective_month: answer === 'accept' ? '2027-01' : null },
        }
      }
      return HttpResponse.json({ state: answer === 'accept' ? 'accepted' : 'refused' }, { status: 201 })
    }),
  )
  return api
}

function mount({ reduced = false } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: ['/budget/point'] }) })
  const rendu = render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider reduit={reduced}>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  return { routeur, user: userEvent.setup(), ...rendu }
}

// Les montants portent des espaces insécables : les attentes s'écrivent avec des espaces simples.
const plain = (text: string | null | undefined) =>
  (text ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()
const bubbleRegion = () => {
  const region = screen.queryAllByRole('status').find((candidate) => candidate.classList.contains('bulle'))
  if (region === undefined) throw new Error('la bulle n’est pas encore là')
  return region
}
const bubbleText = () => plain(bubbleRegion().textContent)
const postsList = () => screen.getByRole('list', { name: 'Les postes de novembre' })
const choices = () => screen.queryByRole('group', { name: /qui restent\s\?$|de plus\.$/ })
const choice = (name: string) => within(choices()!).getByRole('button', { name })
const bottom = () => screen.getByRole('button', { name: /^(Choisis pour les .+|Proposer|C’est noté)$/ })
const choicePhrase = () => plain(document.querySelector('[data-choice-phrase]')?.textContent)
const writeLine = () => plain(document.querySelector('[data-write="point"]')?.textContent)
const textOf = (text: string) => screen.getByText((_, element) => element?.tagName === 'P' && plain(element.textContent) === text)
const KEY = expect.stringMatching(/^"[^"]+"$/) as string

async function opens(options: FakeOptions = {}, mountOptions: Parameters<typeof mount>[0] = {}) {
  const api = fakeApi(options)
  const rendu = mount(mountOptions)
  await waitFor(() => expect(bubbleText()).not.toBe('Je lis le point…'), { timeout: 4000 })
  return { api, ...rendu }
}

/** Le point de novembre validé, et sa question du reste qui attend. */
const leftoverToDecide = (overrides: Partial<LeftoverQuestion> = {}): FakeOptions => ({
  point: review({ state: 'done', version: 4, validated_at: '2026-12-01T08:00:00Z', validated_by: SAM_PERSON }),
  leftover: currentLeftover({ leftover: question(overrides) }),
})

describe('le point du mois', () => {
  it('un reste : les postes et leurs écarts, les charges fixes, le coussin et « C’est noté » (capture 41)', async () => {
    const { container } = await opens()
    expect(document.title).toBe('Le point · Popote')
    expect(screen.getByRole('heading', { name: 'Le point de novembre', level: 1 })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Retour au budget' }).getAttribute('href')).toBe('/budget')
    expect(bubbleText()).toBe('Novembre est bouclé ! 60 € n’ont pas été dépensés.')
    expect(within(postsList()).getAllByRole('listitem').map((item) => plain(item.textContent))).toEqual([
      'Courses 470 / 500 € −30 30 € de moins',
      'Restaurants 224 / 200 € +24 dépassé de 24 €',
      'Sorties et culture 62 / 100 € −38 38 € de moins',
      'Fast-food à emporter 64 / 80 € −16 16 € de moins',
      'Charges fixes 182,40 € pile',
    ])
    expect(textOf('Dans le coussin : 0,60 €')).toBeTruthy()
    // La question du reste naît à la validation : avant, aucune part n'est connue.
    expect(choices()).toBeNull()
    expect(plain(bottom().textContent)).toBe('C’est noté')
    // « Un projet » n'existe plus (la maquette v4 le montrait encore) ; les chiffres sont ceux de la lecture du matin.
    expect(screen.queryByText(/projet/i)).toBeNull()
    expect(screen.queryByText(/Chiffres lus/)).toBeNull()
    await verifieAxe(container)
  })

  it('un « Le reprendre » jamais fait : la ligne du coussin dit ce qu’elle en compte (verif-monde-budget, l.740)', async () => {
    await opens({ point: review({ cushion: euros(153_706), untaken_to_cushion: euros(153_500) }) })
    expect(textOf('Dans le coussin : 1 537,06 €, dont 1 535 € du reste pas repris')).toBeTruthy()
  })

  it('validé, le point ne dit plus « dont » : le manque pris ensuite sur le coussin le rend plus petit que le reste versé (l.870)', async () => {
    const decision = { choice: 'cover_from_cushion', amount: euros(20_000), decided_by: null, effective_month: null, proposal_id: null, proposal_state: null } as const
    const validated = { state: 'done', version: 4, validated_at: '2027-03-01T08:00:00Z', validated_by: LEA_PERSON } as const
    await opens({ point: shortfallReview({ ...validated, shortfall: euros(20_000), cushion: euros(20_064), untaken_to_cushion: euros(39_600), decision }) })
    expect(textOf('Dans le coussin : 200,64 €. 396 € du reste pas repris y sont allés.')).toBeTruthy()
  })

  it('« C’est noté » valide le point avec sa version et une clé ; la question du reste que l’API ouvre alors a trois réponses', async () => {
    const { api, user } = await opens({ born: question() })
    await user.click(bottom())
    await waitFor(() => expect(choices()).toBeTruthy())
    expect(api.sent).toEqual([{ method: 'POST', path: '/budget/reviews/2026-11/validations', ifMatch: '"v3"', key: KEY, body: null }])
    expect(within(choices()!).getByRole('heading', { name: (name) => plain(name) === 'Les 60 € qui restent ?' })).toBeTruthy()
    expect(textOf('60 € à décider')).toBeTruthy()
    expect(within(choices()!).getAllByRole('button').map((button) => button.textContent)).toEqual(['Le reprendre', 'Le garder en coussin', 'Le déduire'])
    expect((screen.getByRole('checkbox', { name: 'Toujours pareil' }) as HTMLInputElement).checked).toBe(false)
    expect(plain(bottom().textContent)).toBe('Choisis pour les 60 €')
    expect(bottom().getAttribute('aria-disabled')).toBe('true')
    expect(document.activeElement).toBe(bubbleRegion())
  })

  it('chaque réponse dit son effet, avec les parts que rend l’API, au centime, et le virement qu’elle vise (capture 42)', async () => {
    const shares = question().shares.map((share, rank) => ({ ...share, amount: euros(rank === 0 ? 3_950 : 2_050) }))
    const { user, container } = await opens(leftoverToDecide({ shares }))
    expect(bubbleText()).toBe('Novembre est bouclé ! 60 € n’ont pas été dépensés.')
    await user.click(choice('Le reprendre'))
    expect(choice('Le reprendre').getAttribute('aria-pressed')).toBe('true')
    expect(choicePhrase()).toBe('Chacun reprend sa part. Sam : 39,50 €, Léa : 20,50 €. Vous faites le virement vers vos comptes perso : je ne vire jamais.')
    await user.click(choice('Le garder en coussin'))
    expect(choice('Le reprendre').getAttribute('aria-pressed')).toBe('false')
    expect(choicePhrase()).toBe('Un coussin. Ils restent sur le compte, pour un mois plus cher.')
    await user.click(choice('Le déduire'))
    // Décembre est préparé depuis le 29 novembre : la baisse va au premier virement pas encore préparé, celui que dit l'API.
    expect(choicePhrase()).toBe('Moins à verser. 39,50 € de moins pour toi, 20,50 € de moins pour Léa, en janvier.')
    expect(plain(bottom().textContent)).toBe('Proposer')
    expect(bottom().getAttribute('aria-disabled')).toBeNull()
    await verifieAxe(container)
  })

  it('un reste trop grand pour se partager (aucune part) : seul « Le garder en coussin » est proposé', async () => {
    await opens(leftoverToDecide({ shares: [] }))
    expect(within(choices()!).getAllByRole('button').map((button) => button.textContent)).toEqual(['Le garder en coussin'])
  })

  it('« Proposer » : la réponse et la case partent avec la version de la question et une clé, le focus va à « C’est proposé à Léa. »', async () => {
    const { api, user } = await opens(leftoverToDecide())
    await user.click(choice('Le reprendre'))
    await user.click(screen.getByRole('checkbox', { name: 'Toujours pareil' }))
    const budgetReads = api.budgetReads
    await user.click(bottom())
    await waitFor(() => expect(bubbleText()).toBe('C’est proposé à Léa.'))
    expect(document.activeElement).toBe(bubbleRegion())
    expect(api.sent).toEqual([{ method: 'POST', path: `/budget/leftovers/${LEFTOVER_ID}/proposals`, ifMatch: '"v1"', key: KEY, body: { choice: 'take', always: true } }])
    // Sans l'accord de Léa, l'argent reste mis de côté ; les virements sont ceux que l'API relit, aucun n'est touché ici.
    await waitFor(() => expect(api.budgetReads).toBeGreaterThan(budgetReads))
    expect(textOf('60 € à décider')).toBeTruthy()
    expect(choices()).toBeNull()
    expect(screen.queryByRole('button', { name: /Proposer|Choisis|C’est noté/ })).toBeNull()
  })

  it('deux touches sur « Proposer » ne proposent qu’une fois', async () => {
    const { api, user } = await opens(leftoverToDecide())
    await user.click(choice('Le garder en coussin'))
    await user.dblClick(bottom())
    await waitFor(() => expect(bubbleText()).toBe('C’est proposé à Léa.'))
    expect(api.sent).toHaveLength(1)
  })

  it('refusée : « Pas noté. », et « Réessayer » rejoue le même envoi, avec sa clé', async () => {
    const { api, user } = await opens(leftoverToDecide())
    serveur.use(
      http.post(
        `${API}/budget/leftovers/:id/proposals`,
        ({ request }) => {
          api.sent.push({ method: 'POST', path: 'refusé', ifMatch: null, key: request.headers.get('Idempotency-Key'), body: null })
          return problem(500, 'erreur_interne')
        },
        { once: true },
      ),
    )
    await user.click(choice('Le garder en coussin'))
    await user.click(bottom())
    await waitFor(() => expect(writeLine()).toBe('Pas noté. Réessayer'))
    expect(bubbleText()).toBe('Novembre est bouclé ! 60 € n’ont pas été dépensés.')
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(bubbleText()).toBe('C’est proposé à Léa.'))
    expect(api.sent).toHaveLength(2)
    expect(api.sent[1]!.key).toBe(api.sent[0]!.key)
  })

  it('la question a changé entre-temps (Léa a proposé) : rien n’est noté, l’écran relu montre sa proposition', async () => {
    const { api, user } = await opens(leftoverToDecide())
    api.leftover = currentLeftover({
      leftover: question({ version: 2, state: 'proposed', proposer: LEA_PERSON, proposal_id: PROPOSAL_ID, proposed_choice: 'take', proposed_always: false }),
    })
    await user.click(choice('Le reprendre'))
    await user.click(bottom())
    await waitFor(() => expect(bubbleText()).toBe('Léa propose : reprendre les 60 € de novembre. Toi 39 €, Léa 21 €. D’accord ?'))
    expect(writeLine()).toBe('Pas noté.')
    expect(api.sent).toHaveLength(1)
  })

  it('hors ligne : « En attente. », puis la proposition part seule, une fois, au retour du réseau', async () => {
    const { api, user } = await opens(leftoverToDecide())
    await user.click(choice('Le déduire'))
    onlineManager.setOnline(false)
    await user.click(bottom())
    await waitFor(() => expect(writeLine()).toBe('En attente.'))
    expect(api.sent).toEqual([])
    onlineManager.setOnline(true)
    await waitFor(() => expect(bubbleText()).toBe('C’est proposé à Léa.'))
    expect(api.sent).toHaveLength(1)
  })

  describe('un manque', () => {
    it('« Prendre sur le coussin » se décide, puis le point se valide, sur la version que rend la décision', async () => {
      const { api, user } = await opens({ point: shortfallReview() })
      expect(bubbleText()).toBe('Novembre a coûté 48 € de plus.')
      expect(within(choices()!).getAllByRole('button').map((button) => button.textContent)).toEqual(['Verser plus', 'Prendre sur le coussin'])
      expect(plain(bottom().textContent)).toBe('Choisis pour les 48 €')
      expect(bottom().getAttribute('aria-disabled')).toBe('true')
      expect(screen.queryByRole('checkbox')).toBeNull()
      await user.click(choice('Verser plus'))
      expect(choicePhrase()).toBe('Plus à verser. 32 € de plus pour toi, 17 € de plus pour Léa, en janvier.')
      expect(plain(bottom().textContent)).toBe('Proposer')
      await user.click(choice('Prendre sur le coussin'))
      expect(choicePhrase()).toBe('Sur le coussin. Aucun virement ne change.')
      expect(plain(bottom().textContent)).toBe('C’est noté')
      await user.click(bottom())
      await waitFor(() => expect(bubbleText()).toBe('Novembre est rangé ! Les 48 € ont été pris sur le coussin.'))
      expect(api.sent).toEqual([
        { method: 'PUT', path: '/budget/reviews/2026-11/decision', ifMatch: '"v3"', key: KEY, body: { choice: 'cover_from_cushion' } },
        { method: 'POST', path: '/budget/reviews/2026-11/validations', ifMatch: '"v4"', key: KEY, body: null },
      ])
      expect(api.sent[1]!.key).not.toBe(api.sent[0]!.key)
    })

    it('« Verser plus » est une proposition : le point se valide sans attendre Léa, « C’est proposé à Léa. »', async () => {
      const { api, user } = await opens({ point: shortfallReview() })
      await user.click(choice('Verser plus'))
      await user.click(bottom())
      await waitFor(() => expect(bubbleText()).toBe('C’est proposé à Léa.'))
      expect(api.sent.map(({ method, path, body }) => [method, path, body])).toEqual([
        ['PUT', '/budget/reviews/2026-11/decision', { choice: 'pay_more' }],
        ['POST', '/budget/reviews/2026-11/validations', null],
      ])
      expect(choices()).toBeNull()
    })

    it('un manque que le coussin ne couvre pas : seul « Verser plus » est proposé', async () => {
      await opens({ point: shortfallReview({ choices: { ...shortfallReview().choices, cover_from_cushion: false } }) })
      expect(within(choices()!).getAllByRole('button').map((button) => button.textContent)).toEqual(['Verser plus'])
    })

    it('le point a changé entre-temps (Léa propose de verser plus) : rien n’est noté, l’écran relu montre sa proposition', async () => {
      const { api, user } = await opens({ point: shortfallReview() })
      api.point = shortfallReview({ version: 4, decision: { amount: euros(4_800), choice: 'pay_more', decided_by: LEA_PERSON, effective_month: null, proposal_id: PROPOSAL_ID, proposal_state: 'open' } })
      await user.click(choice('Prendre sur le coussin'))
      await user.click(bottom())
      await waitFor(() => expect(bubbleText()).toBe('Léa propose : verser les 48 € de plus de novembre. Toi 32 €, Léa 17 €. D’accord ?'))
      expect(writeLine()).toBe('Pas noté.')
      expect(api.sent).toHaveLength(1)
      expect(screen.queryByRole('button', { name: /Choisis|C’est noté/ })).toBeNull()
    })

    it('Léa a validé le point entre-temps (409) : la ligne dit qu’elle a rangé novembre, et le focus va à la bulle relue', async () => {
      const { api, user } = await opens({ point: shortfallReview() })
      api.point = shortfallReview({
        state: 'done',
        version: 5,
        validated_at: '2026-12-01T08:00:00Z',
        validated_by: LEA_PERSON,
        decision: { amount: euros(4_800), choice: 'cover_from_cushion', decided_by: LEA_PERSON, effective_month: null, proposal_id: null, proposal_state: null },
      })
      await user.click(choice('Verser plus'))
      await user.click(bottom())
      await waitFor(() => expect(writeLine()).toBe('Léa a déjà rangé novembre.'))
      expect(bubbleText()).toMatch(/^Novembre est rangé !/)
      expect(document.activeElement).toBe(bubbleRegion())
      expect(api.sent).toHaveLength(1)
      expect(choices()).toBeNull()
    })

    it('un virement de novembre manque : la bulle dit que le point l’attend, rien ne se décide ni ne se valide', async () => {
      await opens({ point: shortfallReview({ missing_transfers: [{ person: LEA_PERSON, amount: euros(37_200) }] }) })
      expect(bubbleText()).toBe('Le point de novembre attend le virement de Léa : il en manque 372 €.')
      expect(choices()).toBeNull()
      expect(screen.queryByRole('button', { name: /Choisis|Proposer|C’est noté/ })).toBeNull()
    })

    it('les deux virements manquent : la bulle les dit, le mien d’abord', async () => {
      await opens({ point: review({ missing_transfers: [{ person: SAM_PERSON, amount: euros(69_100) }, { person: LEA_PERSON, amount: euros(37_200) }] }) })
      expect(bubbleText()).toBe('Le point de novembre attend vos deux virements : il manque 691 € du tien et 372 € de celui de Léa.')
    })

    it('le virement de Léa repart entre la lecture et l’envoi (409 virement_manquant) : rien n’est noté, le point relu dit qu’il l’attend', async () => {
      const { api, user } = await opens({ point: shortfallReview() })
      api.point = { ...api.point!, missing_transfers: [{ person: LEA_PERSON, amount: euros(37_200) }] }
      await user.click(choice('Prendre sur le coussin'))
      await user.click(bottom())
      await waitFor(() => expect(bubbleText()).toBe('Le point de novembre attend le virement de Léa : il en manque 372 €.'))
      expect(writeLine()).toBe('Pas noté.')
      expect(api.sent).toHaveLength(1)
      expect(choices()).toBeNull()
      expect(screen.queryByRole('button', { name: /Choisis|Proposer|C’est noté/ })).toBeNull()
    })

    it('Sam lit le refus de Léa pour « Verser plus »', async () => {
      await opens({
        point: shortfallReview({
          state: 'done',
          version: 6,
          decision: { amount: euros(4_800), choice: 'pay_more', decided_by: SAM_PERSON, effective_month: null, proposal_id: PROPOSAL_ID, proposal_state: 'refused' },
        }),
      })
      expect(bubbleText()).toBe('Léa a dit non pour les 48 € de novembre.')
      expect(choices()).toBeNull()
    })

    it('« D’accord » à « Verser plus » de Léa : la réponse part avec sa clé, le point relu est rangé', async () => {
      const { api, user } = await opens({
        point: shortfallReview({
          state: 'done',
          version: 5,
          decision: { amount: euros(4_800), choice: 'pay_more', decided_by: LEA_PERSON, effective_month: null, proposal_id: PROPOSAL_ID, proposal_state: 'open' },
        }),
      })
      await user.click(screen.getByRole('button', { name: 'D’accord' }))
      await waitFor(() => expect(bubbleText()).toBe('Novembre est rangé ! Les 48 € de plus s’ajoutent au virement de janvier.'))
      expect(api.sent).toEqual([{ method: 'POST', path: `/budget/proposals/${PROPOSAL_ID}/answers`, ifMatch: null, key: KEY, body: { answer: 'accept' } }])
    })

    it('rouvert, le mois réglé sur le coussin le rappelle, même décidé par Léa', async () => {
      await opens({
        point: shortfallReview({
          state: 'done',
          version: 5,
          decision: { amount: euros(4_800), choice: 'cover_from_cushion', decided_by: LEA_PERSON, proposal_id: null, proposal_state: null, effective_month: null },
        }),
      })
      expect(bubbleText()).toBe('Novembre est rangé ! Les 48 € ont été pris sur le coussin.')
    })
  })

  it.each([
    ['normal', false, true],
    ['réduit', true, false],
  ])('pile (mouvement %s) : « C’est noté » range le mois, la fête suit le mouvement (capture 44)', async (_name, reduced, confetti) => {
    const { api, user } = await opens({ point: review({ leftover: euros(0) }) }, { reduced })
    expect(bubbleText()).toBe('Novembre est bouclé ! Pile ce qui était prévu.')
    expect(choices()).toBeNull()
    // Dans jsdom, le jet finit aussitôt parti (aucune animation ne dure) : on guette son passage.
    let flew = false
    const watch = new MutationObserver(() => (flew ||= document.querySelector('[data-confettis]') !== null))
    watch.observe(document.body, { childList: true, subtree: true })
    await user.click(bottom())
    await waitFor(() => expect(bubbleText()).toBe('Novembre est rangé ! Le virement de janvier sera prêt le 29.'))
    watch.disconnect()
    expect(document.activeElement).toBe(bubbleRegion())
    expect(api.sent.map((sent) => sent.path)).toEqual(['/budget/reviews/2026-11/validations'])
    expect(flew).toBe(confetti)
    expect(screen.queryByRole('button', { name: 'C’est noté' })).toBeNull()
  })

  it('un reste que l’arrondi ne rend à personne : « C’est noté » range le mois, sans question', async () => {
    const { user } = await opens({ point: review({ leftover: euros(60) }), born: null })
    expect(bubbleText()).toBe('Novembre est bouclé ! 0,60 € n’ont pas été dépensés.')
    await user.click(bottom())
    await waitFor(() => expect(bubbleText()).toBe('Novembre est rangé ! Le virement de janvier sera prêt le 29.'))
    expect(choices()).toBeNull()
  })

  it.each([
    ['take', question({ state: 'decided', by_rule: true, choice: 'take' }), 'Novembre : chacun reprend sa part des 60 €, comme d’habitude.'],
    ['deduct', question({ state: 'decided', by_rule: true, choice: 'deduct', effective_month: '2027-01' }), 'Novembre : les 60 € sont déduits de janvier, comme d’habitude.'],
    // Au coussin, le reste est appliqué aussitôt : aucune question n'est lisible, la règle du foyer dit ce qui s'est passé.
    ['cushion', null, 'Novembre : les 60 € vont au coussin, comme d’habitude.'],
  ] as const)('la règle « Toujours pareil » (%s) s’applique toute seule à la validation : elle le dit, sans question', async (rule, born, said) => {
    const { user } = await opens({ leftover: currentLeftover({ rule }), born })
    await user.click(bottom())
    await waitFor(() => expect(bubbleText()).toBe(said))
    expect(choices()).toBeNull()
  })

  it.each([
    ['take', { choice: 'take' }, 'Novembre est rangé ! Chacun reprend sa part : Toi 39 €, Léa 21 €.'],
    ['deduct', { choice: 'deduct', effective_month: '2027-01' }, 'Novembre est rangé ! Les 60 € sont déduits du virement de janvier.'],
  ] as const)('rouvert, le mois dont le reste a été décidé à deux (%s) rappelle la décision', async (_choice, decided, said) => {
    await opens(leftoverToDecide({ version: 3, state: 'decided', ...decided }))
    expect(bubbleText()).toBe(said)
    expect(choices()).toBeNull()
  })

  it('un nouveau point avant la réponse : la question qui attendait se montre, puis les deux restes, ajoutés par l’API, dans la même', async () => {
    const october = question({ amount: euros(4_000), months: ['2026-10'] })
    const { user } = await opens({ leftover: currentLeftover({ leftover: october }), born: question({ version: 2, amount: euros(10_000), months: ['2026-10', '2026-11'] }) })
    expect(bubbleText()).toBe('Novembre est bouclé ! 60 € n’ont pas été dépensés.')
    expect(textOf('40 € à décider')).toBeTruthy()
    await user.click(bottom())
    await waitFor(() => expect(within(choices()!).getByRole('heading', { name: (name) => plain(name) === 'Les 100 € qui restent ?' })).toBeTruthy())
    expect(textOf('100 € à décider')).toBeTruthy()
    expect(bubbleText()).toBe('Novembre est bouclé ! 60 € n’ont pas été dépensés.')
  })

  it('rouvert plus tard, la question de deux mois montre le point du dernier', async () => {
    await opens(leftoverToDecide({ amount: euros(10_000), months: ['2026-10', '2026-11'] }))
    expect(screen.getByRole('heading', { name: 'Le point de novembre', level: 1 })).toBeTruthy()
    expect(within(choices()!).getByRole('heading', { name: (name) => plain(name) === 'Les 100 € qui restent ?' })).toBeTruthy()
  })

  it('sans réponse, la somme reste mise de côté et la question reste là, sans autre relance', async () => {
    const { api } = await opens(leftoverToDecide())
    expect(textOf('60 € à décider')).toBeTruthy()
    expect(choices()).toBeTruthy()
    expect(api.sent).toEqual([])
  })

  describe('la proposition de Léa', () => {
    const proposed = (overrides: Partial<LeftoverQuestion> = {}) =>
      leftoverToDecide({ version: 2, state: 'proposed', proposer: LEA_PERSON, proposal_id: PROPOSAL_ID, proposed_choice: 'cushion', proposed_always: false, ...overrides })

    it('« D’accord » : la réponse part avec sa clé, le point relu est rangé, le focus va à la bulle', async () => {
      const { api, user, container } = await opens(proposed())
      // Au coussin, la somme ne se partage pas : la bulle ne dit pas les parts.
      expect(bubbleText()).toBe('Léa propose : garder en coussin les 60 € de novembre. D’accord ?')
      expect(choices()).toBeNull()
      expect(textOf('60 € à décider')).toBeTruthy()
      await verifieAxe(container)
      await user.click(screen.getByRole('button', { name: 'D’accord' }))
      await waitFor(() => expect(bubbleText()).toBe('Novembre est rangé ! Le virement de janvier sera prêt le 29.'))
      expect(document.activeElement).toBe(bubbleRegion())
      expect(api.sent).toEqual([{ method: 'POST', path: `/budget/proposals/${PROPOSAL_ID}/answers`, ifMatch: null, key: KEY, body: { answer: 'accept' } }])
    })

    it('« Toujours pareil » : la bulle dit que la réponse deviendrait la règle', async () => {
      await opens(proposed({ proposed_choice: 'deduct', proposed_always: true }))
      expect(bubbleText()).toBe('Léa propose : déduire les 60 € de novembre, et toujours pareil. Toi 39 €, Léa 21 €. D’accord ?')
    })

    it('« Non » rend la question aux deux', async () => {
      const { user } = await opens(proposed())
      await user.click(screen.getByRole('button', { name: 'Non' }))
      await waitFor(() => expect(choices()).toBeTruthy())
      expect(bubbleText()).toBe('Novembre est bouclé ! 60 € n’ont pas été dépensés.')
      expect(document.activeElement).toBe(bubbleRegion())
      expect(plain(bottom().textContent)).toBe('Choisis pour les 60 €')
    })

    it('le virement concerné est déjà annoncé : il ne peut plus accepter, « Pas noté. », et l’écran relu le montre', async () => {
      const { api, user } = await opens(proposed())
      api.onAnswer = () => {
        api.leftover = currentLeftover({ leftover: question({ version: 3 }) })
        return problem(409, 'proposition_close')
      }
      await user.dblClick(screen.getByRole('button', { name: 'D’accord' }))
      await waitFor(() => expect(writeLine()).toBe('Pas noté.'))
      await waitFor(() => expect(choices()).toBeTruthy())
      expect(api.sent).toHaveLength(1)
    })

    it('Sam lit le refus de Léa, et la question revient', async () => {
      await opens(leftoverToDecide({ last_refusal: { id: PROPOSAL_ID, choice: 'take', by: LEA_PERSON } }))
      expect(bubbleText()).toBe('Léa a dit non pour les 60 € de novembre.')
      expect(choices()).toBeTruthy()
    })
  })

  it('des opérations restent à ranger : le point y renvoie d’abord', async () => {
    await opens({ point: review({ to_sort_count: 2 }) })
    expect(textOf('2 opérations à ranger d’abord. Voir')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Voir' }).getAttribute('href')).toBe('/budget/operations')
    expect(screen.queryByRole('button', { name: /Proposer|Choisis|C’est noté/ })).toBeNull()
  })

  it('une rentrée nette rangée « Autre » a sa ligne sous les charges fixes : le reste dit d’où il vient', async () => {
    await opens({ point: review({ other: euros(-6_922) }) })
    expect(within(postsList()).getAllByRole('listitem').map((item) => plain(item.textContent)).at(-1)).toBe('Autres rentrées +69,22 €')
  })

  it('« Autre » en dépenses nettes : sa ligne dit le montant dépensé', async () => {
    await opens({ point: review({ other: euros(4_510) }) })
    expect(within(postsList()).getAllByRole('listitem').map((item) => plain(item.textContent)).at(-1)).toBe('Autres dépenses 45,10 €')
  })

  it('le compte lu pour la dernière fois un mois plus tôt : « Chiffres lus le 17 octobre à 11 h 41 »', async () => {
    await opens({ point: review({ figures_read_at: '2026-10-17T09:41:00Z', figures_outdated: true }) })
    expect(textOf('Chiffres lus le 17 octobre à 11 h 41 Actualiser')).toBeTruthy()
  })

  it('le compte n’a pas été lu depuis la fin du mois : « Chiffres lus le 30 à 21 h » et « Actualiser » relit la banque, puis le point', async () => {
    const JOINT = '00000000-0000-4000-8000-0000000000e9'
    const { api, user } = await opens({ point: review({ figures_read_at: '2026-11-30T20:00:00Z', figures_outdated: true }) })
    serveur.use(
      http.get(`${API}/budget/bank-connections`, () => HttpResponse.json({ items: [jointConnection({ id: JOINT })], next_cursor: null })),
      http.post(`${API}/budget/bank-readings`, async ({ request }) => {
        const { id } = (await request.json()) as { id: string }
        api.point = review({ version: 4, figures_read_at: '2026-12-01T09:00:00Z' })
        return HttpResponse.json(reading({ id, connection_id: JOINT, account_id: null, outcome: 'ok' }), { status: 201 })
      }),
    )
    expect(textOf('Chiffres lus le 30 à 21 h Actualiser')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Actualiser' }))
    await waitFor(() => expect(screen.queryByText(/Chiffres lus/)).toBeNull())
    expect(plain(screen.getByText('C’est relu.').textContent)).toBe('C’est relu.')
  })

  it('aucun point dû : retour à l’écran Budget', async () => {
    fakeApi({ point: null })
    const { routeur } = mount()
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/budget'), { timeout: 4000 })
  })
})
