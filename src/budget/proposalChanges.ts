import type { LeftoverRule } from '../api/ressources/budget-leftover'
import type { Proposal, ProposedChange } from '../api/ressources/budget-proposals'
import type { Charge, ShareRule } from '../api/ressources/budget-setup'
import { budget as texts, type Phrase } from '../textes/budget'
import { point } from '../textes/budget-point'
import { budgetSettings } from '../textes/budget-settings'
import { budgetSetup } from '../textes/budget-setup'
import { formatAmount } from './amount'
import { formatMonth } from './calendar'

// Ce que change une proposition de budget (B11), pour la bulle de celui qui y répond (§ 10 et § 12.1). L'API y écrit une charge telle
// qu'elle la garde (`private.budget_charge_en_json` : son nom, son montant en centimes, sa période), sans type : ce module la lit sans
// s'y fier, et un changement qu'il ne sait pas lire se dit quand même.

const catchUpList = new Intl.ListFormat('fr', { type: 'conjunction' })

type Period = Charge['period']
type Raw = ProposedChange['before']

interface Cost {
  cents: number
  period: Period
}

export interface ProposedCharge {
  label: string
  cost: Cost | null
}

const isPeriod = (value: unknown): value is Period => value === 'month' || value === 'quarter' || value === 'year'
export const isShareRule = (value: unknown): value is ShareRule => value === 'income' || value === 'half' || value === 'custom'

/** La charge d'un changement ; sans nom, illisible (`null`). */
export function chargeOf(raw: Raw | undefined): ProposedCharge | null {
  if (typeof raw?.label !== 'string' || raw.label === '') return null
  const { amount_cents: cents, period } = raw
  return { label: raw.label, cost: typeof cents === 'number' && isPeriod(period) ? { cents, period } : null }
}

/** « 65 € », ou « 90 € par trimestre » ; `withPeriod` dit aussi « par mois », quand l'autre montant comparé a une autre période. */
export const formatCost = ({ cents, period }: Cost, withPeriod = period !== 'month') =>
  withPeriod ? `${formatAmount(cents)} ${budgetSetup.summary.per[period]}` : formatAmount(cents)

/** La proposition de l'autre, lue en entier : un changement du budget (B11), ou de la règle du reste (avec celle qu'elle remplacerait). */
export type ProposalDetail = { kind: 'budget'; proposal: Proposal } | { kind: 'leftover_rule'; rule: LeftoverRule; current: LeftoverRule }

export function proposalDetailPhrase(detail: ProposalDetail, author: string): Phrase {
  if (detail.kind === 'budget') return budgetProposalPhrase(detail.proposal, author)
  const choices = budgetSettings.leftover.choices
  return texts.bubble.leftoverRuleChange(author, choices[detail.rule], choices[detail.current])
}

/**
 * Chaque changement, puis les virements que la proposition donnerait, le mien d'abord. « Verser plus » (le point du mois) se dit comme
 * sur l'écran du point. Le lecteur n'est jamais l'auteur : toute autre place est la sienne.
 */
function budgetProposalPhrase(proposal: Proposal, author: string): Phrase {
  const mine = (seatId: string) => seatId !== proposal.author_seat_id
  const shortfall = proposal.changes.find((change) => change.type === 'shortfall')
  if (proposal.kind === 'review' && proposal.changes.length === 1 && shortfall?.amount_cents != null && shortfall.month != null) {
    const shares = [...(shortfall.shares ?? [])]
      .sort((a, b) => Number(mine(b.seat_id)) - Number(mine(a.seat_id)))
      .map((share) => `${mine(share.seat_id) ? texts.you : author} ${formatAmount(share.amount_cents)}`)
    return point.bubble.payMoreProposal(author, formatAmount(shortfall.amount_cents), formatMonth(shortfall.month), shares.length === 0 ? null : shares.join(', '))
  }
  const transfers = [...proposal.new_transfers]
    .sort((a, b) => Number(mine(b.seat_id)) - Number(mine(a.seat_id)))
    .map((transfer) => `${mine(transfer.seat_id) ? texts.bubble.change.you : author} ${formatAmount(transfer.amount.amount_cents)}`)
  return texts.bubble.planChangeDetail(
    author,
    proposal.changes.map((change) => changeSentence(change, author, mine)),
    formatMonth(proposal.effective_month.slice(0, 7)),
    transfers.length === 0 ? null : transfers.join(', '),
    catchUpSentence(proposal),
  )
}

