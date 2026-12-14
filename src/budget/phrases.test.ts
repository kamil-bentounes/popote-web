import { describe, expect, it } from 'vitest'
import type { BudgetState } from '../api/ressources/budget'
import { bubble, budgetState, euros } from '../test/budget'
import { bubblePhrase, tilePhrase } from './phrases'

// Les montants portent des espaces insécables (« 299 € ») : les attentes s'écrivent avec des espaces simples.
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ')

// La phrase entière, le gras entre crochets.
const text = (state: BudgetState, me = 'Sam') => {
  const phrase = bubblePhrase(state, me)
  return phrase && plain(`${phrase.before ?? ''}[${phrase.strong}]${phrase.after ?? ''}`)
}

describe('la bulle de l’écran Budget (spec § 6)', () => {
  it.each<[string, Partial<BudgetState>, string]>([
    ['1, accès qui s’arrête', { bubble: bubble({ situation: 'bank_access_expiring', days: 7 }) }, 'Mon accès à ta banque [s’arrête dans 7 jours].'],
    ['1, accès qui s’arrête demain', { bubble: bubble({ situation: 'bank_access_expiring', days: 1 }) }, 'Mon accès à ta banque [s’arrête dans 1 jour].'],
    ['1, accès qui s’arrête ce jour', { bubble: bubble({ situation: 'bank_access_expiring', days: 0 }) }, 'Mon accès à ta banque [s’arrête aujourd’hui].'],
    ['1, accès arrêté', { bubble: bubble({ situation: 'bank_access_stopped' }) }, 'Mon accès à ta banque [s’est arrêté].'],
    [
      '2, ma part à confirmer',
      { bubble: bubble({ situation: 'share_to_confirm' }), partner: { joined: true, first_name: 'Léa' }, my_share: { state: 'to_confirm', amount: euros(37_200) } },
      '[Léa a posé le budget.] Ta part : 372 € par mois. D’accord ?',
    ],
    ['3, le point', { bubble: bubble({ situation: 'month_review', month: '2026-11', months: 1 }) }, '[Novembre est bouclé !] On fait le point ?'],
    [
      '4, dès le 29',
      { bubble: bubble({ situation: 'transfer_due', amount: euros(69_100), month: '2026-12', since: 'prepared' }) },
      '[Décembre se prépare :] ton virement est prêt, 691 € à verser sur le compte joint avant le 1er.',
    ],
    [
      '4, dès le 1er',
      { bubble: bubble({ situation: 'transfer_due', amount: euros(69_100), month: '2026-12', since: 'month_start' }) },
      '[Nouveau mois :] verse 691 € sur le compte joint.',
    ],
    [
      '4, en retard',
      { bubble: bubble({ situation: 'transfer_due', amount: euros(69_100), month: '2026-12', since: 'prepared', late: true }) },
      '[Nouveau mois :] verse 691 € sur le compte joint.',
    ],
    ['5, annoncé', { bubble: bubble({ situation: 'transfer_announced', amount: euros(69_100) }) }, '[Merci !] Je regarde ce soir s’il est arrivé.'],
    [
      '6, reçu, pas celui de l’autre',
      { bubble: bubble({ situation: 'transfer_received_other_pending', amount: euros(69_100) }) },
      '[691 € bien reçus.] Léa n’a pas encore versé.',
    ],
    ['7, à ranger', { bubble: bubble({ situation: 'to_sort', count: 4 }) }, '[4 opérations] à ranger ce soir.'],
    ['7, une seule à ranger', { bubble: bubble({ situation: 'to_sort', count: 1 }) }, '[1 opération] à ranger ce soir.'],
    ['8, la banque muette', { bubble: bubble({ situation: 'bank_unreachable' }) }, '[Ta banque ne répond pas.] Tes chiffres datent d’hier soir. Je réessaie cette nuit.'],
    ['9, rien', {}, '[Tout est rangé.] 299 € pour finir novembre.'],
    ['en pause', { bubble: bubble({ situation: 'paused' }) }, '[Le budget est en pause.] Il reprend quand vous serez deux.'],
  ])('%s', (_case, overrides, expected) => {
    expect(text(budgetState(overrides))).toBe(expected)
  })

  it('dit « Bonjour » à celle qui doit verser quand l’autre a déjà versé', () => {
    const state = budgetState({ bubble: bubble({ situation: 'transfer_due', amount: euros(37_200), month: '2026-12', since: 'month_start', other_already_paid: true }) })
    expect(text(state, 'Léa')).toBe('[Bonjour Léa !] À toi : 372 € à verser.')
  })

  it('dit un changement proposé par l’autre', () => {
    const state = budgetState({
      bubble: bubble({ situation: 'plan_change_to_answer' }),
      pending_for_me: { proposal: { id: '00000000-0000-4000-8000-0000000000b1', kind: 'plan', created_at: '2026-11-12T08:00:00Z', author: { first_name: 'Léa', is_me: false } }, advances_to_confirm: [] },
    })
    expect(text(state)).toBe('[Léa propose un changement.]')
  })

  it('dit le choix de l’autre pour le reste du mois, ma part d’abord', () => {
    const state = budgetState({
      bubble: bubble({ situation: 'plan_change_to_answer' }),
      pending_for_me: { proposal: { id: '00000000-0000-4000-8000-0000000000b2', kind: 'leftover', created_at: '2026-12-01T08:00:00Z', author: { first_name: 'Sam', is_me: false } }, advances_to_confirm: [] },
      leftover: {
        state: 'proposed',
        months: ['2026-11'],
        amount: euros(6_000),
        shares: [
          { person: { first_name: 'Sam', is_me: false }, amount: euros(3_900) },
          { person: { first_name: 'Léa', is_me: true }, amount: euros(2_100) },
        ],
        choice: null,
        proposed_choice: 'take',
        proposed_always: false,
        proposer: { first_name: 'Sam', is_me: false },
        effective_month: null,
        rule: 'ask',
      },
    })
    expect(text(state, 'Léa')).toBe('[Sam propose :] reprendre les 60 € de novembre. Toi 21 €, Sam 39 €. D’accord ?')
    state.leftover.proposed_always = true
    expect(text(state, 'Léa')).toBe('[Sam propose :] reprendre les 60 € de novembre, et toujours pareil. Toi 21 €, Sam 39 €. D’accord ?')
  })

  it('dit le manque quand tout est rangé mais que le mois coûte plus', () => {
    const state = budgetState()
    state.to_finish = { ...state.to_finish!, state: 'negative', amount: euros(-4_200), per_day: null }
    expect(text(state)).toBe('[Tout est rangé.] Il manque 42 € pour finir novembre.')
  })

  it('n’écrit aucun montant quand le bloc n’en a pas', () => {
    const state = budgetState()
    state.to_finish = { ...state.to_finish!, state: 'no_balance_yet', amount: null, per_day: null }
    expect(text(state)).toBe('[Tout est rangé.]')
  })

  it('n’a rien à dire avant que le budget soit posé', () => {
    expect(bubblePhrase(budgetState({ bubble: null }), 'Sam')).toBeNull()
  })
})

