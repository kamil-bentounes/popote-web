import type { Label, Operation, OperationList } from '../api/ressources/budget-operations'
import { COURSES } from './budget'

// Les opérations du jeudi soir 12 novembre (captures de référence 29 à 33) : quatre à ranger sur le compte joint ; l'état du budget
// en dit une autre en attente chez la banque.
// Les identifiants sont fixes : un test les retrouve sans hasard.

export const RESTAURANTS = '00000000-0000-4000-8000-0000000000c2'
export const FAST_FOOD = '00000000-0000-4000-8000-0000000000c4'
export const ELECTRICITY = '00000000-0000-4000-8000-0000000000f1'
export const SAM_SEAT = '00000000-0000-4000-8000-0000000000e1'
export const LEA_SEAT = '00000000-0000-4000-8000-0000000000e2'
export const HEALTH = '00000000-0000-4000-8000-0000000000d1'
export const GYM = '00000000-0000-4000-8000-0000000000d2'

export const post = (charge_id: string, charge_label: string): Label => ({ kind: 'post', charge_id, charge_label, seat_id: null, seat_name: null })
export const fixed = (charge_id: string, charge_label: string): Label => ({ kind: 'fixed', charge_id, charge_label, seat_id: null, seat_name: null })
export const transferOf = (seat_id: string, seat_name: string): Label => ({ kind: 'transfer', charge_id: null, charge_label: null, seat_id, seat_name })
const plain = (kind: Label['kind']): Label => ({ kind, charge_id: null, charge_label: null, seat_id: null, seat_name: null })
export const unplanned = plain('unplanned')

export function operation(overrides: Partial<Operation> = {}): Operation {
  return {
    id: '00000000-0000-4000-8000-000000000b01',
    version: 1,
    date: '2026-11-12',
    counted_month: '2026-11',
    bank_label: 'CB SUPERMARCHE DU PORT',
    direction: 'debit',
    amount: { amount_cents: -6_340, currency: 'EUR' },
    label: post(COURSES, 'Courses'),
    estimated: true,
    chosen: false,
    question: null,
    status: 'to_sort',
    validated_at: null,
    validated_by: null,
    scope: 'household',
    owner: null,
    transfer_answers: [],
    ...overrides,
  }
}

export const supermarket = operation()
export const burger = operation({
  id: '00000000-0000-4000-8000-000000000b02',
  date: '2026-11-11',
  bank_label: 'CB BURGER EXPRESS 2341',
  amount: { amount_cents: -1_190, currency: 'EUR' },
  label: post(RESTAURANTS, 'Restaurants'),
})
export const energy = operation({
  id: '00000000-0000-4000-8000-000000000b03',
  date: '2026-11-10',
  bank_label: 'PRLV SEPA ENERGIE',
  amount: { amount_cents: -6_000, currency: 'EUR' },
  label: fixed(ELECTRICITY, 'Électricité'),
  estimated: false,
})
export const martin = operation({
  id: '00000000-0000-4000-8000-000000000b04',
  date: '2026-11-10',
  bank_label: 'VIR SEPA M. MARTIN',
  amount: { amount_cents: -4_500, currency: 'EUR' },
  label: null,
  estimated: false,
})
export const leaTransfer = operation({
  id: '00000000-0000-4000-8000-000000000b05',
  date: '2026-11-02',
  bank_label: 'VIR SEPA LEA',
  direction: 'credit',
  amount: { amount_cents: 37_200, currency: 'EUR' },
  label: transferOf(LEA_SEAT, 'Léa'),
})

/** Une opération du compte perso de Sam (§ 8.1) : lui seul la voit dans sa liste à ranger. */
export const mine = (overrides: Partial<Operation> = {}): Operation =>
  operation({ scope: 'personal', owner: { first_name: 'Sam', is_me: true }, ...overrides })

export const pharmacy = mine({
  id: '00000000-0000-4000-8000-000000000b31',
  date: '2026-11-12',
  bank_label: 'CB PHARMACIE DES QUAIS',
  amount: { amount_cents: -1_800, currency: 'EUR' },
  label: unplanned,
  estimated: false,
})

export function operationList(overrides: Partial<OperationList> = {}): OperationList {
  return { household: [supermarket, burger, energy, martin], personal: [], ...overrides }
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

/**
 * Les étiquettes d'un compte perso de Sam (§ 8.1) : ses charges « à moi », son virement vers le joint, « Pas prévu », « Autre » ; et
 * un « Le virement de Sam » qu'une réponse fautive glisserait, qu'un débit ne montre jamais.
 */
export const myLabels: Label[] = [
  post(HEALTH, 'Santé'),
  fixed(GYM, 'Salle de sport'),
  plain('transfer_to_joint'),
  transferOf(SAM_SEAT, 'Sam'),
  unplanned,
  plain('other'),
]
