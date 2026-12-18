import { http, HttpResponse } from 'msw'
import type { SetupServer } from 'msw/node'
import type { BudgetState } from '../api/ressources/budget'
import type { AdvanceEntry } from '../api/ressources/budget-advances'
import type { BankConnection } from '../api/ressources/budget-bank'
import type { CurrentLeftover } from '../api/ressources/budget-leftover'
import type { LabelRule } from '../api/ressources/budget-label-rules'
import type { BudgetSettings } from '../api/ressources/budget-settings'
import type { CurrentProposal, Proposal } from '../api/ressources/budget-proposals'
import type { Charge, ChargeChange, ChargeSaid, Setup, ShareRule } from '../api/ressources/budget-setup'
import { budgetState, catalog, charge, euros, LEA_SEAT, partnerSeat, SAM_SEAT, seat, withMonthly } from './budget'
import { connection } from './budget-bank'
import { API, problem, shareOptions, totals, type Sent } from './budget-setup'

// Le foyer de Sam (2 600 €) et Léa (1 400 €), en décembre, budget posé à la version 7 : trois charges à deux, 1 070 € par mois, et une à Sam.
export function posedSetup(overrides: Partial<Setup> = {}): Setup {
  const accepted = { income_confirmed: true, share_accepted: true }
  return {
    state: 'posed',
    plan_version: 7,
    step: null,
    theme: null,
    share_rule: 'income',
    month: '2026-12',
    places: [seat({ income: euros(260_000), ...accepted }), partnerSeat({ income: euros(140_000), linked: true, ...accepted })],
    charges: [
      charge({ label: 'Loyer', code: 'rent', amount: euros(95_000) }),
      charge({ id: '00000000-0000-4000-8000-0000000000e2', label: 'Électricité', code: 'electricity', amount: euros(6_000) }),
      charge({ id: '00000000-0000-4000-8000-0000000000e3', label: 'Copropriété', code: 'condo', amount: euros(18_000), period: 'quarter', due_month: 1 }),
      charge({ id: '00000000-0000-4000-8000-0000000000e4', label: 'Forfait mobile', code: 'mobile_plan', theme: 5, scope: 'seat', owner_seat_id: SAM_SEAT, amount: euros(2_000) }),
    ],
    forgotten: [],
    totals: { shared: euros(107_000), seats: [{ seat_id: SAM_SEAT, own: euros(2_000) }, { seat_id: LEA_SEAT, own: euros(0) }] },
    ...overrides,
  }
}

export const PROPOSAL = '00000000-0000-4000-8000-0000000000d1'
export const RULE_PROPOSAL = '00000000-0000-4000-8000-0000000000d2'

/** Le reste du mois sans question ouverte, avec la règle « on demande » et aucun changement de règle en attente. */
export function currentLeftover(overrides: Partial<CurrentLeftover> = {}): CurrentLeftover {
  return { leftover: null, rule: 'ask', rule_proposal: null, rule_refusal: null, untaken_to_cushion: null, ...overrides }
}

/** Les 60 € de novembre, dont Sam a proposé que faire : la réponse de Léa attend. */
export function leftoverQuestion(overrides: Partial<NonNullable<CurrentLeftover['leftover']>> = {}): NonNullable<CurrentLeftover['leftover']> {
  return {
    id: '00000000-0000-4000-8000-0000000000e1',
    version: 2,
    state: 'proposed',
    months: ['2026-11'],
    amount: euros(6_000),
    shares: [],
    to_cushion: euros(0),
    deduct_month: '2027-01',
    proposer: { first_name: 'Sam', is_me: true },
    proposal_id: '00000000-0000-4000-8000-0000000000d3',
    choice: null,
    proposed_choice: 'cushion',
    proposed_always: false,
    by_rule: false,
    effective_month: null,
    last_refusal: null,
    ...overrides,
  }
}

type Plan = Pick<Setup, 'places' | 'share_rule' | 'charges'>

// Les virements que rend l'API selon les revenus, à l'euro supérieur : 696 € et 375 € aujourd'hui ; 714 € et 357 € si Sam gagne 2 800 €.
const transfers = (sam: number, lea: number) => [
  { seat_id: SAM_SEAT, amount: euros(sam) },
  { seat_id: LEA_SEAT, amount: euros(lea) },
]

