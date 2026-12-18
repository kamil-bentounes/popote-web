import { describe, expect, it } from 'vitest'
import type { BudgetState } from '../api/ressources/budget'
import type { Proposal, ProposedChange } from '../api/ressources/budget-proposals'
import { bubble, budgetState, charge, euros, LEA_SEAT, SAM_SEAT, transfer } from '../test/budget'
import { chargeJson, proposal } from '../test/budget-settings'
import { bubblePhrase, tilePhrase } from './phrases'
import { refusedChange, type ProposalDetail } from './proposalChanges'

// Les montants portent des espaces insécables (« 299 € ») : les attentes s'écrivent avec des espaces simples.
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ')

// La phrase entière, le gras entre crochets.
const text = (state: BudgetState, me = 'Sam', detail?: ProposalDetail) => {
  const phrase = bubblePhrase(state, me, detail)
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
    ['9, rien', {}, '[Tout est rangé.] 299 € pour finir novembre.'],
    ['en pause', { bubble: bubble({ situation: 'paused' }) }, '[Le budget est en pause.] Il reprend quand vous serez deux.'],
  ])('%s', (_case, overrides, expected) => {
    expect(text(budgetState(overrides))).toBe(expected)
  })

  // La phrase dit de quand datent les chiffres : la lecture que la pastille « Lu à » montre, jamais un « hier soir » écrit d'avance.
  it.each<[string, string | null, string]>([
    ['lus hier soir (spec § 6)', '2026-11-12T20:00:00Z', '[Ta banque ne répond pas.] Tes chiffres datent d’hier soir. Je réessaie cette nuit.'],
    ['lus hier matin', '2026-11-12T08:35:00Z', '[Ta banque ne répond pas.] Tes chiffres datent d’hier, 9 h 35. Je réessaie cette nuit.'],
    ['lus ce matin', '2026-11-13T08:35:00Z', '[Ta banque ne répond pas.] Tes chiffres datent de 9 h 35. Je réessaie cette nuit.'],
    ['lus plus tôt', '2026-11-01T20:00:00Z', '[Ta banque ne répond pas.] Tes chiffres datent du 1er nov. Je réessaie cette nuit.'],
    ['jamais lus', null, '[Ta banque ne répond pas.] Je réessaie cette nuit.'],
  ])('8, la banque muette, chiffres %s', (_case, readAt, expected) => {
    const state = budgetState({ bubble: bubble({ situation: 'bank_unreachable' }) })
    expect(text({ ...state, to_finish: state.to_finish && { ...state.to_finish, read_at: readAt } })).toBe(expected)
  })

  it('le point validé, la question du reste qui revient se pose, pas le point (§ 10)', () => {
    const state = budgetState({
      bubble: bubble({ situation: 'month_review', month: '2027-01', months: 1 }),
      review: { month: '2027-01', state: 'due', defaulted: false, reason: 'leftover', figures_read_at: null },
      leftover: { ...budgetState().leftover, state: 'to_decide', months: ['2027-01'], amount: euros(12_600) },
    })
    expect(text(state)).toBe('[Les 126 € qui restent ?]')
  })

  it('dit « Bonjour » à celle qui doit verser quand l’autre a déjà versé', () => {
    const state = budgetState({ bubble: bubble({ situation: 'transfer_due', amount: euros(37_200), month: '2026-12', since: 'month_start', other_already_paid: true }) })
    expect(text(state, 'Léa')).toBe('[Bonjour Léa !] À toi : 372 € à verser.')
  })

  describe('un virement reçu en partie (§ 7) : ce qui est arrivé et ce qui manque, jamais « pas encore versé »', () => {
    const lea = { first_name: 'Léa', is_me: false, color_slot: 2 as const }
    const partly = { state: 'partly_received' as const, amount: euros(131_499), received: euros(130_000), received_on: null }

    it('chez celle qui l’a annoncé : la bulle dit la somme reçue et le manque, au lieu de « Je regarde ce soir »', () => {
      const state = budgetState({
        bubble: bubble({ situation: 'transfer_announced', amount: euros(1_499), month: '2026-11' }),
        transfers: [transfer({ ...partly, person: { ...lea, is_me: true }, announced_at: '2026-11-01T09:00:00Z', announced_source: 'declared' }), transfer({ person: { first_name: 'Sam', is_me: false, color_slot: 1 } })],
      })
      expect(text(state, 'Léa')).toBe('[1 300 € reçus sur 1 314,99 €.] Il manque 14,99 €.')
    })

    it('chez l’autre : son virement est arrivé en partie, annoncé ou non', () => {
      for (const announcedAt of [null, '2026-11-01T09:00:00Z']) {
        const state = budgetState({
          bubble: bubble({ situation: 'transfer_received_other_pending', amount: euros(88_100), month: '2026-11' }),
          transfers: [transfer({ amount: euros(88_100), received: euros(88_100) }), transfer({ ...partly, person: lea, announced_at: announcedAt })],
        })
        expect(text(state)).toBe('[881 € bien reçus.] Léa a versé 1 300 € sur 1 314,99 €.')
      }
    })
  })

  it('dit un changement proposé par l’autre', () => {
    const state = budgetState({
      bubble: bubble({ situation: 'plan_change_to_answer' }),
      pending_for_me: { proposal: { id: '00000000-0000-4000-8000-0000000000b1', kind: 'plan', created_at: '2026-11-12T08:00:00Z', author: { first_name: 'Léa', is_me: false } }, advances_to_confirm: [] },
    })
    expect(text(state)).toBe('[Léa propose un changement.]')
  })

  describe('le refus de ma proposition, que je lis dans ma bulle (§ 12.1)', () => {
    const refusedState = budgetState({ bubble: bubble({ situation: 'proposal_refused', proposal_id: proposal().id }), partner: { joined: true, first_name: 'Léa' } })
    const refused = (changes: ProposedChange[]) => {
      const phrase = bubblePhrase(refusedState, 'Sam', undefined, refusedChange(proposal({ state: 'refused', answered_at: '2026-11-14T08:00:00Z', changes }), 'Léa', null))
      return phrase && plain(`${phrase.before ?? ''}[${phrase.strong}]${phrase.after ?? ''}`)
    }

    it('dit qui a dit non, même avant de savoir à quoi', () => {
      expect(text(refusedState)).toBe('[Léa a dit non].')
    })

    it('dit ce que la proposition changeait : une charge, ou mon revenu', () => {
      const electricity = (cents: number) => chargeJson(charge({ amount: euros(cents) }))
      expect(refused([{ type: 'charge_changed', charge_id: charge().id, before: electricity(6_000), after: electricity(6_500) }])).toBe('[Léa a dit non] pour la charge « Électricité » à 65 €.')
      expect(refused([{ type: 'income', seat_id: SAM_SEAT, before_cents: 260_000, after_cents: 280_000 }])).toBe('[Léa a dit non] pour ton revenu à 2 800 €.')
    })
  })

  describe('ce que change la proposition de l’autre, lue en entier (§ 10 et § 12.1)', () => {
    // Léa lit la proposition de Sam : « toi », c'est elle.
    const proposedBySam = (kind: 'plan' | 'review' | 'leftover_rule' = 'plan') =>
      budgetState({
        bubble: bubble({ situation: 'plan_change_to_answer' }),
        pending_for_me: { proposal: { id: proposal().id, kind, created_at: '2026-12-01T08:00:00Z', author: { first_name: 'Sam', is_me: false } }, advances_to_confirm: [] },
      })
    const fromSam = (changes: ProposedChange[], overrides: Partial<Proposal> = {}, firstSeat: string | null = null): ProposalDetail => ({
      kind: 'budget',
      proposal: proposal({ i_am_author: false, author_seat_id: SAM_SEAT, author_name: 'Sam', changes, effective_month: '2027-01-01', ...overrides }),
      firstSeat,
    })
    const electricity = (cents: number, overrides: Parameters<typeof charge>[0] = {}) => chargeJson(charge({ amount: euros(cents), ...overrides }))
    const said = (changes: ProposedChange[]) => text(proposedBySam(), 'Léa', fromSam(changes))

    it('dit la charge changée et les virements qu’elle donnerait, le mien d’abord (§ 12.1, au mot près)', () => {
      const changes: ProposedChange[] = [{ type: 'charge_changed', charge_id: charge().id, before: electricity(6_317), after: electricity(6_500) }]
      expect(said(changes)).toBe('[Sam propose un changement.] Électricité : 65 € au lieu de 63,17 €. À partir de janvier : toi 357 €, Sam 714 €. D’accord ?')
    })

    it('dit le rattrapage que ses virements comprennent, charge par charge (le premier mois d’une charge posée en cours de cycle)', () => {
      const changes: ProposedChange[] = [{ type: 'charge_changed', charge_id: charge().id, before: electricity(6_000), after: electricity(6_500) }]
      const catchUps = [
        { charge_id: '00000000-0000-4000-8000-0000000000d7', label: 'Copropriété', amount: euros(16_000) },
        { charge_id: '00000000-0000-4000-8000-0000000000d8', label: 'Taxe foncière', amount: euros(4_050) },
      ]
      expect(text(proposedBySam(), 'Léa', fromSam(changes, { new_shortfalls: catchUps }))).toBe(
        '[Sam propose un changement.] Électricité : 65 € au lieu de 60 €. À partir de janvier : toi 357 €, Sam 714 €. En janvier, ils ' +
          'comprennent 160 € de rattrapage pour Copropriété et 40,50 € pour Taxe foncière. D’accord ?',
      )
    })

    it.each<[string, ProposedChange, string]>([
      [
        'un nom changé, et son montant',
        { type: 'charge_changed', before: electricity(3_199, { label: 'Box' }), after: electricity(3_250, { label: 'Internet' }) },
        'Box devient Internet, 32,50 € au lieu de 31,99 €.',
      ],
      ['un nom changé seul', { type: 'charge_changed', before: electricity(3_199, { label: 'Box' }), after: electricity(3_199, { label: 'Internet' }) }, 'Box devient Internet.'],
      ['une autre période', { type: 'charge_changed', before: electricity(2_000), after: electricity(24_000, { period: 'year' }) }, 'Électricité : 240 € par an au lieu de 20 € par mois.'],
      ['une charge changée sans nom ni montant changés', { type: 'charge_changed', before: electricity(6_000), after: electricity(6_000, { due_month: 3 }) }, 'Électricité change.'],
      ['une charge ajoutée', { type: 'charge_added', charge: electricity(1_349, { label: 'Netflix' }) }, 'Nouvelle charge : Netflix, 13,49 €.'],
      ['une charge par trimestre', { type: 'charge_added', charge: electricity(9_000, { label: 'Eau', period: 'quarter' }) }, 'Nouvelle charge : Eau, 90 € par trimestre.'],
      ['une charge retirée', { type: 'charge_removed', charge: electricity(1_349, { label: 'Netflix' }) }, 'Charge retirée : Netflix.'],
      ['mon revenu', { type: 'income', seat_id: LEA_SEAT, before_cents: 140_000, after_cents: 150_000 }, 'Ton revenu : 1 500 € au lieu de 1 400 €.'],
      ['le revenu de l’autre', { type: 'income', seat_id: SAM_SEAT, before_cents: 260_000, after_cents: 280_000 }, 'Revenu de Sam : 2 800 € au lieu de 2 600 €.'],
      ['un revenu dit pour la première fois', { type: 'income', seat_id: SAM_SEAT, before_cents: null, after_cents: 280_000 }, 'Revenu de Sam : 2 800 €.'],
      [
        'la règle de partage',
        { type: 'share_rule', before: { rule: 'income', custom_bps: null }, after: { rule: 'half', custom_bps: null } },
        'Partage : « Moitié-moitié » au lieu de « Selon les revenus ».',
      ],
    ])('dit %s', (_case, change, sentence) => {
      expect(said([change])).toBe(`[Sam propose un changement.] ${sentence} À partir de janvier : toi 357 €, Sam 714 €. D’accord ?`)
    })

    // « Autre » : `custom_bps` est la part de la première place, Sam ici ; la bulle dit la part de chacun, la mienne d'abord.
    it.each<[string, ProposedChange, string]>([
      [
        'des parts changées',
        { type: 'share_rule', before: { rule: 'custom', custom_bps: 6_300 }, after: { rule: 'custom', custom_bps: 6_500 } },
        'Partage : toi 35 %, Sam 65 % au lieu de toi 37 %, Sam 63 %.',
      ],
      [
        'des parts posées à la place d’une règle',
        { type: 'share_rule', before: { rule: 'income', custom_bps: null }, after: { rule: 'custom', custom_bps: 6_250 } },
        'Partage : toi 37,5 %, Sam 62,5 % au lieu de « Selon les revenus ».',
      ],
    ])('dit %s, en pour cent de chacun', (_case, change, sentence) => {
      expect(text(proposedBySam(), 'Léa', fromSam([change], {}, SAM_SEAT))).toBe(`[Sam propose un changement.] ${sentence} À partir de janvier : toi 357 €, Sam 714 €. D’accord ?`)
    })

    it('dit les parts de chacun quand la première place est la mienne', () => {
      const change: ProposedChange = { type: 'share_rule', before: { rule: 'custom', custom_bps: 3_700 }, after: { rule: 'custom', custom_bps: 3_500 } }
      expect(text(proposedBySam(), 'Léa', fromSam([change], {}, LEA_SEAT))).toContain('Partage : toi 35 %, Sam 65 % au lieu de toi 37 %, Sam 63 %.')
    })

    it('dit chaque changement, dans l’ordre de l’API, et élide le mois', () => {
      const changes: ProposedChange[] = [
        { type: 'charge_removed', charge: electricity(1_349, { label: 'Netflix' }) },
        { type: 'income', seat_id: SAM_SEAT, before_cents: 260_000, after_cents: 280_000 },
      ]
      expect(text(proposedBySam(), 'Léa', fromSam(changes, { effective_month: '2026-10-01' }))).toBe(
        '[Sam propose un changement.] Charge retirée : Netflix. Revenu de Sam : 2 800 € au lieu de 2 600 €. À partir d’octobre : toi 357 €, Sam 714 €. D’accord ?',
      )
    })

    it('sans virement à dire, se tait sur les virements', () => {
      const changes: ProposedChange[] = [{ type: 'charge_removed', charge: electricity(1_349, { label: 'Netflix' }) }]
      expect(text(proposedBySam(), 'Léa', fromSam(changes, { new_transfers: [] }))).toBe('[Sam propose un changement.] Charge retirée : Netflix. D’accord ?')
    })

    it('dit « Verser plus » comme le point : la somme, le mois et la part de chacun, la mienne d’abord', () => {
      const shortfall: ProposedChange = {
        type: 'shortfall',
        month: '2027-02',
        amount_cents: 24_000,
        shares: [
          { seat_id: SAM_SEAT, amount_cents: 14_400 },
          { seat_id: LEA_SEAT, amount_cents: 9_700 },
        ],
      }
      expect(text(proposedBySam('review'), 'Léa', fromSam([shortfall], { kind: 'review', new_transfers: [] }))).toBe(
        '[Sam propose :] verser les 240 € de plus de février. Toi 97 €, Sam 144 €. D’accord ?',
      )
    })

    it('dit la règle du reste proposée, et celle qu’elle remplacerait', () => {
      expect(text(proposedBySam('leftover_rule'), 'Léa', { kind: 'leftover_rule', rule: 'ask', current: 'deduct' })).toBe(
        '[Sam propose un changement.] Le reste du mois : « On nous le demande » au lieu de « Le déduire », à partir du prochain point. D’accord ?',
      )
    })

    it('avant de l’avoir lue, ne dit que son auteur', () => {
      expect(text(proposedBySam(), 'Léa')).toBe('[Sam propose un changement.]')
    })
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
    [{ state: 'not_set' }, 'À régler'],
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