/** Le rattrapage que comprennent les virements proposés, le mois où ils commencent : sans lui, leur montant gonflé ne s'expliquerait pas. */
export function catchUpSentence(proposal: Proposal): string | null {
  const [first, ...others] = proposal.new_shortfalls
  if (first === undefined) return null
  const said = texts.bubble.change
  const parts = [
    said.catchUpFirst(formatAmount(first.amount.amount_cents), first.label),
    ...others.map(({ amount, label }) => said.catchUpOther(formatAmount(amount.amount_cents), label)),
  ]
  return said.catchUp(formatMonth(proposal.effective_month.slice(0, 7)), catchUpList.format(parts))
}

function changeSentence(change: ProposedChange, author: string, mine: (seatId: string) => boolean): string {
  const said = texts.bubble.change
  switch (change.type) {
    case 'charge_changed':
      return chargeChanged(chargeOf(change.before), chargeOf(change.after)) ?? said.unreadable
    case 'charge_added': {
      const charge = chargeOf(change.charge)
      return charge ? said.added(charge.label, charge.cost && formatCost(charge.cost)) : said.unreadable
    }
    case 'charge_removed': {
      const charge = chargeOf(change.charge)
      return charge ? said.removed(charge.label) : said.unreadable
    }
    case 'income': {
      if (change.seat_id == null || change.after_cents == null) return said.unreadable
      const before = change.before_cents == null ? null : formatAmount(change.before_cents)
      return mine(change.seat_id) ? said.myIncome(formatAmount(change.after_cents), before) : said.income(author, formatAmount(change.after_cents), before)
    }
    case 'share_rule': {
      const after = change.after?.rule
      const before = change.before?.rule
      if (!isShareRule(after)) return said.unreadable
      return said.shareRule(budgetSetup.share.rules[after], isShareRule(before) ? budgetSetup.share.rules[before] : null)
    }
    case 'shortfall':
      return change.amount_cents == null || change.month == null ? said.unreadable : said.shortfall(formatAmount(change.amount_cents), formatMonth(change.month))
  }
}

function chargeChanged(before: ProposedCharge | null, after: ProposedCharge | null): string | null {
  if (before === null || after === null) return null
  const said = texts.bubble.change
  const [was, will] = [before.cost, after.cost]
  const costs = was && will && (was.cents !== will.cents || was.period !== will.period) ? comparedCosts(was, will) : null
  if (before.label !== after.label) return said.renamed(before.label, after.label, costs)
  return costs === null ? said.chargeOther(after.label) : said.charge(after.label, costs)
}

function comparedCosts(before: Cost, after: Cost): string {
  const withPeriod = before.period !== 'month' || after.period !== 'month'
  return texts.bubble.change.costs(formatCost(after, withPeriod), formatCost(before, withPeriod))
}

/**
 * Ce que disait ma proposition refusée, quand c'est un seul changement (§ 12.1) : mon revenu (« ton revenu à 2 800 € »), la règle de
 * partage (« le partage « Moitié-moitié » »), une charge (« la charge « Électricité » à 65 € ») ou « Verser plus » (« les 240 € de
 * plus de février »). Son lecteur en est l'auteur : un revenu proposé ne peut être que le sien.
 */
export function refusedChange(proposal: Proposal): string | null {
  const said = budgetSettings.proposal
  const [change, ...others] = proposal.changes
  if (change === undefined || others.length > 0) return null
  switch (change.type) {
    case 'share_rule': {
      const rule = change.after?.rule
      return isShareRule(rule) ? said.shareRule(budgetSetup.share.rules[rule]) : null
    }
    case 'income':
      return change.seat_id === proposal.author_seat_id && typeof change.after_cents === 'number' ? said.myIncome(formatAmount(change.after_cents)) : null
    case 'charge_changed': {
      const charge = chargeOf(change.after)
      return charge && said.charge(charge.label, charge.cost && formatCost(charge.cost))
    }
    case 'charge_added': {
      const charge = chargeOf(change.charge)
      return charge && said.newCharge(charge.label)
    }
    case 'charge_removed': {
      const charge = chargeOf(change.charge)
      return charge && said.removedCharge(charge.label)
    }
    case 'shortfall':
      return change.amount_cents == null || change.month == null ? null : said.payMore(formatAmount(change.amount_cents), formatMonth(change.month))
  }
}
