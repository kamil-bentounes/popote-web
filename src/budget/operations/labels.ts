import type { Label, LabelKind, Operation, OperationList } from '../../api/ressources/budget-operations'
import type { components } from '../../api/schema'
import type { Phrase } from '../../textes/budget'
import { operations as texts } from '../../textes/budget-operations'
import { inSentence } from '../words'

// Ce qui ne vaut que d'un sens (spec du monde Budget, § 8) : un virement sortant ne compte jamais comme le virement de quelqu'un.
const DEBIT_ONLY: ReadonlySet<LabelKind> = new Set(['post', 'fixed', 'advance_refund', 'leftover_take'])
const CREDIT_ONLY: ReadonlySet<LabelKind> = new Set(['transfer'])

/** Les étiquettes du foyer valent pour tout le foyer ; une opération ne montre que celles de son sens. */
export const fitsDirection = (kind: LabelKind, direction: Operation['direction']): boolean =>
  !(direction === 'debit' ? CREDIT_ONLY : DEBIT_ONLY).has(kind)

export const sameLabel = (first: Label, second: Label): boolean =>
  first.kind === second.kind && first.charge_id === second.charge_id && first.seat_id === second.seat_id

/** Une étiquette, en mots : celle du joint (`Label`) comme celle d'un compte perso, que le contrat dit déjà. */
export function labelText(label: components['schemas']['Etiquette']): string {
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
    case 'other':
      return texts.label.other
  }
}

export const toSay = (list: OperationList): number => [...list.household, ...list.personal].filter((one) => one.label === null).length

/**
 * Ce que Popote vient de dire : rien encore (« Regarde si j'ai bon »), la question d'une opération qu'elle ne devine pas, la règle
 * qu'elle retient d'une correction, ou que tout a son étiquette.
 */
export type Said = { kind: 'look' } | { kind: 'question'; operation: Operation } | { kind: 'understood'; operation: Operation } | { kind: 'ready' }

function about(operation: Operation): string | null {
  const who = operation.counterparty
  if (who === null) return null
  if (operation.method !== 'transfer') return who
  return operation.direction === 'debit' ? texts.bubble.transferTo(who) : texts.bubble.transferFrom(who)
}

export function bubblePhrase(list: OperationList, said: Said): Phrase {
  if (list.household.length === 0 && list.personal.length === 0) return texts.bubble.nothing
  switch (said.kind) {
    case 'look':
      return texts.bubble.look
    case 'question':
      return texts.bubble.question(about(said.operation))
    case 'understood': {
      const { counterparty, label } = said.operation
      return counterparty === null || label === null ? texts.bubble.understoodWithoutName : texts.bubble.understood(counterparty, inSentence(labelText(label)))
    }
    case 'ready':
      return texts.bubble.ready
  }
}
