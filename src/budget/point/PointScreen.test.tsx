import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Decision, MonthReview } from '../../api/ressources/budget-point'
import { creeRouteur } from '../../router'
import { verifieAxe } from '../../test/axe'
import { bubble, budgetState, euros } from '../../test/budget'
import { LEA_PERSON, leftover, PROPOSAL_ID, review, SAM_PERSON, shortfall } from '../../test/budget-point'
import { MotionProvider } from '../../ui/MotionProvider'

// L'écran « Le point du mois » sur le VRAI arbre de routes et le vrai client : seul le réseau est simulé, par une fausse API qui
// décide comme le ferait la vraie (B10) et note tout ce qu'on lui envoie.
const API = 'http://localhost:3000/api/v1'
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }

interface Sent {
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

const problem = (status: number, code: string) =>
  HttpResponse.json(
    { type: `https://notre-popote.fr/problemes/${code}`, title: 'x', status, code },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  )

function fakeApi(start: MonthReview | null = review()) {
  const api = {
    review: start,
    sent: [] as Sent[],
    budgetReads: 0,
    /** Ce que fait l'autre membre pendant que l'écran est ouvert. */
    onAnswer: null as null | ((answer: 'accept' | 'refuse') => Response | undefined),
  }
  const note = async (request: Request) => {
    const body: unknown = await request.clone().json()
    api.sent.push({
      path: new URL(request.url).pathname.replace('/api/v1', ''),
      ifMatch: request.headers.get('If-Match'),
      key: request.headers.get('Idempotency-Key'),
      body,
    })
    return body
  }
  serveur.use(
    http.get(`${API}/me/budget`, () => {
      api.budgetReads += 1
      return HttpResponse.json(budgetState({ today: '2026-12-01', month: '2026-12', bubble: bubble({ situation: 'month_review', month: '2026-11' }) }))
    }),
    http.get(`${API}/budget/reviews/current`, () => (api.review === null ? problem(404, 'aucun_point') : HttpResponse.json(api.review))),
    http.post(`${API}/budget/reviews/:month/decisions`, async ({ request }) => {
      const decision = (await note(request)) as Decision
      const current = api.review!
      if (request.headers.get('If-Match') !== `"v${current.version}"`) return problem(412, 'precondition_echouee')
      const next: MonthReview = { ...current, version: current.version + 1, state: 'done' }
      if (decision.leftover && current.leftover) {
        next.leftover = {
          ...current.leftover,
          state: 'proposed',
          refused_by: null,
          proposal: { id: PROPOSAL_ID, author: SAM_PERSON, choice: decision.leftover.choice, always: decision.leftover.always },
        }
      }
      if (decision.shortfall === 'cover_from_cushion' && current.shortfall) {
        next.shortfall = { ...current.shortfall, state: 'decided', choice: 'cover_from_cushion' }
      }
      if (decision.shortfall === 'pay_more' && current.shortfall) {
        next.shortfall = { ...current.shortfall, state: 'proposed', proposal: { id: PROPOSAL_ID, author: SAM_PERSON, choice: 'pay_more' } }
      }
      api.review = next
      return HttpResponse.json(next)
    }),
    http.post(`${API}/budget/proposals/:id/answers`, async ({ request }) => {
      const { answer } = (await note(request)) as { answer: 'accept' | 'refuse' }
      const other = api.onAnswer?.(answer)
      if (other) return other
      const current = api.review!
      api.review = {
        ...current,
        version: current.version + 1,
        leftover:
          answer === 'accept'
            ? { ...current.leftover!, state: 'decided', choice: current.leftover!.proposal!.choice, proposal: null }
            : { ...current.leftover!, state: 'to_decide', proposal: null, refused_by: SAM_PERSON },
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
  (text ?? '')
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
const bubbleRegion = () => {
  const region = screen.queryAllByRole('status').find((candidate) => candidate.classList.contains('bulle'))
  if (region === undefined) throw new Error('la bulle n’est pas encore là')
  return region
}
const bubbleText = () => plain(bubbleRegion().textContent)
const postsList = () => screen.getByRole('list', { name: 'Les postes de novembre' })
const question = () => screen.queryByRole('group', { name: /qui restent \?$|de plus\.$/ })
const answer = (name: string) => within(question()!).getByRole('button', { name })
const bottom = () => screen.getByRole('button', { name: /^(Choisis pour les .+|Proposer|C’est noté)$/ })
const choicePhrase = () => plain(document.querySelector('[data-choice-phrase]')?.textContent)
const writeLine = () => plain(document.querySelector('[data-write="point"]')?.textContent)
const textOf = (text: string) => screen.getByText((_, element) => element?.tagName === 'P' && plain(element.textContent) === text)

async function opens(start: MonthReview | null = review(), options: Parameters<typeof mount>[0] = {}) {
  const api = fakeApi(start)
  const rendu = mount(options)
  await waitFor(() => expect(bubbleText()).not.toBe('Je lis le point…'), { timeout: 4000 })
  return { api, ...rendu }
}

describe('le point du mois', () => {
  it('un reste : les postes et leurs écarts, les charges fixes, le coussin, et la question aux trois réponses (capture 41)', async () => {
    const { container } = await opens()
    expect(document.title).toBe('Le point · Popote')
    expect(screen.getByRole('heading', { name: 'Le point de novembre', level: 1 })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Retour au budget' }).getAttribute('href')).toBe('/budget')
    expect(bubbleText()).toBe('Novembre est bouclé ! 60 € n’ont pas été dépensés.')
    expect(
      within(postsList())
        .getAllByRole('listitem')
        .map((item) => plain(item.textContent)),
    ).toEqual([
      'Courses 470 / 500 € −30 30 € de moins',
      'Restaurants 224 / 200 € +24 dépassé de 24 €',
      'Sorties et culture 62 / 100 € −38 38 € de moins',
      'Fast-food à emporter 64 / 80 € −16 16 € de moins',
      'Charges fixes 182,40 € pile',
    ])
    expect(textOf('Dans le coussin : 0,60 €')).toBeTruthy()
    expect(within(question()!).getByRole('heading', { name: (name) => plain(name) === 'Les 60 € qui restent ?' })).toBeTruthy()
    expect(textOf('60 € à décider')).toBeTruthy()
    expect(within(question()!).getAllByRole('button').map((button) => button.textContent)).toEqual(['Le reprendre', 'Le garder en coussin', 'Le déduire'])
    expect((screen.getByRole('checkbox', { name: 'Toujours pareil' }) as HTMLInputElement).checked).toBe(false)
    expect(plain(bottom().textContent)).toBe('Choisis pour les 60 €')
    expect(bottom().getAttribute('aria-disabled')).toBe('true')
    // « Un projet » n'existe plus (la maquette v4 le montrait encore).
    expect(screen.queryByText(/projet/i)).toBeNull()
    expect(screen.queryByText(/Chiffres lus/)).toBeNull()
    await verifieAxe(container)
  })

  it('chaque réponse dit son effet, avec les parts que rend l’API, au centime, et le virement qu’elle vise (capture 42)', async () => {
    const shares = [
      { person: SAM_PERSON, amount: euros(3_950) },
      { person: LEA_PERSON, amount: euros(2_050) },
    ]
    const { user } = await opens(review({ leftover: leftover({ take: shares, deduct: shares }) }))
    await user.click(answer('Le reprendre'))
    expect(answer('Le reprendre').getAttribute('aria-pressed')).toBe('true')
    expect(choicePhrase()).toBe('Chacun reprend sa part. Sam : 39,50 €, Léa : 20,50 €. Vous faites le virement vers vos comptes perso : je ne vire jamais.')
    await user.click(answer('Le garder en coussin'))
    expect(answer('Le reprendre').getAttribute('aria-pressed')).toBe('false')
    expect(choicePhrase()).toBe('Un coussin. Ils restent sur le compte, pour un mois plus cher.')
    await user.click(answer('Le déduire'))
    // Décembre est préparé depuis le 29 novembre : la baisse va au premier virement pas encore préparé, celui que dit l'API.
    expect(choicePhrase()).toBe('Moins à verser. 39,50 € de moins pour toi, 20,50 € de moins pour Léa, en janvier.')
    expect(plain(bottom().textContent)).toBe('Proposer')
    expect(bottom().getAttribute('aria-disabled')).toBeNull()
  })

  it('« Proposer » : la réponse et la case partent avec la version et une clé, aucun virement ne change, le focus va à « C’est proposé à Léa. »', async () => {
    const { api, user } = await opens()
    await user.click(answer('Le reprendre'))
    await user.click(screen.getByRole('checkbox', { name: 'Toujours pareil' }))
    const budgetReads = api.budgetReads
    await user.click(bottom())
    await waitFor(() => expect(bubbleText()).toBe('C’est proposé à Léa.'))
    expect(document.activeElement).toBe(bubbleRegion())
    expect(api.sent).toEqual([
      {
        path: '/budget/reviews/2026-11/decisions',
        ifMatch: '"v3"',
        key: expect.stringMatching(/^"[^"]+"$/) as string,
        body: { leftover: { choice: 'take', always: true } },
      },
    ])
    // Sans l'accord de Léa, l'argent reste mis de côté ; les virements sont ceux que l'API relit, aucun n'est touché ici.
    await waitFor(() => expect(api.budgetReads).toBeGreaterThan(budgetReads))
    expect(textOf('60 € à décider')).toBeTruthy()
    expect(question()).toBeNull()
    expect(screen.queryByRole('button', { name: /Proposer|Choisis/ })).toBeNull()
  })

  it('deux touches sur « Proposer » ne proposent qu’une fois', async () => {
    const { api, user } = await opens()
    await user.click(answer('Le garder en coussin'))
    await user.dblClick(bottom())
    await waitFor(() => expect(bubbleText()).toBe('C’est proposé à Léa.'))
    expect(api.sent).toHaveLength(1)
  })

  it('refusée : « Pas noté. », et « Réessayer » rejoue le même envoi, avec sa clé', async () => {
    const { api, user } = await opens()
    serveur.use(
      http.post(
        `${API}/budget/reviews/:month/decisions`,
        ({ request }) => {
          api.sent.push({ path: 'refusé', ifMatch: null, key: request.headers.get('Idempotency-Key'), body: null })
          return problem(500, 'erreur_interne')
        },
        { once: true },
      ),
    )
    await user.click(answer('Le garder en coussin'))
    await user.click(bottom())
    await waitFor(() => expect(writeLine()).toBe('Pas noté. Réessayer'))
    expect(bubbleText()).toBe('Novembre est bouclé ! 60 € n’ont pas été dépensés.')
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(bubbleText()).toBe('C’est proposé à Léa.'))
    expect(api.sent).toHaveLength(2)
    expect(api.sent[1]!.key).toBe(api.sent[0]!.key)
  })

  it('le point a changé entre-temps (Léa a proposé) : rien n’est noté, l’écran relu montre sa proposition', async () => {
    const { api, user } = await opens()
    api.review = review({
      version: 4,
      state: 'done',
      leftover: leftover({ state: 'proposed', proposal: { id: PROPOSAL_ID, author: LEA_PERSON, choice: 'cushion', always: false } }),
    })
    await user.click(answer('Le reprendre'))
    await user.click(bottom())
    await waitFor(() => expect(bubbleText()).toBe('Léa propose : garder en coussin les 60 € de novembre. D’accord ?'))
    expect(writeLine()).toBe('Pas noté.')
    expect(api.sent).toHaveLength(1)
  })

  it('hors ligne : « En attente. », puis la proposition part seule, une fois, au retour du réseau', async () => {
    const { api, user } = await opens()
    await user.click(answer('Le déduire'))
    onlineManager.setOnline(false)
    await user.click(bottom())
    await waitFor(() => expect(writeLine()).toBe('En attente.'))
    expect(api.sent).toEqual([])
    onlineManager.setOnline(true)
    await waitFor(() => expect(bubbleText()).toBe('C’est proposé à Léa.'))
    expect(api.sent).toHaveLength(1)
  })

  it('un manque : « Verser plus » est une proposition, « Prendre sur le coussin » se valide seul', async () => {
    const { api, user } = await opens(review({ outcome: 'shortfall', amount: euros(4_800), leftover: null, shortfall: shortfall() }))
    expect(bubbleText()).toBe('Novembre a coûté 48 € de plus.')
    expect(within(question()!).getAllByRole('button').map((button) => button.textContent)).toEqual(['Verser plus', 'Prendre sur le coussin'])
    expect(plain(bottom().textContent)).toBe('Choisis pour les 48 €')
    expect(screen.queryByRole('checkbox')).toBeNull()
    await user.click(answer('Verser plus'))
    expect(choicePhrase()).toBe('Plus à verser. 32 € de plus pour toi, 17 € de plus pour Léa, en janvier.')
    expect(plain(bottom().textContent)).toBe('Proposer')
    await user.click(answer('Prendre sur le coussin'))
    expect(choicePhrase()).toBe('Sur le coussin. Aucun virement ne change.')
    expect(plain(bottom().textContent)).toBe('C’est noté')
    await user.click(bottom())
    await waitFor(() => expect(bubbleText()).toBe('Novembre est rangé ! Le virement de janvier sera prêt le 29.'))
    expect(api.sent.map((sent) => sent.body)).toEqual([{ shortfall: 'cover_from_cushion' }])
  })

  it('un manque que le coussin ne couvre pas : seul « Verser plus » est proposé', async () => {
    await opens(review({ outcome: 'shortfall', amount: euros(4_800), leftover: null, shortfall: shortfall({ cushion_covers: false }) }))
    expect(within(question()!).getAllByRole('button').map((button) => button.textContent)).toEqual(['Verser plus'])
  })

  it.each([
    ['normal', false, true],
    ['réduit', true, false],
  ])('pile (mouvement %s) : « C’est noté » range le mois, la fête suit le mouvement (capture 44)', async (_name, reduced, confetti) => {
    const { api, user } = await opens(review({ outcome: 'even', amount: euros(0), leftover: null }), { reduced })
    expect(bubbleText()).toBe('Novembre est bouclé ! Pile ce qui était prévu.')
    expect(question()).toBeNull()
    // Dans jsdom, le jet finit aussitôt parti (aucune animation ne dure) : on guette son passage.
    let flew = false
    const watch = new MutationObserver(() => (flew ||= document.querySelector('[data-confettis]') !== null))
    watch.observe(document.body, { childList: true, subtree: true })
    await user.click(bottom())
    await waitFor(() => expect(bubbleText()).toBe('Novembre est rangé ! Le virement de janvier sera prêt le 29.'))
    watch.disconnect()
    expect(document.activeElement).toBe(bubbleRegion())
    expect(api.sent.map((sent) => sent.body)).toEqual([{}])
    expect(flew).toBe(confetti)
    expect(screen.queryByRole('button', { name: 'C’est noté' })).toBeNull()
  })

  it('un reste que l’arrondi ne rend à personne : aucune question, « C’est noté »', async () => {
    await opens(review({ amount: euros(60), leftover: null }))
    expect(bubbleText()).toBe('Novembre est bouclé ! 0,60 € n’ont pas été dépensés.')
    expect(question()).toBeNull()
    expect(plain(bottom().textContent)).toBe('C’est noté')
  })

  it.each([
    ['cushion', 'Novembre : les 60 € vont au coussin, comme d’habitude.'],
    ['take', 'Novembre : chacun reprend sa part des 60 €, comme d’habitude.'],
    ['deduct', 'Novembre : les 60 € sont déduits de janvier, comme d’habitude.'],
  ] as const)('la règle « Toujours pareil » (%s) s’applique toute seule : elle le dit, sans question', async (choice, said) => {
    await opens(review({ leftover: leftover({ state: 'decided', by_rule: true, choice }) }))
    expect(bubbleText()).toBe(said)
    expect(question()).toBeNull()
    expect(plain(bottom().textContent)).toBe('C’est noté')
  })

  it('un nouveau point avant la réponse : les deux restes, ajoutés par l’API, dans la même question', async () => {
    await opens(review({ amount: euros(4_000), leftover: leftover({ amount: euros(10_000), months: ['2026-10', '2026-11'] }) }))
    expect(bubbleText()).toBe('Novembre est bouclé ! 40 € n’ont pas été dépensés.')
    expect(within(question()!).getByRole('heading', { name: (name) => plain(name) === 'Les 100 € qui restent ?' })).toBeTruthy()
    expect(textOf('100 € à décider')).toBeTruthy()
  })

  it('sans réponse, la somme reste mise de côté et la question reste là, sans autre relance', async () => {
    const { api } = await opens(review({ state: 'done', version: 5 }))
    expect(textOf('60 € à décider')).toBeTruthy()
    expect(question()).toBeTruthy()
    expect(api.sent).toEqual([])
  })

  describe('la proposition de Léa', () => {
    const proposed = () =>
      review({
        state: 'done',
        leftover: leftover({ state: 'proposed', proposal: { id: PROPOSAL_ID, author: LEA_PERSON, choice: 'take', always: false } }),
      })

    it('« D’accord » : la réponse part avec sa clé, le point relu est rangé, le focus va à la bulle', async () => {
      const { api, user, container } = await opens(proposed())
      expect(bubbleText()).toBe('Léa propose : reprendre les 60 € de novembre. Toi 39 €, Léa 21 €. D’accord ?')
      expect(question()).toBeNull()
      expect(textOf('60 € à décider')).toBeTruthy()
      await verifieAxe(container)
      await user.click(screen.getByRole('button', { name: 'D’accord' }))
      await waitFor(() => expect(bubbleText()).toBe('Novembre est rangé ! Le virement de janvier sera prêt le 29.'))
      expect(document.activeElement).toBe(bubbleRegion())
      expect(api.sent).toEqual([
        { path: `/budget/proposals/${PROPOSAL_ID}/answers`, ifMatch: null, key: expect.stringMatching(/^"[^"]+"$/) as string, body: { answer: 'accept' } },
      ])
    })

    it('« Non » rend la question aux deux', async () => {
      const { user } = await opens(proposed())
      await user.click(screen.getByRole('button', { name: 'Non' }))
      await waitFor(() => expect(question()).toBeTruthy())
      expect(bubbleText()).toBe('Novembre est bouclé ! 60 € n’ont pas été dépensés.')
      expect(document.activeElement).toBe(bubbleRegion())
      expect(plain(bottom().textContent)).toBe('Choisis pour les 60 €')
    })

    it('le virement concerné est déjà annoncé : il ne peut plus accepter, « Pas noté. », et l’écran relu le montre', async () => {
      const { api, user } = await opens(proposed())
      api.onAnswer = () => {
        api.review = { ...api.review!, version: 9, leftover: leftover({ state: 'to_decide' }) }
        return problem(409, 'proposition_close')
      }
      await user.dblClick(screen.getByRole('button', { name: 'D’accord' }))
      await waitFor(() => expect(writeLine()).toBe('Pas noté.'))
      await waitFor(() => expect(question()).toBeTruthy())
      expect(api.sent).toHaveLength(1)
    })

    it('Sam lit le refus de Léa, et la question revient', async () => {
      await opens(review({ state: 'done', leftover: leftover({ refused_by: LEA_PERSON }) }))
      expect(bubbleText()).toBe('Léa a dit non pour les 60 € de novembre.')
      expect(question()).toBeTruthy()
    })
  })

  it('des opérations restent à ranger : le point y renvoie d’abord', async () => {
    await opens(review({ to_sort: 2 }))
    expect(textOf('2 opérations à ranger d’abord. Voir')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Voir' }).getAttribute('href')).toBe('/budget/operations')
    expect(question()).toBeNull()
    expect(screen.queryByRole('button', { name: /Proposer|Choisis|C’est noté/ })).toBeNull()
  })

  it('une lecture du compte plus ancienne que le point : « Chiffres lus le 30 à 21 h »', async () => {
    await opens(review({ figures_read_at: '2026-11-30T20:00:00Z' }))
    expect(textOf('Chiffres lus le 30 à 21 h')).toBeTruthy()
  })

  it('aucun point dû : retour à l’écran Budget', async () => {
    fakeApi(null)
    const { routeur } = mount()
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/budget'), { timeout: 4000 })
  })
})
