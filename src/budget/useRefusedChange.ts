import { useQuery } from '@tanstack/react-query'
import type { BudgetState } from '../api/ressources/budget'
import { leftoverOptions } from '../api/ressources/budget-leftover'
import { expectedProposalOptions } from '../api/ressources/budget-proposals'
import { point } from '../textes/budget-point'
import { budgetSettings } from '../textes/budget-settings'
import { formatAmount } from './amount'
import { formatMonths } from './calendar'
import { refusedChange } from './proposalChanges'

/**
 * Ce que l'autre a refusé dans ma proposition, quand la bulle me le dit (`proposal_refused`, § 12.1) : B1 n'en donne que
 * l'identifiant ; B11 redit une proposition de budget dans `last_answered`, le reste courant une règle du reste dans `rule_refusal`
 * et une réponse au reste dans `last_refusal` de sa question.
 * Nul tant qu'elle n'est pas lue, si les lectures échouent ou rendent une autre : la bulle dit alors seulement qui a dit non.
 */
export function useRefusedChange(state: BudgetState | undefined): string | null {
  const expected = state?.bubble?.situation === 'proposal_refused' ? state.bubble.proposal_id : null
  const { data: budget } = useQuery({ ...expectedProposalOptions(expected ?? ''), enabled: expected !== null })
  // Lu ailleurs avant le « non » (réglages, point), le reste en cache ne le dirait pas : il se relit ici.
  const { data: leftover } = useQuery({ ...leftoverOptions, enabled: expected !== null, staleTime: 0 })
  if (expected === null) return null
  const last = budget?.last_answered
  if (last?.id === expected) return refusedChange(last)
  const ruleRefusal = leftover?.rule_refusal
  if (ruleRefusal?.id === expected) return budgetSettings.proposal.leftoverRule(budgetSettings.leftover.choices[ruleRefusal.rule])
  const question = leftover?.leftover
  return question?.last_refusal?.id === expected ? point.refusedLeftover(formatAmount(question.amount.amount_cents), formatMonths(question.months)) : null
}
