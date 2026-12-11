import type { MonthReview, ReviewLeftover, ReviewShortfall } from '../api/ressources/budget-point'
import { euros } from './budget'

// Le point de novembre, fait le 1er décembre (spec du monde Budget, § 10 ; captures 41 à 44) : Sam est connecté, Léa est l'autre.
export const SAM_PERSON = { first_name: 'Sam', is_me: true }
export const LEA_PERSON = { first_name: 'Léa', is_me: false }
export const PROPOSAL_ID = '00000000-0000-4000-8000-0000000000e1'

export function leftover(overrides: Partial<ReviewLeftover> = {}): ReviewLeftover {
  return {
    state: 'to_decide',
    amount: euros(6_000),
    months: ['2026-11'],
    take: [
      { person: SAM_PERSON, amount: euros(3_900) },
      { person: LEA_PERSON, amount: euros(2_100) },
    ],
    deduct: [
      { person: SAM_PERSON, amount: euros(3_900) },
      { person: LEA_PERSON, amount: euros(2_100) },
    ],
    deduct_month: '2027-01',
    choice: null,
    by_rule: false,
    proposal: null,
    refused_by: null,
    ...overrides,
  }
}

export function shortfall(overrides: Partial<ReviewShortfall> = {}): ReviewShortfall {
  return {
    state: 'to_decide',
    amount: euros(4_800),
    pay_more: [
      { person: SAM_PERSON, amount: euros(3_200) },
      { person: LEA_PERSON, amount: euros(1_700) },
    ],
    pay_more_month: '2027-01',
    cushion_covers: true,
    choice: null,
    proposal: null,
    refused_by: null,
    ...overrides,
  }
}

export function review(overrides: Partial<MonthReview> = {}): MonthReview {
  return {
    month: '2026-11',
    version: 3,
    state: 'due',
    today: '2026-12-01',
    partner: LEA_PERSON,
    figures_read_at: null,
    posts: [
      { charge_id: '00000000-0000-4000-8000-0000000000c1', label: 'Courses', spent: euros(47_000), planned: euros(50_000), gap: euros(-3_000) },
      { charge_id: '00000000-0000-4000-8000-0000000000c2', label: 'Restaurants', spent: euros(22_400), planned: euros(20_000), gap: euros(2_400) },
      { charge_id: '00000000-0000-4000-8000-0000000000c3', label: 'Sorties et culture', spent: euros(6_200), planned: euros(10_000), gap: euros(-3_800) },
      { charge_id: '00000000-0000-4000-8000-0000000000c4', label: 'Fast-food à emporter', spent: euros(6_400), planned: euros(8_000), gap: euros(-1_600) },
    ],
    fixed: { amount: euros(18_240), gap: euros(0) },
    cushion: euros(60),
    outcome: 'leftover',
    amount: euros(6_000),
    to_sort: 0,
    next_transfer: { month: '2027-01', prepared_on: '2026-12-29' },
    leftover: leftover(),
    shortfall: null,
    ...overrides,
  }
}
