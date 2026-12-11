import type { Label, Operation, OperationList } from '../api/ressources/budget-operations'
import { COURSES } from './budget'

// Les opérations du jeudi soir 12 novembre (captures de référence 29 à 33) : quatre à ranger, une encore en attente chez la banque.
// Les identifiants sont fixes : un test les retrouve sans hasard.

export const RESTAURANTS = '00000000-0000-4000-8000-0000000000c2'
export const FAST_FOOD = '00000000-0000-4000-8000-0000000000c4'
export const ELECTRICITY = '00000000-0000-4000-8000-0000000000f1'
export const SAM_SEAT = '00000000-0000-4000-8000-0000000000e1'
export const LEA_SEAT = '00000000-0000-4000-8000-0000000000e2'

export const post = (charge_id: string, charge_label: string): Label => ({ kind: 'post', charge_id, charge_label, seat_id: null, seat_name: null })
export const fixed = (charge_id: string, charge_label: string): Label => ({ kind: 'fixed', charge_id, charge_label, seat_id: null, seat_name: null })
export const transferOf = (seat_id: string, seat_name: string): Label => ({ kind: 'transfer', charge_id: null, charge_label: null, seat_id, seat_name })
const plain = (kind: Label['kind']): Label => ({ kind, charge_id: null, charge_label: null, seat_id: null, seat_name: null })

export function operation(overrides: Partial<Operation> = {}): Operation {
  return {
    id: '00000000-0000-4000-8000-000000000b01',
    version: 1,
    date: '2026-11-12',
    bank_label: 'CB SUPERMARCHE DU PORT',
    counterparty: 'Supermarché du Port',
    method: 'card',
    direction: 'debit',
    amount: { amount_cents: 6_340, currency: 'EUR' },
    label: post(COURSES, 'Courses'),
    proposed_as: 'estimated',
    status: 'to_sort',
    month_locked: false,
    ...overrides,
  }
}

export const supermarket = operation()
export const burger = operation({
  id: '00000000-0000-4000-8000-000000000b02',
  date: '2026-11-11',
  bank_label: 'CB BURGER EXPRESS 2341',
  counterparty: 'Burger Express',
  amount: { amount_cents: 1_190, currency: 'EUR' },
  label: post(RESTAURANTS, 'Restaurants'),
})
export const energy = operation({
  id: '00000000-0000-4000-8000-000000000b03',
  date: '2026-11-10',
  bank_label: 'PRLV SEPA ENERGIE',
  counterparty: 'Énergie',
  method: 'direct_debit',
  amount: { amount_cents: 6_000, currency: 'EUR' },
  label: fixed(ELECTRICITY, 'Électricité'),
  proposed_as: 'fixed_charge',
})
export const martin = operation({
  id: '00000000-0000-4000-8000-000000000b04',
  date: '2026-11-10',
  bank_label: 'VIR SEPA M. MARTIN',
  counterparty: 'M. Martin',
  method: 'transfer',
  amount: { amount_cents: 4_500, currency: 'EUR' },
  label: null,
  proposed_as: null,
})
export const leaTransfer = operation({
  id: '00000000-0000-4000-8000-000000000b05',
  date: '2026-11-02',
  bank_label: 'VIR SEPA LEA',
  counterparty: 'Léa',
  method: 'transfer',
  direction: 'credit',
  amount: { amount_cents: 37_200, currency: 'EUR' },
  label: transferOf(LEA_SEAT, 'Léa'),
  proposed_as: 'estimated',
})

export function operationList(overrides: Partial<OperationList> = {}): OperationList {
  return { household: [supermarket, burger, energy, martin], personal: [], pending_at_bank: 1, next_cursor: null, ...overrides }
}

/**
 * Toutes les étiquettes du foyer, débit et crédit mêlés : l'API les filtre selon le sens, et l'écran ne fait pas confiance à une
 * réponse qui l'oublierait.
 */
export const everyLabel: Label[] = [
  post(COURSES, 'Courses'),
  post(RESTAURANTS, 'Restaurants'),
  post('00000000-0000-4000-8000-0000000000c3', 'Sorties et culture'),
  post(FAST_FOOD, 'Fast-food à emporter'),
  fixed(ELECTRICITY, 'Électricité'),
  transferOf(SAM_SEAT, 'Sam'),
  transferOf(LEA_SEAT, 'Léa'),
  plain('advance_refund'),
  plain('leftover_take'),
  plain('not_shared'),
  plain('other'),
]