/** Une charge telle que l'API la met dans un changement proposé (`private.budget_charge_en_json`) : ses montants en centimes. */
export const chargeJson = ({ amount, monthly, ...rest }: Charge) => ({ ...rest, amount_cents: amount.amount_cents, monthly_cents: monthly.amount_cents })

export function proposal(overrides: Partial<Proposal> = {}): Proposal {
  return {
    id: PROPOSAL,
    kind: 'plan',
    state: 'open',
    author_seat_id: SAM_SEAT,
    author_name: 'Sam',
    i_am_author: true,
    changes: [{ type: 'income', seat_id: SAM_SEAT, before_cents: 260_000, after_cents: 280_000 }],
    created_at: '2026-11-13T09:00:00Z',
    answered_at: null,
    answer_seen_at: null,
    effective_month: '2026-12-01',
    current_transfers: transfers(69_600, 37_500),
    new_transfers: transfers(71_400, 35_700),
    new_shortfalls: [],
    ...overrides,
  }
}

export function labelRule(overrides: Partial<LabelRule> = {}): LabelRule {
  return {
    id: '00000000-0000-4000-8000-0000000000f1',
    pattern: 'edf',
    scope: 'household',
    target: { kind: 'fixed', charge_id: '00000000-0000-4000-8000-0000000000e2', charge_label: 'Électricité', seat_id: null, seat_name: null },
    source: 'correction',
    created_at: '2026-11-10T09:00:00Z',
    created_by: { first_name: 'Sam', is_me: true },
    example_label: null,
    ...overrides,
  }
}

/**
 * Les réglages d'un budget posé, côté API : le plan garde ce qu'on lui écrit et tient sa version (`If-Match`, `409 plan_perime`) ;
 * un revenu, une règle de partage ou une charge à deux changés s'appliquent au plan et ouvrent une proposition pour l'autre si elle
 * a déjà dit « D'accord » (sinon, accord d'office), une seule à la fois (`409 proposition_en_cours`) ; la retirer rend le dernier
 * budget accepté. Une charge à soi change seule, sans proposition ; chaque charge tient sa version (`If-Match`, `412`). `effectiveMonth` : le
 * premier virement pas encore préparé, que l'API choisit. `labelRules` : ce que le classement a retenu, la plus récente d'abord.
 * `bank` : la banque du foyer et l'état du budget (`fakeBank`). `leftover` : le reste du mois ; changer sa règle est une proposition à
 * l'autre, qui attend tant qu'une autre sur le reste ou sur sa règle attend (`409 proposition_en_cours`) ; la même, rejouée, rend `200`.
 */
/** La dernière avance d'une série répétée (`GET /budget/advances?recurring=true`) : l'électricité, que Sam avance chaque mois. */
export function recurringAdvance(overrides: Partial<AdvanceEntry> = {}): AdvanceEntry {
  return {
    id: '00000000-0000-4000-8000-0000000000a5',
    version: 3,
    kind: 'advance',
    label: 'Électricité',
    amount: euros(6_000),
    payer: { first_name: 'Sam', is_me: true },
    incurred_on: '2026-11-05',
    state: 'confirmed',
    can_cancel: false,
    recurring: true,
    ...overrides,
  }
}

/**
 * Le résumé des réglages que rend `GET /budget/settings`, tiré du plan : par place, les charges à deux qu'elle paie chaque mois par
 * une avance répétée, une par avance de `recurringAdvances` dont elle est le payeur (aucune par défaut). Sous « Autre », la part de
 * chacune vient de `customBps`, celle de la première place ; sous les autres règles, le faux ne la calcule pas.
 */
