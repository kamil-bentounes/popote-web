import type { LeftoverChoice, LeftoverQuestion, LeftoverRule } from '../../api/ressources/budget-leftover'
import type { MonthReview, ShortfallChoice } from '../../api/ressources/budget-point'
import type { components } from '../../api/schema'
import { budget as budgetTexts, type Phrase } from '../../textes/budget'
import { point as texts } from '../../textes/budget-point'
import { formatAmount } from '../amount'
import { dayOfMonth, formatMonth, formatMonths, nextMonth } from '../calendar'
import { leftoverProposalPhrase, nameOf } from '../phrases'

// Le point ne calcule rien : chaque montant, chaque part et chaque mois viennent de l'API (B10) ; ici, on ne fait que les écrire.

type Share = { person: components['schemas']['PersonneNommee']; amount: components['schemas']['Montant'] }

/** Ce que lit l'écran : le point du mois, la question du reste du foyer et sa règle, l'autre membre et le prochain virement préparé. */
export interface PointView {
  review: MonthReview
  /** La question du reste ouverte, ou décidée et encore lisible ; nulle quand rien n'attend (ou que le coussin l'a prise). */
  question: LeftoverQuestion | null
  rule: LeftoverRule
  partner: string
  nextPrepareOn: string
}

const amountOf = (share: Share) => formatAmount(share.amount.amount_cents)
const nameOrYou = (person: Share['person']) => (person.is_me ? (person.first_name ?? budgetTexts.you) : nameOf(person))
/** Ma part d'abord : « Toi 21 €, Sam 39 € ». */
const meFirst = (shares: readonly Share[]) => [...shares].sort((a, b) => Number(b.person.is_me) - Number(a.person.is_me))
const proposalShares = (shares: readonly Share[]) =>
  meFirst(shares)
    .map((share) => `${share.person.is_me ? budgetTexts.you : nameOf(share.person)} ${amountOf(share)}`)
    .join(', ')

/** La question du reste attend une réponse, ou l'accord de l'autre : la somme reste mise de côté. */
export const isWaiting = (question: LeftoverQuestion | null): question is LeftoverQuestion => question !== null && question.state !== 'decided'

/** La proposition de l'autre, à laquelle je réponds : son identifiant. */
export function receivedProposal({ review, question }: PointView): string | null {
  if (question?.state === 'proposed' && question.proposer?.is_me === false && question.proposal_id !== null) return question.proposal_id
  const decision = review.decision
  if (decision?.proposal_state === 'open' && decision.decided_by?.is_me === false && decision.proposal_id !== null) return decision.proposal_id
  return null
}

export const myProposal = ({ review, question }: PointView) =>
  (question?.state === 'proposed' && question.proposer?.is_me === true) || (review.decision?.proposal_state === 'open' && review.decision.decided_by?.is_me === true)

/** « Verser plus » s'il se partage, « Prendre sur le coussin » s'il couvre le manque : l'API dit lesquels. */
export function shortfallChoices(review: MonthReview): ShortfallChoice[] {
  const choices: ShortfallChoice[] = []
  if (review.choices.pay_more !== null) choices.push('pay_more')
  if (review.choices.cover_from_cushion) choices.push('cover_from_cushion')
  return choices
}

/** Un manque à décider : l'API propose au moins un choix. Sans choix possible, le point se valide et le manque reste affiché. */
export const needsShortfallChoice = (review: MonthReview) => review.shortfall.amount_cents > 0 && shortfallChoices(review).length > 0

/** Un virement du mois n'est pas arrivé : le point l'attend, rien ne s'y décide ni ne s'y valide (`409 virement_manquant`). */
export const waitsForTransfers = (review: MonthReview) => review.state === 'due' && review.missing_transfers.length > 0

function missingTransfersPhrase(month: string, missing: MonthReview['missing_transfers']): Phrase | null {
  const mine = missing.find((transfer) => transfer.person.is_me)
  const theirs = missing.find((transfer) => !transfer.person.is_me)
  if (mine && theirs) return texts.bubble.waitsForBothTransfers(month, amountOf(mine), nameOf(theirs.person), amountOf(theirs))
  if (mine) return texts.bubble.waitsForTransfer(month, null, amountOf(mine))
  if (theirs) return texts.bubble.waitsForTransfer(month, nameOf(theirs.person), amountOf(theirs))
  return null
}

/** Au-delà d'un million d'euros, l'API ne rend aucune part : seul le coussin reste. */
export const leftoverChoices = (question: LeftoverQuestion): LeftoverChoice[] => (question.shares.length === 0 ? ['cushion'] : ['take', 'cushion', 'deduct'])

