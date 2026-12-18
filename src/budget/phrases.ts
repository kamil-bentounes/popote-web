import { isJointConnected, type BudgetState, type BudgetTransfer } from '../api/ressources/budget'
import type { LeftoverChoice } from '../api/ressources/budget-leftover'
import { budget as texts, type Phrase } from '../textes/budget'
import { point } from '../textes/budget-point'
import { budgetSettings } from '../textes/budget-settings'
import { formatAmount } from './amount'
import { formatFirstDay, formatMonth, formatMonths, formatReadAt, parisHour } from './calendar'
import { proposalDetailPhrase, type ProposalDetail } from './proposalChanges'

// L'API choisit la situation de la bulle et l'état de la tuile (B1) ; ici, on ne fait que les écrire. Aucun tri, aucun calcul.

export const nameOf = (person: { first_name: string | null } | null | undefined): string => person?.first_name ?? texts.partnerWithoutName

/** « 299 € » ou, pour un manque, « 42 € » : le signe est dit par la phrase (« Il manque »), pas par un « - ». */
const unsigned = (cents: number) => formatAmount(Math.abs(cents))

/**
 * `proposal` : la proposition que la bulle attend, lue en entier (`usePendingProposal`) ; sans elle, la bulle n'en dit que l'auteur.
 * `refused` : ce que l'autre a refusé dans ma proposition (`useRefusedChange`) ; sans lui, la bulle dit seulement qui a dit non.
 * `resting` : Popote se repose (`usePopoteResting`) ; la bulle n'invite pas à lui dire ses dépenses.
 */
export function bubblePhrase(
  state: BudgetState,
  myName: string | null,
  proposal?: ProposalDetail,
  refused: string | null = null,
  resting = false,
): Phrase | null {
  const bubble = state.bubble
  if (bubble === null) return null
  const partner = nameOf(state.partner)
  const amount = bubble.amount === null ? '' : formatAmount(bubble.amount.amount_cents)
  switch (bubble.situation) {
    case 'paused':
      return texts.bubble.paused
    case 'bank_access_expiring':
      return texts.bubble.bankAccessExpiring(bubble.days ?? 0)
    case 'bank_access_stopped':
      return texts.bubble.bankAccessStopped
    case 'share_to_confirm': {
      const share = state.my_share?.amount
      return texts.bubble.shareToConfirm(partner, share ? formatAmount(share.amount_cents) : null)
    }
    case 'plan_change_to_answer':
      return proposalPhrase(state, proposal)
    case 'proposal_refused':
      return budgetSettings.proposal.refused(partner, refused)
    case 'month_review':
      // Le point validé, il ne reste que le choix du reste (§ 10) : la question revient, le point est fait.
      if (state.review.reason === 'leftover' && state.leftover.amount !== null)
        return { strong: point.leftover.question(formatAmount(state.leftover.amount.amount_cents)) }
      return texts.bubble.monthReview(formatMonth(bubble.month ?? state.month))
    case 'transfer_due':
      // Le virement d'un mois passé reste dû (§ 4), comme, dès le jour de préparation, celui en retard du mois qui finit : la bulle
      // dit son mois, que « Nouveau mois » tairait.
      if (bubble.month !== null && (bubble.month < state.month || (bubble.late && state.transfers_focus === 'next')))
        return texts.bubble.transferLate(formatMonth(bubble.month), amount)
      if (bubble.other_already_paid) return texts.bubble.transferOtherPaid(myName, amount)
      if (bubble.since === 'prepared' && !bubble.late) return texts.bubble.transferPrepared(formatMonth(bubble.month ?? state.month), amount)
      return texts.bubble.transferNewMonth(amount)
    case 'transfer_announced': {
      const mine = transferOf(state, bubble.month ?? state.month, true)
      // L'API donne à la bulle ce qui manque (rang 5 d'un virement reçu en partie) ; la ligne, ce qui est arrivé.
      if (mine?.state === 'partly_received') return texts.bubble.transferPartlyReceived(received(mine), expected(mine), amount)
      return isJointConnected(state.bank) ? texts.bubble.transferAnnounced : texts.bubble.transferAnnouncedWithoutBank
    }
    case 'transfer_received_other_pending': {
      const theirs = transferOf(state, bubble.month ?? state.month, false)
      if (theirs?.state === 'partly_received') return texts.bubble.transferReceivedOtherPartly(amount, partner, received(theirs), expected(theirs))
      return theirs?.state === 'announced'
        ? texts.bubble.transferReceivedOtherAnnounced(amount, partner)
        : texts.bubble.transferReceivedOtherPending(amount, partner)
    }
    case 'to_sort':
      return texts.bubble.toSort(bubble.count ?? 0)
    case 'bank_unreachable':
      return texts.bubble.bankUnreachable(figuresFrom(state))
    case 'all_sorted':
      return allSortedPhrase(state, resting)
  }
}

