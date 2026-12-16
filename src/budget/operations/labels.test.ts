import { describe, expect, it } from 'vitest'
import type { HouseholdAdvance } from '../../api/ressources/budget-personal'
import type { Label } from '../../api/ressources/budget-operations'
import { operationList, post, supermarket, transferOf } from '../../test/budget-operations'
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
  it('dit la règle retenue d’une phrase juste pour chaque sorte d’étiquette, sans « c’est autre » ni négation sans « ne »', () => {
    const bare = (kind: Label['kind']): Label => ({ kind, charge_id: null, charge_label: null, seat_id: null, seat_name: null })
    const list = operationList({ household: [supermarket], personal: [] })
    const sentence = (label: Label) => {
      const phrase = bubblePhrase(list, { kind: 'understood', pattern: 'carte x', label }, true)
      return `${phrase.before ?? ''}${phrase.strong}${phrase.after ?? ''}`.replace(/[\u00a0\u202f]/g, ' ')
    }
    expect([
      post('c1', 'Fast-food à emporter'),
      transferOf('s2', 'Léa'),
      bare('advance_refund'),
      bare('leftover_take'),
      bare('not_shared'),
      bare('transfer_to_joint'),
      bare('unplanned'),
      bare('for_household'),
      bare('other'),
    ].map(sentence)).toEqual([
      'Compris. « carte x », c’est fast-food à emporter : je m’en souviens.',
      'Compris. « carte x », c’est le virement de Léa : je m’en souviens.',
      'Compris. « carte x », c’est un remboursement d’avance : je m’en souviens.',
      'Compris. « carte x », c’est une reprise du reste : je m’en souviens.',
      'Compris. « carte x », ce n’est pas une dépense à deux : je m’en souviens.',
      'Compris. « carte x », c’est un virement vers le compte joint : je m’en souviens.',
      'Compris. « carte x », ce n’est pas prévu : je m’en souviens.',
      'Compris. « carte x », c’est pour le foyer : je m’en souviens.',
      'Compris. « carte x », c’est à ranger dans « Autre » : je m’en souviens.',
    ])
  })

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
