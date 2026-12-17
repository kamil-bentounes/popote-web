import type { BudgetState, BudgetTransfer } from '../api/ressources/budget'
import type { Catalog, CatalogPill, Charge, Forgotten, Seat, Setup } from '../api/ressources/budget-setup'

// L'état du budget de Sam, vendredi 13 novembre (capture de référence 35) : banque branchée, lue à 21 h, tout est rangé.
// Les identifiants sont fixes : un test les retrouve sans hasard.

export const euros = (cents: number) => ({ amount_cents: cents, currency: 'EUR' as const })

/** La couleur de chaque avatar sous `owner`, dans l'ordre : le jaune, couleur par défaut, n'a pas de classe à lui. */
export const tonesIn = (owner: ParentNode) => [...owner.querySelectorAll('.avatar')].map((avatar) => /\bavatar--(\w+)\b/.exec(avatar.className)?.[1] ?? 'jaune')

export const SAM_SEAT = '00000000-0000-4000-8000-0000000000b1'
export const LEA_SEAT = '00000000-0000-4000-8000-0000000000b2'

export function transfer(overrides: Partial<BudgetTransfer> = {}): BudgetTransfer {
  return {
    id: '00000000-0000-4000-8000-0000000000a1',
    version: 1,
    forecast: false,
    calendar: 'open',
    month: '2026-11',
    person: { first_name: 'Sam', is_me: true, color_slot: 1 },
    seat_id: SAM_SEAT,
    amount: euros(69_100),
    state: 'received',
    tied_credits: [],
    announced_at: null,
    announced_source: null,
    received: euros(69_100),
    received_on: '2026-11-02',
    reminded_today: false,
    shortfalls: [],
    ...overrides,
  }
}

const partnerTransfer = (overrides: Partial<BudgetTransfer> = {}) =>
  transfer({ id: '00000000-0000-4000-8000-0000000000a2', person: { first_name: 'Léa', is_me: false, color_slot: 2 }, seat_id: LEA_SEAT, amount: euros(37_200), received: euros(37_200), ...overrides })

export const COURSES = '00000000-0000-4000-8000-0000000000c1'

export function budgetState(overrides: Partial<BudgetState> = {}): BudgetState {
  return {
    today: '2026-11-13',
    month: '2026-11',
    days_left: 18,
    currency: 'EUR',
    setup: { state: 'posed', started: true, step: null, theme: null, tracking_from: '2026-10-01', transfers_from: '2026-11-01' },
    partner: { joined: true, first_name: 'Léa' },
    my_share: { state: 'accepted', amount: euros(69_100) },
    pending_for_me: { proposal: null, advances_to_confirm: [] },
    bubble: { situation: 'all_sorted', amount: null, count: null, days: null, other_already_paid: false, months: null, month: null, late: false, since: null, proposal_id: null },
    to_finish: {
      mode: 'finish',
      state: 'ok',
      note: null,
      starts_on: null,
      amount: euros(29_900),
      per_day: euros(1_600),
      balance: euros(37_930),
      balance_kind: 'closingBooked',
      pending_debit: euros(0),
      reserved: { total: euros(8_000), items: [{ charge_id: '00000000-0000-4000-8000-0000000000f4', label: 'Copropriété', due_month: '2027-01', amount: euros(8_000) }] },
      cushion: euros(0),
      shortfalls: [],
      partial: false,
      read_at: '2026-11-13T20:00:00Z',
      read_state: 'fresh',
    },
    transfers: [transfer(), partnerTransfer()],
    late_transfers: [],
    next_transfers: [
      transfer({ id: null, version: null, forecast: true, calendar: 'forecast', month: '2026-12', state: 'to_pay', received: euros(0), received_on: null }),
      partnerTransfer({ id: null, version: null, forecast: true, calendar: 'forecast', month: '2026-12', state: 'to_pay', received: euros(0), received_on: null }),
    ],
    transfers_focus: 'current',
    calendar: { state: 'open', prepared_on: '2026-10-29', next_prepare_on: '2026-11-29' },
    month_paid: true,
    advances: [],
    double_payments: [],
    posts: [
      { charge_id: COURSES, label: 'Courses', spent: euros(32_500), planned: euros(50_000), over_by: null, due_month: null },
      { charge_id: '00000000-0000-4000-8000-0000000000c2', label: 'Restaurants', spent: euros(11_800), planned: euros(20_000), over_by: null, due_month: null },
      { charge_id: '00000000-0000-4000-8000-0000000000c3', label: 'Sorties et culture', spent: euros(8_500), planned: euros(10_000), over_by: null, due_month: null },
      { charge_id: '00000000-0000-4000-8000-0000000000c4', label: 'Fast-food à emporter', spent: euros(5_300), planned: euros(8_000), over_by: null, due_month: null },
    ],
    fixed: {
      passed: 3,
      total: 3,
      items: [
        { charge_id: '00000000-0000-4000-8000-0000000000f1', label: 'Électricité', passed: true },
        { charge_id: '00000000-0000-4000-8000-0000000000f2', label: 'Internet', passed: true },
        { charge_id: '00000000-0000-4000-8000-0000000000f3', label: 'Assurance', passed: true },
      ],
    },
    to_sort: { count: 0, pending_at_bank: 0, household: 0, personal_mine: 0 },
    set_aside: { total: euros(0), leftover_to_decide: euros(0), to_take: euros(0), to_deduct: euros(0), prepaid_transfers: euros(0) },
    leftover: { state: 'none', months: [], amount: null, shares: [], choice: null, proposed_choice: null, proposed_always: null, proposer: null, effective_month: null, rule: 'ask' },
    personal: { any_connected: false, mine: { connected: false, to_sort: 0, read_state: 'none' }, partner: { connected: false } },
    review: { month: '2026-10', state: 'done', defaulted: false, reason: 'review', figures_read_at: null },
    bank: {
      state: 'connected',
      bank_name: 'Banque d’essai',
      granted_by: { first_name: 'Sam', is_me: true },
      valid_until: '2027-05-01T00:00:00Z',
      access_days_left: 169,
      can_take_over: false,
      unreachable_since: null,
      consents: [],
    },
    tile: { state: 'remaining', remaining_cents: 29_900, month: '2026-11' },
    ...overrides,
  }
}

