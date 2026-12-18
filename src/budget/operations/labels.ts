import type { Label, LabelChange, LabelKind, Operation, OperationList } from '../../api/ressources/budget-operations'
import type { HouseholdAdvance } from '../../api/ressources/budget-personal'
import type { Phrase } from '../../textes/budget'
import { advances } from '../../textes/budget-advances'
import { operations as texts } from '../../textes/budget-operations'
import { formatAmount } from '../amount'
import { formatMonth } from '../calendar'
import { inSentence } from '../words'

// Ce qui ne vaut que d'un sens (spec du monde Budget, § 8 et § 8.1) : un virement sortant ne compte jamais comme le virement de
// quelqu'un, ni un crédit comme un virement vers le joint. L'API filtre déjà ; l'écran ne se fie pas qu'à elle.
const DEBIT_ONLY: ReadonlySet<LabelKind> = new Set(['post', 'fixed', 'advance_refund', 'leftover_take', 'transfer_to_joint'])
const CREDIT_ONLY: ReadonlySet<LabelKind> = new Set(['transfer'])

/** Une opération ne montre que les étiquettes de son sens. */
export const fitsDirection = (kind: LabelKind, direction: Operation['direction']): boolean =>
  !(direction === 'debit' ? CREDIT_ONLY : DEBIT_ONLY).has(kind)

export const sameLabel = (first: Label, second: Label): boolean =>
  first.kind === second.kind && first.charge_id === second.charge_id && first.seat_id === second.seat_id

/** Une étiquette, en mots, celle du joint comme celle d'un compte perso. */
export function labelText(label: Label): string {
  switch (label.kind) {
    case 'post':
    case 'fixed':
      return label.charge_label ?? texts.label.unnamed
    case 'transfer':
      return label.seat_name === null ? texts.label.unnamed : texts.label.transferOf(label.seat_name)
    case 'advance_refund':
      return texts.label.advanceRefund
    case 'leftover_take':
      return texts.label.leftoverTake
    case 'not_shared':
      return texts.label.notShared
    case 'transfer_to_joint':
      return texts.label.transferToJoint
    case 'unplanned':
      return texts.label.unplanned
    case 'for_household':
      return texts.label.forHousehold
    case 'other':
      return texts.label.other
  }
}

/** Ce qu'une règle retenue range, dans « « burger express », c'est fast-food à emporter » : chaque sorte a sa tournure. */
function ruleOf(label: Label): string {
  switch (label.kind) {
    case 'post':
    case 'fixed':
      return texts.rule.charge(inSentence(labelText(label)))
    case 'transfer':
      return label.seat_name === null ? texts.rule.transfer : texts.rule.transferOf(label.seat_name)
    case 'advance_refund':
      return texts.rule.advanceRefund
    case 'leftover_take':
      return texts.rule.leftoverTake
    case 'not_shared':
      return texts.rule.notShared
    case 'transfer_to_joint':
      return texts.rule.transferToJoint
    case 'unplanned':
      return texts.rule.unplanned
    case 'for_household':
      return texts.rule.forHousehold
    case 'other':
      return texts.rule.other
  }
}

/** L'étiquette dans « Elle vient d'être rangée en … » : un poste ou une charge par son nom, les autres entre guillemets. */
export const labelAfterIn = (label: Label): string =>
  label.kind === 'post' || label.kind === 'fixed' ? labelText(label) : texts.labelAfterIn(labelText(label))

export const isEmpty = (list: OperationList) => list.household.length === 0 && list.personal.length === 0

export const toSay = (list: OperationList): number => [...list.household, ...list.personal].filter((one) => one.label === null).length

/**
 * Ce que Popote vient de dire : rien encore (« Regarde si j'ai bon », ou la question de la première opération qu'elle ne devine pas),
 * la question de l'opération qu'on touche ou dont on arrive, la règle qu'elle retient d'une correction, que tout a son étiquette, la
 * charge « à moi » qu'elle vient d'ajouter ou l'avance qu'elle vient de noter.
 */
export type Said =
  | { kind: 'look' }
  | { kind: 'question'; operationId: string }
  | { kind: 'understood'; pattern: string; label: Label }
  | { kind: 'ready' }
  | { kind: 'added'; name: string }
  | { kind: 'advanced'; advance: HouseholdAdvance['advance'] }

