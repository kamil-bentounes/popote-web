import { useQuery, useQueryClient } from '@tanstack/react-query'
import { budgetOptions, type BudgetState } from '../api/ressources/budget'
import { expectedProposalOptions, type Proposal } from '../api/ressources/budget-proposals'

/**
 * La proposition de budget de l'autre (un changement du plan, ou « Verser plus » du point) à laquelle la bulle me fait répondre. B1 n'en
 * dit que l'auteur : on ne dit pas « D'accord » sans savoir à quoi (§ 12.1), elle se lit donc en entier (B11). `none` : rien à lire (pas
 * de proposition, ou celle du reste, que B1 dit déjà). `failed` : illisible, ou une autre que celle de la bulle (l'une retirée, l'autre
 * faite entre les deux lectures) ; `retry` relit l'état et la proposition. `stateRereading` : l'état B1 se relit.
 */
export type PendingProposal = { status: 'none' } | { status: 'reading' } | { status: 'read'; proposal: Proposal } | { status: 'failed'; retry: () => void }

export function usePendingProposal(state: BudgetState | undefined, stateRereading: boolean): PendingProposal {
  const queryClient = useQueryClient()
  const pending = state?.bubble?.situation === 'plan_change_to_answer' ? state.pending_for_me.proposal : null
  const expected = pending?.kind === 'plan' || pending?.kind === 'review' ? pending.id : null
  const query = useQuery({ ...expectedProposalOptions(expected ?? ''), enabled: expected !== null })
  if (expected === null) return { status: 'none' }
  const read = query.data?.proposal
  if (read?.id === expected) return { status: 'read', proposal: read }
  // Une réponse ou un retrait relit l'état et la proposition ensemble : la proposition close revient souvent avant l'état qui ne
  // l'attend plus. Une autre que celle de la bulle ne dit donc rien tant que l'état se relit.
  const other = query.isSuccess && !stateRereading
  if (query.isError || other) return { status: 'failed', retry: () => void queryClient.invalidateQueries({ queryKey: budgetOptions.queryKey }) }
  return { status: 'reading' }
}
