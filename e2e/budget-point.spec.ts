import AxeBuilder from '@axe-core/playwright'
import { readFileSync } from 'node:fs'
import type { BrowserContext, Page } from '@playwright/test'
import type { components } from '../src/api/schema.d.ts'
import { QUIET_POPOTE } from './aides/popote.ts'
import { test, expect } from './garde.ts'

// « Le point du mois » (spec du monde Budget, § 10) dans un vrai navigateur, derrière la CSP du relais. La fausse API ne sert que
// les routes du contrat épinglé (`contrat/openapi.json`), avec des réponses typées par lui, et décide comme la vraie : valider ouvre
// la question du reste, y répondre est une proposition à Léa. Une adresse hors du contrat est notée et refusée.

type Schemas = components['schemas']

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const MOI: Schemas['Moi'] = {
  id: 'p1',
  email: 'sam@exemple.fr',
  display_name: 'Sam',
  household: { id: 'f1', name: 'Foyer de Sam et Léa' },
  role: 'owner',
  other_member_first_name: 'Léa',
  left_household_at: null,
  left_reason: null,
  scheduled_deletion_at: null,
}
const SAM_PLACE = '00000000-0000-4000-8000-0000000000b1'
const LEA_PLACE = '00000000-0000-4000-8000-0000000000b2'
const RESTE = '00000000-0000-4000-8000-0000000000d1'
const PROPOSITION = '00000000-0000-4000-8000-0000000000e1'
const SAM = { first_name: 'Sam', is_me: true }
const LEA = { first_name: 'Léa', is_me: false }
const euros = (cents: number): Schemas['Montant'] => ({ amount_cents: cents, currency: 'EUR' })
const poste = (id: string, label: string, spent: number, planned: number) => ({ charge_id: id, label, spent: euros(spent), planned: euros(planned), gap: euros(spent - planned), due_month: null })

/** Le point de novembre, fait le 1er décembre : 60 € de reste, ou 48 € de manque que le coussin couvre. */
const novembre = (issue: 'reste' | 'manque'): Schemas['PointDuMois'] => ({
  month: '2026-11',
  version: 3,
  state: 'due',
  missing_transfers: [],
  posts: [
    poste('00000000-0000-4000-8000-0000000000c1', 'Courses', 47_000, 50_000),
    poste('00000000-0000-4000-8000-0000000000c2', 'Restaurants', 22_400, 20_000),
    poste('00000000-0000-4000-8000-0000000000c3', 'Sorties et culture', issue === 'reste' ? 6_200 : 16_400, 10_000),
    poste('00000000-0000-4000-8000-0000000000c4', 'Fast-food à emporter', 6_400, 8_000),
  ],
  fixed: { planned: euros(18_240), counted: euros(18_240) },
  other: euros(0),
  planned: euros(96_240),
  spent: euros(issue === 'reste' ? 90_240 : 101_040),
  cushion: euros(9_000),
  untaken_to_cushion: euros(0),
  leftover: euros(issue === 'reste' ? 6_000 : 0),
  shortfall: euros(issue === 'reste' ? 0 : 4_800),
  set_aside: euros(0),
  to_sort_count: 0,
  figures_read_at: '2026-12-01T05:00:00Z',
  figures_outdated: false,
  choices:
    issue === 'reste'
      ? { cover_from_cushion: false, pay_more: null }
      : {
          cover_from_cushion: true,
          pay_more: {
            shares: [
              { person: SAM, seat_id: SAM_PLACE, slot: 1, amount: euros(3_200) },
              { person: LEA, seat_id: LEA_PLACE, slot: 2, amount: euros(1_700) },
            ],
            target_month: '2027-01',
          },
        },
  decision: null,
  validated_at: null,
  validated_by: null,
})

/** La question que la validation d'un reste ouvre : une part par place, à l'euro inférieur. */
const QUESTION: Schemas['QuestionDuReste'] = {
  id: RESTE,
  version: 1,
  state: 'to_decide',
  amount: euros(6_000),
  months: ['2026-11'],
  shares: [
    { person: SAM, seat_id: SAM_PLACE, slot: 1, amount: euros(3_900), taken: euros(0) },
    { person: LEA, seat_id: LEA_PLACE, slot: 2, amount: euros(2_100), taken: euros(0) },
  ],
  to_cushion: euros(0),
  deduct_month: '2027-01',
  effective_month: null,
  choice: null,
  proposed_choice: null,
  proposed_always: null,
  by_rule: false,
  proposal_id: null,
  proposer: null,
  last_refusal: null,
}