export type Bubble = NonNullable<BudgetState['bubble']>

export function bubble(overrides: Partial<Bubble>): Bubble {
  return { situation: 'all_sorted', amount: null, count: null, days: null, other_already_paid: false, months: null, month: null, late: false, since: null, proposal_id: null, ...overrides }
}


export function seat(overrides: Partial<Seat> = {}): Seat {
  return { id: SAM_SEAT, slot: 1, display_name: 'Sam', is_me: true, linked: true, color_slot: 1, income: null, income_confirmed: false, income_editable: true, share_accepted: false, ...overrides }
}

export const partnerSeat = (overrides: Partial<Seat> = {}) => seat({ id: LEA_SEAT, slot: 2, display_name: 'Léa', is_me: false, color_slot: 2, ...overrides })

// Le brouillon tout neuf du foyer de Sam et Léa, en décembre : deux places, aucun revenu, aucune charge.
export function setupDraft(overrides: Partial<Setup> = {}): Setup {
  return {
    state: 'drafting',
    plan_version: 3,
    step: 'incomes',
    theme: null,
    share_rule: null,
    month: '2026-12',
    places: [seat(), partnerSeat()],
    charges: [],
    forgotten: [],
    totals: { shared: euros(0), seats: [] },
    ...overrides,
  }
}

// Le catalogue que rend l'API (`popote_api/domain/budget/catalogue.py`) : sept thèmes, leurs pastilles, le crédit auto dans deux.
const pill = (code: string, label: string, period: CatalogPill['period'] = 'month', nature: CatalogPill['nature'] = 'fixed', also_in: number[] = []): CatalogPill => ({
  code,
  label,
  period,
  nature,
  credit_code: null,
  also_in,
})

