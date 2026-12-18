import type { components } from '../api/schema'
import { euros, LEA_SEAT, SAM_SEAT } from './budget'

// Le point de novembre, fait le 1er décembre (spec du monde Budget, § 10 ; captures 41 à 44) : Sam est connecté, Léa est l'autre.
// Les formes sont celles du contrat : un champ qu'il ajoute ou retire casse ces fixtures à la compilation.
type MonthReview = components['schemas']['PointDuMois']
type LeftoverQuestion = components['schemas']['QuestionDuReste']
type CurrentLeftover = components['schemas']['ResteCourant']

export const SAM_PERSON = { first_name: 'Sam', is_me: true }
export const LEA_PERSON = { first_name: 'Léa', is_me: false }
export const LEFTOVER_ID = '00000000-0000-4000-8000-0000000000d1'
export const PROPOSAL_ID = '00000000-0000-4000-8000-0000000000e1'

export function review(overrides: Partial<MonthReview> = {}): MonthReview {
  return {
    month: '2026-11',
    version: 3,
    state: 'due',
    missing_transfers: [],
    posts: [
      { charge_id: '00000000-0000-4000-8000-0000000000c1', label: 'Courses', spent: euros(47_000), planned: euros(50_000), gap: euros(-3_000), due_month: null },
      { charge_id: '00000000-0000-4000-8000-0000000000c2', label: 'Restaurants', spent: euros(22_400), planned: euros(20_000), gap: euros(2_400), due_month: null },
      { charge_id: '00000000-0000-4000-8000-0000000000c3', label: 'Sorties et culture', spent: euros(6_200), planned: euros(10_000), gap: euros(-3_800), due_month: null },
      { charge_id: '00000000-0000-4000-8000-0000000000c4', label: 'Fast-food à emporter', spent: euros(6_400), planned: euros(8_000), gap: euros(-1_600), due_month: null },
    ],
    fixed: { planned: euros(18_240), counted: euros(18_240) },
    other: euros(0),
    planned: euros(96_240),
    spent: euros(90_240),
    cushion: euros(60),
    untaken_to_cushion: euros(0),
    leftover: euros(6_000),
    shortfall: euros(0),
    set_aside: euros(0),
    to_sort_count: 0,
    figures_read_at: '2026-12-01T05:00:00Z',
    figures_outdated: false,
    choices: { cover_from_cushion: false, pay_more: null },
    decision: null,
    validated_at: null,
    validated_by: null,
    ...overrides,
  }
}

/** Novembre a coûté 48 € de plus : « Verser plus » (à l'euro supérieur) et, si le coussin le couvre, « Prendre sur le coussin ». */
export const shortfallReview = (overrides: Partial<MonthReview> = {}) =>
  review({
    leftover: euros(0),
    shortfall: euros(4_800),
    cushion: euros(9_000),
    choices: {
      cover_from_cushion: true,
      pay_more: {
        shares: [
          { person: SAM_PERSON, seat_id: SAM_SEAT, slot: 1, amount: euros(3_200) },
          { person: LEA_PERSON, seat_id: LEA_SEAT, slot: 2, amount: euros(1_700) },
        ],
        target_month: '2027-01',
      },
    },
    ...overrides,
  })

/** La question du reste, que l'API ouvre en validant le point : une part par place, à l'euro inférieur. */
export function question(overrides: Partial<LeftoverQuestion> = {}): LeftoverQuestion {
  return {
    id: LEFTOVER_ID,
    version: 1,
    state: 'to_decide',
    amount: euros(6_000),
    months: ['2026-11'],
    shares: [
      { person: SAM_PERSON, seat_id: SAM_SEAT, slot: 1, amount: euros(3_900), taken: euros(0) },
      { person: LEA_PERSON, seat_id: LEA_SEAT, slot: 2, amount: euros(2_100), taken: euros(0) },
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
    ...overrides,
  }
}

export function currentLeftover(overrides: Partial<CurrentLeftover> = {}): CurrentLeftover {
  return { leftover: null, rule: 'ask', rule_proposal: null, rule_refusal: null, untaken_to_cushion: null, ...overrides }
}