/** L'état du budget le 1er décembre ; seul `review` suit le point. */
const budget = (review: Schemas['EtatDuBudget']['review']): Schemas['EtatDuBudget'] => ({
  today: '2026-12-01',
  month: '2026-12',
  days_left: 31,
  currency: 'EUR',
  setup: { state: 'posed', started: true, step: null, theme: null, tracking_from: '2026-10-01', transfers_from: '2026-11-01' },
  partner: { joined: true, first_name: 'Léa' },
  my_share: { state: 'accepted', amount: euros(69_100) },
  pending_for_me: { proposal: null, advances_to_confirm: [] },
  bubble: { situation: 'month_review', amount: null, count: null, days: null, other_already_paid: false, months: null, month: '2026-11', late: false, since: null, proposal_id: null },
  to_finish: null,
  transfers: [],
  late_transfers: [],
  next_transfers: [],
  transfers_focus: 'current',
  calendar: { state: 'open', prepared_on: '2026-11-29', next_prepare_on: '2026-12-29' },
  month_paid: false,
  advances: [],
  double_payments: [],
  posts: [],
  fixed: { passed: 0, total: 0, items: [] },
  to_sort: { count: 0, pending_at_bank: 0, household: 0, personal_mine: 0 },
  set_aside: { total: euros(0), leftover_to_decide: euros(0), to_take: euros(0), to_deduct: euros(0), prepaid_transfers: euros(0) },
  leftover: { state: 'none', months: [], amount: null, shares: [], choice: null, proposed_choice: null, proposed_always: null, proposer: null, effective_month: null, rule: 'ask' },
  personal: { any_connected: false, mine: { connected: false, to_sort: 0, read_state: 'none' }, partner: { connected: false } },
  review,
  bank: { state: 'none', bank_name: null, granted_by: null, valid_until: null, access_days_left: null, can_take_over: false, unreachable_since: null, consents: [] },
  tile: { state: 'remaining', remaining_cents: 0, month: '2026-12' },
})

// Les routes du contrat, en expressions : `{month}` devient un segment quelconque.
const CONTRAT = JSON.parse(readFileSync(new URL('../contrat/openapi.json', import.meta.url), 'utf8')) as { paths: Record<string, Record<string, unknown>> }
const ROUTES = Object.entries(CONTRAT.paths).flatMap(([path, methods]) =>
  Object.keys(methods).map((method) => ({ method: method.toUpperCase(), pattern: new RegExp(`^${path.replace(/\{[^}]+\}/g, '[^/]+')}$`) })),
)
const auContrat = (method: string, path: string) => ROUTES.some((route) => route.method === method && route.pattern.test(path))

interface Envoi {
  method: string
  path: string
  ifMatch: string | null
  body: unknown
}

