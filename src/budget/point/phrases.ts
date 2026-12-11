import type { LeftoverChoice, MonthReview, ReviewShare, ShortfallChoice } from '../../api/ressources/budget-point'
import { budget as budgetTexts, type Phrase } from '../../textes/budget'
import { point as texts } from '../../textes/budget-point'
import { formatAmount } from '../amount'
import { dayOfMonth, formatMonth, formatMonths } from '../calendar'
import { nameOf } from '../phrases'

// Le point ne calcule rien : chaque montant, chaque part et chaque mois viennent de l'API (B10) ; ici, on ne fait que les écrire.

const amountOf = (share: { amount: { amount_cents: number } }) => formatAmount(share.amount.amount_cents)
const nameOrYou = (person: ReviewShare['person']) => (person.is_me ? (person.first_name ?? budgetTexts.you) : nameOf(person))
/** Ma part d'abord : « Toi 21 €, Sam 39 € ». */
const meFirst = (shares: readonly ReviewShare[]) => [...shares].sort((a, b) => Number(b.person.is_me) - Number(a.person.is_me))
const proposalShares = (shares: readonly ReviewShare[]) =>
  meFirst(shares)
    .map((share) => `${share.person.is_me ? budgetTexts.you : nameOf(share.person)} ${amountOf(share)}`)
    .join(', ')

/** Une question est ouverte : un reste ou un manque sans réponse, ou une proposition qui attend l'autre. */
export const isOpen = (review: MonthReview) =>
  [review.leftover?.state, review.shortfall?.state].some((state) => state === 'to_decide' || state === 'proposed')

/** La proposition de l'autre, à laquelle je réponds. */
export function receivedProposal(review: MonthReview) {
  const { leftover, shortfall } = review
  if (leftover?.proposal && !leftover.proposal.author.is_me) return leftover.proposal
  if (shortfall?.proposal && !shortfall.proposal.author.is_me) return shortfall.proposal
  return null
}

export const myProposal = (review: MonthReview) => review.leftover?.proposal?.author.is_me === true || review.shortfall?.proposal?.author.is_me === true

/** Ce que dit la bulle du point, de la plus pressante à la plus calme. */
export function bubblePhrase(review: MonthReview): Phrase {
  const { leftover, shortfall } = review
  const month = formatMonth(review.month)
  if (leftover?.proposal && !leftover.proposal.author.is_me) {
    const choice = leftover.proposal.choice
    const shares = choice === 'take' ? leftover.take : choice === 'deduct' ? leftover.deduct : []
    return budgetTexts.bubble.leftoverProposal(
      nameOf(leftover.proposal.author),
      choice,
      formatAmount(leftover.amount.amount_cents),
      formatMonths(leftover.months),
      shares.length === 0 ? null : proposalShares(shares),
    )
  }
  if (shortfall?.proposal && !shortfall.proposal.author.is_me) {
    return texts.bubble.payMoreProposal(nameOf(shortfall.proposal.author), formatAmount(shortfall.amount.amount_cents), month, proposalShares(shortfall.pay_more))
  }
  if (myProposal(review)) return texts.bubble.proposed(nameOf(review.partner))
  if (leftover?.refused_by && !leftover.refused_by.is_me) {
    return texts.bubble.refused(nameOf(leftover.refused_by), formatAmount(leftover.amount.amount_cents), formatMonths(leftover.months))
  }
  if (shortfall?.refused_by && !shortfall.refused_by.is_me) {
    return texts.bubble.refused(nameOf(shortfall.refused_by), formatAmount(shortfall.amount.amount_cents), month)
  }
  if (review.state === 'done' && !isOpen(review)) {
    return texts.bubble.done(month, formatMonth(review.next_transfer.month), dayOfMonth(review.next_transfer.prepared_on))
  }
  if (leftover?.by_rule && leftover.choice !== null) {
    const amount = formatAmount(leftover.amount.amount_cents)
    if (leftover.choice === 'deduct') return texts.bubble.rule.deduct(month, amount, formatMonth(leftover.deduct_month))
    return texts.bubble.rule[leftover.choice](month, amount)
  }
  const amount = formatAmount(review.amount.amount_cents)
  if (review.outcome === 'shortfall') return texts.bubble.shortfall(month, amount)
  if (review.outcome === 'even') return texts.bubble.even(month)
  return texts.bubble.leftover(month, amount)
}

/** L'effet d'une réponse au reste, sous la question (§ 10, le tableau « Popote dit »). */
export function leftoverPhrase(review: MonthReview, choice: LeftoverChoice): Phrase {
  const leftover = review.leftover!
  if (choice === 'cushion') return texts.leftover.cushionSaid
  if (choice === 'take') return texts.leftover.takeSaid(leftover.take.map((share) => texts.leftover.takeShare(nameOrYou(share.person), amountOf(share))).join(', '))
  const shares = meFirst(leftover.deduct).map((share) => texts.leftover.deductShare(amountOf(share), share.person.is_me ? null : nameOf(share.person)))
  return texts.leftover.deductSaid(shares.join(', '), formatMonth(leftover.deduct_month))
}

export function shortfallPhrase(review: MonthReview, choice: ShortfallChoice): Phrase {
  const shortfall = review.shortfall!
  if (choice === 'cover_from_cushion') return texts.shortfall.coverSaid
  const shares = meFirst(shortfall.pay_more).map((share) => texts.shortfall.payMoreShare(amountOf(share), share.person.is_me ? null : nameOf(share.person)))
  return texts.shortfall.payMoreSaid(shares.join(', '), formatMonth(shortfall.pay_more_month))
}