export function budgetSettings(setup: Setup, recurringAdvances: readonly AdvanceEntry[] = [], customBps: number | null = null): BudgetSettings {
  const firstSlot = Math.min(...setup.places.map((place) => place.slot))
  const counted = (charges: Charge[]) => ({ count: charges.length, monthly: euros(charges.reduce((sum, item) => sum + item.monthly.amount_cents, 0)) })
  return {
    bank: null,
    changes_from: '2026-12-01',
    leftover_rule: 'ask',
    memory: 'one_year',
    personal_accounts: [],
    plan: { state: setup.state, version: setup.plan_version },
    remembered_rules: 0,
    seats: setup.places.map((place) => ({
      seat_id: place.id,
      slot: place.slot,
      person: place.linked ? { first_name: place.display_name, is_me: place.is_me } : null,
      income: place.income,
      income_editable: place.is_me,
      personal_charges: counted(setup.charges.filter((item) => item.scope === 'seat' && item.owner_seat_id === place.id)),
      recurring_advance_charges: recurringAdvances.filter((advance) => advance.payer.is_me === place.is_me).length,
      share_bps: setup.share_rule === 'custom' && customBps !== null ? (place.slot === firstSlot ? customBps : 10_000 - customBps) : null,
    })),
    share_rule: setup.share_rule,
    shared_charges: counted(setup.charges.filter((item) => item.scope === 'shared')),
  }
}