async function simuleLApi(context: BrowserContext, issue: 'reste' | 'manque') {
  const api = { point: novembre(issue), reste: { leftover: null, rule: 'ask', rule_proposal: null, untaken_to_cushion: null } as Schemas['ResteCourant'], envois: [] as Envoi[], horsContrat: [] as string[] }
  const revue = (): Schemas['EtatDuBudget']['review'] => {
    const base = { month: '2026-11', defaulted: false, figures_read_at: null }
    if (api.point.state === 'due') return { ...base, state: 'due', reason: 'review' }
    return api.reste.leftover?.state === 'to_decide' ? { ...base, state: 'due', reason: 'leftover' } : { ...base, state: 'done', reason: 'review' }
  }
  await context.route('**/api/**', async (route) => {
    const request = route.request()
    const method = request.method()
    const path = new URL(request.url()).pathname
    if (!auContrat(method, path)) {
      api.horsContrat.push(`${method} ${path}`)
      return route.abort()
    }
    if (method === 'GET') {
      const lectures: Record<string, unknown> = {
        ...QUIET_POPOTE,
        '/api/v1/me': MOI,
        '/api/v1/me/budget': budget(revue()),
        '/api/v1/budget/reviews/2026-11': api.point,
        '/api/v1/budget/leftovers/current': api.reste,
        '/api/v1/budget/proposals/current': { proposal: null, last_answered: null },
      }
      const lecture = lectures[path]
      return lecture === undefined ? route.abort() : route.fulfill({ json: lecture })
    }
    api.envois.push({ method, path: path.replace('/api/v1', ''), ifMatch: request.headers()['if-match'] ?? null, body: request.postDataJSON() as unknown })
    if (method === 'PUT' && path === '/api/v1/budget/reviews/2026-11/decision') {
      const { choice } = request.postDataJSON() as Schemas['DecisionDemandee']
      api.point = {
        ...api.point,
        version: api.point.version + 1,
        decision: { amount: api.point.shortfall, choice, decided_by: SAM, effective_month: null, proposal_id: choice === 'pay_more' ? PROPOSITION : null, proposal_state: choice === 'pay_more' ? 'open' : null },
      }
      return route.fulfill({ json: api.point })
    }
    if (method === 'POST' && path === '/api/v1/budget/reviews/2026-11/validations') {
      api.point = { ...api.point, version: api.point.version + 1, state: 'done', validated_at: '2026-12-01T08:00:00Z', validated_by: SAM }
      if (api.point.leftover.amount_cents > 0) api.reste = { ...api.reste, leftover: QUESTION }
      return route.fulfill({ status: 201, json: api.point })
    }
    if (method === 'POST' && path === `/api/v1/budget/leftovers/${RESTE}/proposals`) {
      const { choice, always } = request.postDataJSON() as Schemas['ReponseProposee']
      api.reste = {
        ...api.reste,
        leftover: { ...QUESTION, version: 2, state: 'proposed', proposer: SAM, proposal_id: PROPOSITION, proposed_choice: choice, proposed_always: always },
      }
      return route.fulfill({ status: 201, json: api.reste })
    }
    return route.abort()
  })
  return api
}

const bulle = (page: Page) => page.locator('.bulle[role="status"]')
const enRepos = (page: Page) => expect(page.locator('[data-entree="en-cours"]')).toHaveCount(0)
const sansViolation = async (page: Page) => expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])

test.use({ serviceWorkers: 'block' })

test('un reste : « C’est noté » valide le point, puis la réponse au reste est proposée à Léa ; aucune violation axe', async ({ page, context }) => {
  const api = await simuleLApi(context, 'reste')
  await page.goto('/budget/point')
  await expect(page.getByRole('heading', { name: 'Le point de novembre', level: 1 })).toBeVisible()
  await expect(bulle(page)).toContainText('60 € n’ont pas été dépensés.')
  await enRepos(page)
  await sansViolation(page)

  await page.getByRole('button', { name: 'C’est noté' }).click()
  const question = page.getByRole('group', { name: /Les 60 € qui restent \?/ })
  await expect(question.getByRole('button')).toHaveText(['Le reprendre', 'Le garder en coussin', 'Le déduire'])
  await question.getByRole('button', { name: 'Le garder en coussin' }).click()
  await enRepos(page)
  await sansViolation(page)
  await page.getByRole('button', { name: 'Proposer' }).click()
  await expect(bulle(page)).toHaveText('C’est proposé à Léa.')

  expect(api.envois).toEqual([
    { method: 'POST', path: '/budget/reviews/2026-11/validations', ifMatch: '"v3"', body: null },
    { method: 'POST', path: `/budget/leftovers/${RESTE}/proposals`, ifMatch: '"v1"', body: { choice: 'cushion', always: false } },
  ])
  expect(api.horsContrat, 'adresses absentes du contrat').toEqual([])
})

test('un manque : « Prendre sur le coussin » se décide, puis le point se valide sur la version rendue ; le mois est rangé', async ({ page, context }) => {
  const api = await simuleLApi(context, 'manque')
  await page.goto('/budget/point')
  await expect(bulle(page)).toContainText('Novembre a coûté 48 € de plus.')
  await page.getByRole('button', { name: 'Prendre sur le coussin' }).click()
  await page.getByRole('button', { name: 'C’est noté' }).click()
  await expect(bulle(page)).toHaveText('Novembre est rangé ! Les 48 € ont été pris sur le coussin.')
  await enRepos(page)
  await sansViolation(page)

  expect(api.envois).toEqual([
    { method: 'PUT', path: '/budget/reviews/2026-11/decision', ifMatch: '"v3"', body: { choice: 'cover_from_cushion' } },
    { method: 'POST', path: '/budget/reviews/2026-11/validations', ifMatch: '"v4"', body: null },
  ])
  expect(api.horsContrat, 'adresses absentes du contrat').toEqual([])
})