export function catalog(): Catalog {
  return {
    themes: [
      {
        number: 1,
        label: 'Logement',
        pastilles: [
          { ...pill('rent', 'Loyer ou crédit'), credit_code: 'home_loan' },
          pill('electricity', 'Électricité'),
          pill('gas', 'Gaz'),
          pill('water', 'Eau', 'quarter'),
          pill('internet', 'Internet'),
          pill('home_insurance', 'Assurance habitation'),
          pill('condo', 'Copropriété', 'quarter'),
          pill('property_tax', 'Taxe foncière', 'year'),
        ],
      },
      {
        number: 2,
        label: 'Crédits',
        pastilles: [
          pill('home_loan', 'Crédit du logement'),
          pill('car_loan', 'Crédit auto', 'month', 'fixed', [3]),
          pill('student_loan', 'Prêt étudiant'),
          pill('personal_loan', 'Prêt personnel'),
          pill('consumer_credit', 'Crédit conso'),
          pill('credit_insurance', 'Assurance des crédits'),
        ],
      },
      {
        number: 3,
        label: 'Voiture et transports',
        pastilles: [
          pill('car_loan', 'Crédit auto', 'month', 'fixed', [2]),
          pill('car_insurance', 'Assurance auto'),
          pill('fuel', 'Essence', 'month', 'post'),
          pill('car_maintenance', 'Entretien', 'year'),
          pill('tolls_parking', 'Péages, parking', 'month', 'post'),
          pill('public_transport', 'Transports en commun'),
        ],
      },
      {
        number: 4,
        label: 'Manger',
        pastilles: [
          pill('groceries', 'Courses', 'month', 'post'),
          pill('restaurants', 'Restaurants', 'month', 'post'),
          pill('fast_food', 'Fast-food à emporter', 'month', 'post'),
          pill('work_lunch', 'Déjeuners au travail', 'month', 'post'),
          pill('canteen', 'Cantine', 'month', 'post'),
          pill('bakery_coffee', 'Boulangerie, café', 'month', 'post'),
        ],
      },
      {
        number: 5,
        label: 'Abonnements',
        pastilles: [pill('mobile_plan', 'Forfait mobile'), pill('gym', 'Salle de sport'), pill('streaming', 'Vidéo à la demande'), pill('music', 'Musique'), pill('cloud_storage', 'Stockage en ligne'), pill('press', 'Presse')],
      },
      {
        number: 6,
        label: 'Santé et loisirs',
        pastilles: [
          pill('health_insurance', 'Mutuelle'),
          pill('doctor', 'Médecin', 'month', 'post'),
          pill('pharmacy', 'Pharmacie', 'month', 'post'),
          pill('hairdresser_beauty', 'Coiffeur, beauté', 'month', 'post'),
          pill('shopping', 'Shopping', 'month', 'post'),
          pill('outings', 'Sorties et culture', 'month', 'post'),
          pill('holidays', 'Vacances', 'year', 'post'),
        ],
      },
      {
        number: 7,
        label: 'Enfants et animaux',
        pastilles: [pill('childcare', 'Garde'), pill('school', 'École, cantine'), pill('activities', 'Activités'), pill('boarding', 'Pension'), pill('vet', 'Vétérinaire', 'month', 'post'), pill('pet_food', 'Croquettes', 'month', 'post')],
      },
    ],
    forgotten: [],
  }
}

// Les oublis fréquents que rend l'API (§ 5.3), ceux qui tombent une fois par an d'abord ; chacun dit dans quel thème il se range.
const oubli = (code: string, label: string, theme: number, period: Forgotten['period'] = 'year'): Forgotten => ({
  code,
  label,
  theme,
  period,
  nature: 'fixed',
  annual_first: period === 'year',
})

export const forgottenList = (): Forgotten[] => [
  oubli('property_tax', 'Taxe foncière', 1),
  oubli('car_maintenance', 'Entretien de la voiture', 3),
  oubli('income_tax', 'Impôts', 6),
  oubli('holidays', 'Vacances', 6),
  oubli('gifts', 'Cadeaux', 6),
  oubli('water', 'Eau', 1, 'quarter'),
]

const MONTHS = { month: 1, quarter: 3, year: 12 } as const

/** Une charge telle que l'API la rend : avec ce qu'elle pèse par mois, comme `budget_mensualise`, au centime supérieur. */
export const withMonthly = (said: Omit<Charge, 'monthly'>): Charge => ({ ...said, monthly: euros(Math.ceil(said.amount.amount_cents / MONTHS[said.period])) })

// Une charge du foyer de Sam et Léa : l'électricité à deux, 60 € par mois, sauf mention contraire.
export function charge(overrides: Partial<Charge> = {}): Charge {
  return withMonthly({
    id: '00000000-0000-4000-8000-0000000000e1',
    scope: 'shared',
    owner_seat_id: null,
    label: 'Électricité',
    code: 'electricity',
    theme: 1,
    amount: euros(6_000),
    period: 'month',
    due_month: null,
    nature: 'fixed',
    version: 1,
    ...overrides,
  })
}

// Le brouillon aux deux revenus dits, sur les charges : le thème en cours est le premier, sauf mention contraire.
export const chargesDraft = (overrides: Partial<Setup> = {}) =>
  setupDraft({ plan_version: 5, step: 'charges', theme: 1, places: [seat({ income: euros(260_000) }), partnerSeat({ income: euros(140_000) })], ...overrides })