export function fakeSettings(
  serveur: SetupServer,
  {
    setup = posedSetup(),
    current = { proposal: null, last_answered: null } as CurrentProposal,
    effectiveMonth = '2026-12-01',
    labelRules = [] as LabelRule[],
    bank = {} as Parameters<typeof fakeBank>[1],
    leftover = currentLeftover(),
    recurringAdvances = [] as AdvanceEntry[],
    customBps = null as number | null,
  } = {},
) {
  const api = {
    setup: structuredClone(setup),
    current: structuredClone(current),
    labelRules: structuredClone(labelRules),
    leftover: structuredClone(leftover),
    recurringAdvances: structuredClone(recurringAdvances),
    customBps,
    sent: [] as Sent[],
  }
  // Le dernier budget accepté par les deux : le plan, sans ce que change la proposition ouverte (un revenu ou la règle).
  const changes = current.proposal?.changes ?? []
  const ruleChange = changes.find((change) => change.type === 'share_rule')
  let accepted: Plan = {
    places: setup.places.map((place) => {
      const change = changes.find((other) => other.type === 'income' && other.seat_id === place.id)
      return typeof change?.before_cents === 'number' ? { ...place, income: euros(change.before_cents) } : place
    }),
    share_rule: ruleChange ? (ruleChange.before?.rule as ShareRule) : setup.share_rule,
    charges: setup.charges,
  }
  const replan = (plan: Plan) => {
    api.setup = { ...api.setup, ...plan, plan_version: api.setup.plan_version + 1 }
    api.setup.totals = totals(api.setup)
  }
  // Un changement du plan, à la version suivante : une proposition si l'autre a déjà dit « D'accord », sinon le budget accepté.
  const propose = (changed: Plan, change: Proposal['changes'][number], customBps: number | null) => {
    const before = api.setup
    replan(changed)
    const asked = api.setup.places.some((place) => !place.is_me && place.linked && place.share_accepted)
    if (!asked) {
      accepted = changed
      return false
    }
    const partsOf = (plan: Setup, bps: number | null) =>
      shareOptions(plan, bps).rules.find((option) => option.rule === plan.share_rule)?.parts.map((part) => ({ seat_id: part.seat_id, amount: part.share })) ?? []
    const proposed = proposal({ changes: [change], effective_month: effectiveMonth, current_transfers: partsOf(before, null), new_transfers: partsOf(api.setup, customBps) })
    api.current = { proposal: proposed, last_answered: api.current.last_answered }
    return true
  }
  const note = async (request: Request) => {
    const text = await request.clone().text()
    api.sent.push({
      method: request.method,
      path: new URL(request.url).pathname.replace('/api/v1', ''),
      ifMatch: request.headers.get('If-Match'),
      key: request.headers.get('Idempotency-Key'),
      body: text === '' ? null : JSON.parse(text),
    })
  }
  // Une charge à deux passe par une proposition, une seule à la fois ; une charge à soi s'écrit dans le plan et dans le budget accepté.
  // Rend ce que l'API répond d'une charge écrite (l'issue, la proposition), ou son refus.
  const writeCharge = (shared: boolean, edit: (charges: Charge[]) => Charge[], change: Proposal['changes'][number]) => {
    if (shared && api.current.proposal) return { refused: problem(409, 'proposition_en_cours') }
    const plan = { places: api.setup.places, share_rule: api.setup.share_rule, charges: edit(api.setup.charges) }
    if (shared) {
      const asked = propose(plan, change, null)
      return { outcome: { outcome: 'created', auto_accepted: !asked, proposal_id: asked ? PROPOSAL : null } }
    }
    accepted = { ...accepted, charges: edit(accepted.charges) }
    replan(plan)
    return { outcome: { outcome: 'created', auto_accepted: false, proposal_id: null } }
  }
  serveur.use(
    http.get(`${API}/budget/setup`, () => HttpResponse.json(api.setup)),
    http.get(`${API}/budget/catalog`, () => HttpResponse.json(catalog())),
    http.get(`${API}/budget/proposals/current`, () => HttpResponse.json(api.current)),
    http.put(`${API}/budget/seats/:seatId/income`, async ({ request, params }) => {
      await note(request)
      if (request.headers.get('If-Match') !== `"v${api.setup.plan_version}"`) return problem(409, 'plan_perime', { draft: api.setup })
      if (api.current.proposal) return problem(409, 'proposition_en_cours')
      const { amount } = (await request.json()) as { amount: { amount_cents: number } }
      const before = api.setup.places.find((place) => place.id === params.seatId)?.income?.amount_cents ?? 0
      const places = api.setup.places.map((place) => (place.id === params.seatId ? { ...place, income: euros(amount.amount_cents) } : place))
      const change = { type: 'income' as const, seat_id: String(params.seatId), before_cents: before, after_cents: amount.amount_cents }
      const asked = propose({ places, share_rule: api.setup.share_rule, charges: api.setup.charges }, change, null)
      return HttpResponse.json({ seat_id: params.seatId, income: euros(amount.amount_cents), plan_version: api.setup.plan_version, proposal_id: asked ? PROPOSAL : null, auto_accepted: !asked })
    }),
    http.get(`${API}/budget/share-options`, ({ request }) => {
      const custom = new URL(request.url).searchParams.get('custom_bps')
      return HttpResponse.json(shareOptions(api.setup, custom === null ? null : Number(custom)))
    }),
    http.put(`${API}/budget/share`, async ({ request }) => {
      await note(request)
      if (request.headers.get('If-Match') !== `"v${api.setup.plan_version}"`) return problem(409, 'plan_perime', { draft: api.setup })
      if (api.current.proposal) return problem(409, 'proposition_en_cours')
      const { rule, custom_bps = null } = (await request.json()) as { rule: ShareRule; custom_bps?: number }
      const change = { type: 'share_rule' as const, before: { rule: api.setup.share_rule, custom_bps: api.customBps }, after: { rule, custom_bps } }
      const asked = propose({ places: api.setup.places, share_rule: rule, charges: api.setup.charges }, change, custom_bps)
      api.customBps = custom_bps
      return HttpResponse.json({ share_rule: rule, plan_version: api.setup.plan_version, proposal_id: asked ? PROPOSAL : null, auto_accepted: !asked })
    }),
    http.post(`${API}/budget/charges`, async ({ request }) => {
      await note(request)
      const said = (await request.json()) as ChargeSaid
      const charge = withMonthly({ owner_seat_id: null, code: null, due_month: null, ...said, version: 1 })
      const { refused, outcome } = writeCharge(said.scope === 'shared', (charges) => [...charges, charge], { type: 'charge_added', charge_id: charge.id, charge: chargeJson(charge) })
      return refused ?? HttpResponse.json({ ...charge, ...outcome }, { status: 201 })
    }),
    http.patch(`${API}/budget/charges/:id`, async ({ request, params }) => {
      await note(request)
      const current = api.setup.charges.find((charge) => charge.id === params.id)
      if (!current) return problem(404, 'charge_introuvable')
      if (request.headers.get('If-Match') !== `"v${current.version}"`) return problem(412, 'charge_perimee', { current })
      const change = (await request.json()) as ChargeChange
      const changed = withMonthly({ ...current, ...Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined)), version: current.version + 1 })
      const replace = (charges: Charge[]) => charges.map((charge) => (charge.id === changed.id ? changed : charge))
      const { refused, outcome } = writeCharge(current.scope === 'shared', replace, { type: 'charge_changed', charge_id: current.id, before: chargeJson(current), after: chargeJson(changed) })
      return refused ?? HttpResponse.json({ ...changed, ...outcome })
    }),
    http.delete(`${API}/budget/charges/:id`, async ({ request, params }) => {
      await note(request)
      const current = api.setup.charges.find((charge) => charge.id === params.id)
      if (!current) return problem(404, 'charge_introuvable')
      if (request.headers.get('If-Match') !== `"v${current.version}"`) return problem(412, 'charge_perimee', { current })
      const remove = (charges: Charge[]) => charges.filter((charge) => charge.id !== current.id)
      const { refused } = writeCharge(current.scope === 'shared', remove, { type: 'charge_removed', charge_id: current.id, charge: chargeJson(current) })
      return refused ?? new HttpResponse(null, { status: 204 })
    }),
    // Comme l'API : la neuve posée et l'ancienne retirée d'un bloc ; un refus de l'une ou de l'autre ne change rien. La proposition
    // rendue est celle de la pose, sinon celle du retrait.
    http.post(`${API}/budget/charges/:id/moves`, async ({ request, params }) => {
      await note(request)
      const current = api.setup.charges.find((charge) => charge.id === params.id)
      if (!current) return problem(404, 'charge_introuvable')
      if (request.headers.get('If-Match') !== `"v${current.version}"`) return problem(412, 'charge_perimee', { current })
      const said = (await request.json()) as ChargeSaid
      const charge = withMonthly({ owner_seat_id: null, code: null, due_month: null, ...said, version: 1 })
      const before = { setup: api.setup, current: api.current, accepted }
      const posed = writeCharge(said.scope === 'shared', (charges) => [...charges, charge], { type: 'charge_added', charge_id: charge.id, charge: chargeJson(charge) })
      const removed = posed.refused
        ? posed
        : writeCharge(current.scope === 'shared', (charges) => charges.filter((other) => other.id !== current.id), { type: 'charge_removed', charge_id: current.id, charge: chargeJson(current) })
      if (removed.refused) {
        api.setup = before.setup
        api.current = before.current
        accepted = before.accepted
        return removed.refused
      }
      const outcome = posed.outcome?.proposal_id || posed.outcome?.auto_accepted ? posed.outcome : removed.outcome
      return HttpResponse.json({ ...charge, ...outcome }, { status: 201 })
    }),
    // Comme l'API : des pages de `limit`, la suivante désignée par un curseur opaque (ici, la position de sa première règle).
    http.get(`${API}/budget/label-rules`, ({ request }) => {
      const query = new URL(request.url).searchParams
      const start = Number(query.get('cursor') ?? 0)
      const end = start + Number(query.get('limit') ?? 20)
      return HttpResponse.json({ items: api.labelRules.slice(start, end), next_cursor: end < api.labelRules.length ? String(end) : null })
    }),
    http.delete(`${API}/budget/label-rules/:id`, async ({ request, params }) => {
      await note(request)
      if (!api.labelRules.some((rule) => rule.id === params.id)) return problem(404, 'regle_introuvable')
      api.labelRules = api.labelRules.filter((rule) => rule.id !== params.id)
      return new HttpResponse(null, { status: 204 })
    }),
    http.get(`${API}/budget/leftovers/current`, () => HttpResponse.json(api.leftover)),
    http.get(`${API}/budget/settings`, () => HttpResponse.json(budgetSettings(api.setup, api.recurringAdvances, api.customBps))),
    http.get(`${API}/budget/advances`, ({ request }) =>
      HttpResponse.json({ advances: new URL(request.url).searchParams.get('recurring') === 'true' ? api.recurringAdvances : [] }),
    ),
    // Comme l'API : seul le payeur arrête la série, sous la version qu'il a lue ; arrêtée, elle quitte la liste des répétées.
    http.patch(`${API}/budget/advances/:id`, async ({ request, params }) => {
      await note(request)
      const advance = api.recurringAdvances.find((candidate) => candidate.id === params.id)
      if (advance === undefined) return problem(404, 'avance_introuvable')
      if (!advance.payer.is_me) return problem(403, 'reserve_au_payeur')
      if (request.headers.get('If-Match') !== `"v${advance.version}"`) return problem(412, 'precondition_echouee')
      const { recurring } = (await request.json()) as { recurring: boolean }
      const written = { ...advance, recurring, version: advance.version + 1 }
      api.recurringAdvances = recurring ? api.recurringAdvances.map((candidate) => (candidate.id === advance.id ? written : candidate)) : api.recurringAdvances.filter((candidate) => candidate.id !== advance.id)
      return HttpResponse.json(written)
    }),
    http.post(`${API}/budget/settings/leftover-rule-proposals`, async ({ request }) => {
      await note(request)
      const { rule } = (await request.json()) as { rule: CurrentLeftover['rule'] }
      const waiting = api.leftover.rule_proposal
      if (waiting?.proposer.is_me && waiting.rule === rule) return HttpResponse.json(api.leftover)
      if (api.leftover.leftover?.proposal_id || (waiting && !waiting.proposer.is_me)) return problem(409, 'proposition_en_cours')
      if (rule === api.leftover.rule) return problem(409, 'regle_inchangee')
      api.leftover = { ...api.leftover, rule_proposal: { id: RULE_PROPOSAL, rule, proposer: { first_name: 'Sam', is_me: true } } }
      return HttpResponse.json(api.leftover, { status: 201 })
    }),
    http.post(`${API}/budget/proposals/:id/withdrawals`, async ({ request, params }) => {
      await note(request)
      const ruleProposal = api.leftover.rule_proposal
      if (ruleProposal !== null && ruleProposal.id === params.id) {
        if (!ruleProposal.proposer.is_me) return problem(403, 'seul_l_auteur_retire')
        api.leftover = { ...api.leftover, rule_proposal: null }
        return HttpResponse.json({ state: 'withdrawn' }, { status: 201 })
      }
      const { proposal: open, last_answered } = api.current
      if (open === null || open.id !== params.id) {
        return last_answered !== null && last_answered.id === params.id && last_answered.state === 'withdrawn' ? HttpResponse.json({ state: 'withdrawn' }) : problem(404, 'proposition_introuvable')
      }
      if (!open.i_am_author) return problem(403, 'seul_l_auteur_retire')
      replan(accepted)
      api.current = { proposal: null, last_answered: { ...open, state: 'withdrawn', answered_at: '2026-11-13T10:00:00Z', new_transfers: [] } }
      return HttpResponse.json({ state: 'withdrawn' }, { status: 201 })
    }),
  )
  const bankApi = fakeBank(serveur, bank)
  return {
    bank: bankApi,
    get setup() {
      return api.setup
    },
    set setup(setup: Setup) {
      api.setup = setup
    },
    get current() {
      return api.current
    },
    set current(current: CurrentProposal) {
      api.current = current
    },
    get labelRules() {
      return api.labelRules
    },
    get leftover() {
      return api.leftover
    },
    set leftover(leftover: CurrentLeftover) {
      api.leftover = leftover
    },
    set labelRules(labelRules: LabelRule[]) {
      api.labelRules = labelRules
    },
    get recurringAdvances() {
      return api.recurringAdvances
    },
    set recurringAdvances(recurringAdvances: AdvanceEntry[]) {
      api.recurringAdvances = recurringAdvances
    },
    sent: api.sent,
  }
}