describe('la tuile Budget (spec § 13)', () => {
  it.each<[BudgetState['tile'], string]>([
    [{ state: 'not_set' }, 'À régler ensemble'],
    [{ state: 'paused' }, 'En pause'],
    [{ state: 'bank_access', reason: 'renew' }, 'Banque à renouveler'],
    [{ state: 'bank_access', reason: 'stopped' }, 'Banque à renouveler'],
    [{ state: 'share_to_confirm', reason: 'share' }, 'Ta part à confirmer'],
    [{ state: 'share_to_confirm', reason: 'change' }, 'Un changement à voir'],
    [{ state: 'monthly_review', month: '2026-11' }, 'Le point de novembre'],
    [{ state: 'transfer_due', amount_cents: 69_100, late: false }, 'Ton virement : 691 €'],
    [{ state: 'to_sort', count: 4 }, '4 opérations à ranger'],
    [{ state: 'to_sort', count: 1 }, '1 opération à ranger'],
    [{ state: 'bank_stale' }, 'Banque pas à jour'],
    [{ state: 'not_started', starts_on: '2026-12-01' }, 'Commence le 1er décembre'],
    [{ state: 'not_started', starts_on: null }, 'Commence bientôt'],
    [{ state: 'remaining', remaining_cents: 29_900, month: '2026-11' }, '299 € pour finir novembre'],
    [{ state: 'remaining', remaining_cents: -4_200, month: '2026-11' }, 'Il manque 42 € pour novembre'],
    [{ state: 'remaining', remaining_cents: null, month: '2026-11' }, 'Novembre en cours'],
  ])('%j', (tile, expected) => {
    expect(plain(tilePhrase(tile))).toBe(expected)
  })

  it('n’écrit aucun chiffre quand la lecture date ou que le budget n’a pas commencé', () => {
    expect(tilePhrase({ state: 'bank_stale' })).not.toMatch(/\d/)
    expect(tilePhrase({ state: 'not_started', starts_on: '2026-12-01' })).not.toMatch(/€/)
  })
})
