import { describe, expect, it } from 'vitest'
import type { HouseholdAdvance } from '../../api/ressources/budget-personal'
import { operationList } from '../../test/budget-operations'
import { bubblePhrase, labelText } from './labels'

describe('labelText', () => {
  it('dit « Pas prévu » pour une opération perso sans charge correspondante (spec du monde Budget, § 8)', () => {
    expect(labelText({ kind: 'unplanned', charge_id: null, charge_label: null, seat_id: null, seat_name: null })).toBe('Pas prévu')
  })

  it('dit « Pour le foyer » pour une dépense du perso que le bloc d’avance a rangée (§ 8.1)', () => {
    expect(labelText({ kind: 'for_household', charge_id: null, charge_label: null, seat_id: null, seat_name: null })).toBe('Pour le foyer')
  })
})

describe('bubblePhrase', () => {
  const advance = (deduct_month: string | null): HouseholdAdvance['advance'] => ({
    id: '00000000-0000-4000-8000-000000000a51',
    version: 1,
    state: 'confirmed',
    mode: 'deduct',
    payer: { first_name: 'Sam', is_me: true },
    said_by: null,
    incurred_on: '2026-11-13',
    counted_month: '2026-11',
    deduct_month,
    lines: [{ label: 'Courses', kind: 'post', charge_id: null, amount: { amount_cents: 4_100, currency: 'EUR' } }],
    total: { amount_cents: 4_100, currency: 'EUR' },
    recurring: false,
    double_payment: false,
    cancelled_at: null,
  })
  const empty = operationList({ household: [], personal: [] })
  // Les montants se formatent avec des espaces insécables.
  const said = (advanced: HouseholdAdvance['advance']) => JSON.parse(JSON.stringify(bubblePhrase(empty, { kind: 'advanced', advance: advanced }, true)).replace(/[\u00a0\u202f]/g, ' ')) as unknown

  it('l’avance notée se dit même quand son opération était la dernière à ranger, avec le virement qu’elle allège', () => {
    expect(said(advance('2026-12'))).toEqual({
      strong: 'Le compte joint te doit 41 €.',
      after: ' Retirés de ton virement de décembre.',
    })
  })

  it('sans virement d’où se retirer, elle ne dit que ce que doit le compte joint', () => {
    expect(said(advance(null))).toEqual({ strong: 'Le compte joint te doit 41 €.' })
  })
})