export const BANK_URL = 'https://banque.exemple/autoriser?demande=1'
export const PERSONAL_CONNECTION = '00000000-0000-4000-8000-0000000000e6'

/** Le compte joint branché par Sam (capture du § 12) : ce que l'état du budget en dit. */
export function jointBank(overrides: Partial<BudgetState['bank']> = {}): BudgetState['bank'] {
  return {
    state: 'connected',
    bank_name: 'Caisse d’Épargne Bretagne Pays de Loire',
    granted_by: { first_name: 'Sam', is_me: true },
    valid_until: '2027-05-12T00:00:00Z',
    access_days_left: 180,
    can_take_over: false,
    unreachable_since: null,
    consents: [],
    ...overrides,
  }
}

const NO_BANK: BudgetState['bank'] = {
  state: 'none',
  bank_name: null,
  granted_by: null,
  valid_until: null,
  access_days_left: null,
  can_take_over: false,
  unreachable_since: null,
  consents: [],
}

/** Le consentement du compte joint, branché et lu, à Sam. */
export const jointConnection = (overrides: Partial<BankConnection> = {}) =>
  connection({ state: 'connected', read_state: 'ok', accounts: [{ id: '00000000-0000-4000-8000-0000000000b1', last4: '4821', kind: 'CACC', chosen: true }], ...overrides })