/** La règle qu'une correction a fait retenir, s'il y en a une. */
export const understood = ({ retained_rule: rule, operation }: LabelChange): Said | null =>
  rule === null || operation.label === null ? null : { kind: 'understood', pattern: rule.pattern, label: operation.label }

/** Une charge avancée qui passe aussi sur le joint ne se demande pas « pour quoi » : sa question est « Payée deux fois ? » (§ 9). */
const questionAbout = ({ bank_label: bankLabel, question }: Operation): Phrase =>
  question === 'double_payment' ? texts.bubble.paidTwice(bankLabel) : texts.bubble.question(bankLabel)

/**
 * « Regarde si j'ai bon » ne vaut que s'il reste une étiquette devinée à vérifier ; sinon Popote demande la première opération qu'elle
 * ne devine pas et que je peux dire (du joint, ou de mon compte perso).
 */
function nextPhrase(list: OperationList): Phrase {
  const all = [...list.household, ...list.personal]
  const toCheck = all.some((operation) => operation.label !== null && !operation.chosen)
  const unguessed = all.find((operation) => operation.label === null && (operation.scope === 'household' || operation.owner?.is_me === true))
  return toCheck || unguessed === undefined ? texts.bubble.look : questionAbout(unguessed)
}

const ANSWERS: ReadonlySet<Said['kind']> = new Set(['added', 'advanced', 'understood'])

export function bubblePhrase(list: OperationList, said: Said, jointConnected: boolean): Phrase {
  // La charge ajoutée, l'avance notée ou la règle retenue d'une opération déjà validée se disent même quand plus rien n'est à ranger :
  // c'est la réponse au geste qu'on vient de faire.
  if (!ANSWERS.has(said.kind) && isEmpty(list)) return jointConnected ? texts.bubble.nothing : texts.bubble.jointNotConnected
  switch (said.kind) {
    case 'look':
      return nextPhrase(list)
    case 'question': {
      // L'autre a pu la ranger entre-temps (un 412 relit la liste) : la bulle ne la demande plus.
      const asked = [...list.household, ...list.personal].find((operation) => operation.id === said.operationId)
      return asked?.label === null ? questionAbout(asked) : nextPhrase(list)
    }
    case 'understood':
      return texts.bubble.understood(said.pattern, ruleOf(said.label))
    case 'ready':
      return texts.bubble.ready
    case 'added':
      return texts.suggestion.added(said.name)
    case 'advanced': {
      const owed = formatAmount(said.advance.total.amount_cents)
      return said.advance.deduct_month === null ? advances.outcome.owed(owed) : advances.outcome.owedDeducted(owed, formatMonth(said.advance.deduct_month))
    }
  }
}

/** « Je l'ajoute à tes charges ? » ne se pose que pour un débit « Pas prévu » de mon compte, encore à ranger (§ 8.1) : l'API refuserait les autres. */
export const asksToAdd = (operation: Operation): boolean =>
  operation.scope === 'personal' &&
  operation.owner?.is_me === true &&
  operation.direction === 'debit' &&
  operation.status === 'to_sort' &&
  operation.label?.kind === 'unplanned'

export type PersonalQuestionKind = 'for_household' | 'transfer_to_joint'

/** Les deux questions qu'un débit de mon compte perso, encore à ranger, me pose à moi seul : l'autre les voit sans y répondre. */
export const personalQuestionOf = (operation: Operation): PersonalQuestionKind | null =>
  operation.scope === 'personal' &&
  operation.owner?.is_me === true &&
  operation.direction === 'debit' &&
  operation.status === 'to_sort' &&
  (operation.question === 'for_household' || operation.question === 'transfer_to_joint')
    ? operation.question
    : null

/**
 * « C'était pour le foyer » parmi les étiquettes (§ 8.1) : un débit de mon compte perso, pas déjà pour le foyer, que Popote ne demande
 * pas déjà sous l'opération. L'API ne le range pas comme une étiquette : il ouvre le bloc d'avance.
 */
export const offersForHousehold = (operation: Operation): boolean =>
  operation.scope === 'personal' &&
  operation.owner?.is_me === true &&
  operation.direction === 'debit' &&
  operation.label?.kind !== 'for_household' &&
  personalQuestionOf(operation) !== 'for_household'