// « Hier soir » (§ 6) : une lecture de la veille à partir de 18 h, comme celle de 21 h.
const EVENING_HOUR = 18

function figuresFrom(state: BudgetState): string | null {
  const readAt = state.to_finish?.read_at
  if (readAt === null || readAt === undefined) return null
  const read = formatReadAt(readAt, state.today)
  const from = texts.bubble.figuresFrom
  if (read.day === 'today') return from.today(read.time)
  if (read.day === 'yesterday') return parisHour(readAt) >= EVENING_HOUR ? from.yesterdayEvening : from.yesterday(read.time)
  return from.on(read.day)
}

const transferOf = (state: BudgetState, month: string, mine: boolean) =>
  [...state.late_transfers, ...state.transfers, ...state.next_transfers].find((transfer) => transfer.person.is_me === mine && transfer.month === month)
const received = (transfer: BudgetTransfer) => formatAmount(transfer.received.amount_cents)
const expected = (transfer: BudgetTransfer) => formatAmount(transfer.amount.amount_cents)

function proposalPhrase(state: BudgetState, read: ProposalDetail | undefined): Phrase {
  const pending = state.pending_for_me.proposal
  const author = nameOf(pending?.author ?? state.partner)
  if (pending?.kind === 'leftover') return leftoverProposalPhrase(author, state.leftover) ?? texts.bubble.planChange(author)
  return read ? proposalDetailPhrase(read, author) : texts.bubble.planChange(author)
}

type Share = { person: { first_name: string | null; is_me: boolean }; amount: { amount_cents: number } }

/** Ce que l'autre propose pour le reste (§ 10), quand l'API le dit : la bulle du Budget et celle du point le disent pareil. */
export function leftoverProposalPhrase(
  author: string,
  leftover: { proposed_choice: LeftoverChoice | null; proposed_always: boolean | null; amount: { amount_cents: number } | null; months: readonly string[]; shares: readonly Share[] },
): Phrase | null {
  const { proposed_choice: choice, amount } = leftover
  if (choice === null || amount === null || leftover.months.length === 0) return null
  // Ma part d'abord : « Toi 21 €, Sam 39 € ». Au coussin, rien ne se partage.
  const shares = choice === 'cushion' ? [] : [...leftover.shares].sort((a, b) => Number(b.person.is_me) - Number(a.person.is_me))
  const written = shares.map((share) => `${share.person.is_me ? texts.you : nameOf(share.person)} ${formatAmount(share.amount.amount_cents)}`)
  return texts.bubble.leftoverProposal(
    author,
    choice,
    leftover.proposed_always === true,
    formatAmount(amount.amount_cents),
    formatMonths(leftover.months),
    written.length === 0 ? null : written.join(', '),
  )
}

function allSortedPhrase(state: BudgetState, resting: boolean): Phrase {
  const block = state.to_finish
  const month = formatMonth(state.month)
  const withBank = isJointConnected(state.bank)
  if (block?.mode !== 'finish' || block.amount === null) return withBank ? texts.bubble.allSorted : texts.bubble.withoutBank(resting)
  if (block.state === 'negative') {
    const amount = unsigned(block.amount.amount_cents)
    return withBank ? texts.bubble.allSortedShortfall(amount, month) : texts.bubble.withoutBankShortfall(amount, month, resting)
  }
  const amount = formatAmount(block.amount.amount_cents)
  return withBank ? texts.bubble.allSortedRemaining(amount, month) : texts.bubble.withoutBankRemaining(amount, month, resting)
}

export function tilePhrase(tile: BudgetState['tile']): string {
  switch (tile.state) {
    case 'not_set':
      return texts.tile.notSet
    case 'paused':
      return texts.tile.paused
    case 'bank_access':
      return texts.tile.bankAccess
    case 'share_to_confirm':
      return tile.reason === 'share' ? texts.tile.shareToConfirm : texts.tile.changeToSee
    case 'monthly_review':
      return texts.tile.monthlyReview(formatMonth(tile.month))
    case 'transfer_due':
      return texts.tile.transferDue(formatAmount(tile.amount_cents))
    case 'to_sort':
      return texts.tile.toSort(tile.count)
    case 'bank_stale':
      return texts.tile.bankStale
    case 'not_started':
      return tile.starts_on === null ? texts.tile.notStartedSoon : texts.tile.notStarted(formatFirstDay(tile.starts_on))
    case 'remaining': {
      const month = formatMonth(tile.month)
      if (tile.remaining_cents === null) return texts.tile.monthUnderway(month)
      if (tile.remaining_cents < 0) return texts.tile.shortfall(unsigned(tile.remaining_cents), month)
      return texts.tile.remaining(formatAmount(tile.remaining_cents), month)
    }
  }
}