/** Un compte perso de Sam, branché et lu. */
export const personalConnection = (overrides: Partial<BankConnection> = {}) =>
  connection({
    id: PERSONAL_CONNECTION,
    account_use: 'personal',
    state: 'connected',
    read_state: 'ok',
    valid_until: '2027-03-03T00:00:00Z',
    version: 2,
    accounts: [{ id: '00000000-0000-4000-8000-0000000000b3', last4: '1234', kind: 'CACC', chosen: true }],
    ...overrides,
  })

/**
 * La banque du foyer, côté API : l'état du budget en dit la banque et les comptes perso ; les consentements (`GET`, le joint
 * d'abord) se débranchent par leur donneur seul (`403 compte_d_un_autre`), à leur version (`412` avec `current`), et un
 * débranchement rejoué rend `204`. Une demande d'accord rend l'adresse de la banque.
 */
export function fakeBank(
  serveur: SetupServer,
  { connections = [jointConnection()], state = budgetState({ bank: jointBank() }) }: { connections?: BankConnection[]; state?: BudgetState } = {},
) {
  const api = { connections: structuredClone(connections), state: structuredClone(state), revoked: [] as string[], sent: [] as Sent[] }
  const note = async (request: Request) => {
    const text = await request.clone().text()
    api.sent.push({
      method: request.method,
      path: new URL(request.url).pathname.replace('/api/v1', ''),
      ifMatch: request.headers.get('If-Match'),
      key: request.headers.get('Idempotency-Key'),
      body: text === '' ? null : JSON.parse(text),
    })
  }
  serveur.use(
    http.get(`${API}/me/budget`, () => HttpResponse.json(api.state)),
    http.get(`${API}/budget/bank-connections`, () => HttpResponse.json({ items: api.connections, next_cursor: null })),
    http.delete(`${API}/budget/bank-connections/:id`, async ({ request, params }) => {
      await note(request)
      const id = String(params.id)
      if (api.revoked.includes(id)) return new HttpResponse(null, { status: 204 })
      const current = api.connections.find((item) => item.id === id)
      if (!current) return problem(404, 'connexion_introuvable')
      if (!current.can_manage) return problem(403, 'compte_d_un_autre')
      if (request.headers.get('If-Match') !== `"v${current.version}"`) return problem(412, 'connexion_perimee', { current })
      api.connections = api.connections.filter((item) => item.id !== id)
      api.revoked.push(id)
      if (current.account_use === 'joint') api.state = { ...api.state, bank: NO_BANK }
      else {
        const mine = api.connections.some((item) => item.account_use === 'personal' && item.owner.is_me)
        const personal = api.state.personal
        api.state = { ...api.state, personal: { ...personal, any_connected: mine || personal.partner.connected, mine: { ...personal.mine, connected: mine } } }
      }
      return new HttpResponse(null, { status: 204 })
    }),
    http.post(`${API}/budget/bank-authorizations`, async ({ request }) => {
      await note(request)
      const { id } = (await request.json()) as { id: string }
      return HttpResponse.json({ id, url: BANK_URL, expires_at: '2026-11-13T09:15:00Z', disclosure: {} }, { status: 201 })
    }),
  )
  return {
    get connections() {
      return api.connections
    },
    set connections(connections: BankConnection[]) {
      api.connections = connections
    },
    get state() {
      return api.state
    },
    sent: api.sent,
  }
}