/** Ce que dit la bulle du point, de la plus pressante à la plus calme. */
export function bubblePhrase(view: PointView): Phrase {
  const { review, question, partner } = view
  const month = formatMonth(review.month)
  const decision = review.decision
  if (question?.state === 'proposed' && question.proposer?.is_me === false) {
    const author = nameOf(question.proposer)
    return leftoverProposalPhrase(author, question) ?? budgetTexts.bubble.planChange(author)
  }
  if (decision?.proposal_state === 'open' && decision.decided_by?.is_me === false) {
    const payMore = review.choices.pay_more
    return texts.bubble.payMoreProposal(nameOf(decision.decided_by), formatAmount(decision.amount.amount_cents), month, payMore && proposalShares(payMore.shares))
  }
  if (review.state === 'due') {
    const waiting = missingTransfersPhrase(month, review.missing_transfers)
    if (waiting !== null) return waiting
    if (review.shortfall.amount_cents > 0) return texts.bubble.shortfall(month, formatAmount(review.shortfall.amount_cents))
    if (review.leftover.amount_cents > 0) return texts.bubble.leftover(month, formatAmount(review.leftover.amount_cents))
    return texts.bubble.even(month)
  }
  if (myProposal(view)) return texts.bubble.proposed(partner)
  if (question?.state === 'to_decide' && question.last_refusal?.by.is_me === false) {
    return texts.bubble.refused(nameOf(question.last_refusal.by), formatAmount(question.amount.amount_cents), formatMonths(question.months))
  }
  if (decision?.proposal_state === 'refused' && decision.decided_by?.is_me === true) {
    return texts.bubble.refused(partner, formatAmount(decision.amount.amount_cents), month)
  }
  if (question?.state === 'to_decide' && review.leftover.amount_cents > 0) return texts.bubble.leftover(month, formatAmount(review.leftover.amount_cents))
  if (question?.state === 'decided' && question.choice !== null && question.months.includes(review.month)) {
    const amount = formatAmount(question.amount.amount_cents)
    const effective = formatMonth(question.effective_month ?? question.deduct_month)
    if (question.by_rule) return question.choice === 'deduct' ? texts.bubble.rule.deduct(month, amount, effective) : texts.bubble.rule[question.choice](month, amount)
    // Décidé à deux (une proposition acceptée) : le mois rangé rappelle ce qui a été décidé. Gardé au coussin, le reste ne se lit plus.
    if (question.choice === 'take') return texts.bubble.taken(month, proposalShares(question.shares))
    if (question.choice === 'deduct') return texts.bubble.deducted(month, amount, effective)
  }
  if (decision?.choice === 'cover_from_cushion') return texts.bubble.covered(month, formatAmount(decision.amount.amount_cents))
  if (decision?.proposal_state === 'accepted' && decision.effective_month !== null) {
    return texts.bubble.paidMore(month, formatAmount(decision.amount.amount_cents), formatMonth(decision.effective_month))
  }
  // « Toujours pareil » au coussin : le reste y est allé à la validation, sans question à lire.
  if (question === null && view.rule === 'cushion' && review.leftover.amount_cents > 0) return texts.bubble.rule.cushion(month, formatAmount(review.leftover.amount_cents))
  return texts.bubble.done(month, formatMonth(nextMonth(view.nextPrepareOn.slice(0, 7))), dayOfMonth(view.nextPrepareOn))
}

/** L'effet d'une réponse au reste, sous la question (§ 10, le tableau « Popote dit »). */
export function leftoverPhrase(question: LeftoverQuestion, choice: LeftoverChoice): Phrase {
  if (choice === 'cushion') return texts.leftover.cushionSaid
  if (choice === 'take') return texts.leftover.takeSaid(question.shares.map((share) => texts.leftover.takeShare(nameOrYou(share.person), amountOf(share))).join(', '))
  const shares = meFirst(question.shares).map((share) => texts.leftover.deductShare(amountOf(share), share.person.is_me ? null : nameOf(share.person)))
  return texts.leftover.deductSaid(shares.join(', '), formatMonth(question.deduct_month))
}

export function shortfallPhrase(review: MonthReview, choice: ShortfallChoice): Phrase {
  if (choice === 'cover_from_cushion') return texts.shortfall.coverSaid
  // « Verser plus » n'est proposé qu'avec ses parts (`shortfallChoices`).
  const payMore = review.choices.pay_more!
  const shares = meFirst(payMore.shares).map((share) => texts.shortfall.payMoreShare(amountOf(share), share.person.is_me ? null : nameOf(share.person)))
  return texts.shortfall.payMoreSaid(shares.join(', '), formatMonth(payMore.target_month))
}
