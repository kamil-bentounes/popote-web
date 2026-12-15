import { useQuery } from '@tanstack/react-query'
import type { BudgetState } from '../api/ressources/budget'
import { expectedProposalOptions, type Proposal } from '../api/ressources/budget-proposals'

/**
 * Ma proposition de budget que l'autre a refusée, quand la bulle me le dit (`proposal_refused`, § 12.1) : B1 n'en donne que
 * l'identifiant, B11 la redit dans `last_answered`. Indéfinie tant qu'elle n'est pas lue, si la lecture échoue ou rend une autre : la
 * bulle dit alors seulement qui a dit non.
 */
export function useRefusedProposal(state: BudgetState | undefined): Proposal | undefined {
  const expected = state?.bubble?.situation === 'proposal_refused' ? state.bubble.proposal_id : null
  const { data } = useQuery({ ...expectedProposalOptions(expected ?? ''), enabled: expected !== null })
  const last = data?.last_answered
  return expected !== null && last?.id === expected ? last : undefined
}
