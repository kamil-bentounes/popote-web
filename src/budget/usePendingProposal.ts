import { useQuery, useQueryClient } from '@tanstack/react-query'
import { budgetOptions, type BudgetState } from '../api/ressources/budget'
import { leftoverOptions, type CurrentLeftover } from '../api/ressources/budget-leftover'
import { expectedProposalOptions, type CurrentProposal } from '../api/ressources/budget-proposals'
import { setupOptions, type Setup } from '../api/ressources/budget-setup'
import type { ProposalDetail } from './proposalChanges'

/**
 * La proposition de l'autre (un changement du budget, « Verser plus » du point, ou la règle du reste) à laquelle la bulle me fait
 * répondre. B1 n'en dit que l'auteur : on ne dit pas « D'accord » sans savoir à quoi (§ 12.1), elle se lit donc en entier (B11, ou le
 * reste courant pour sa règle). `none` : rien à lire (pas de proposition, ou celle du reste d'un mois, que B1 dit déjà). `failed` :
 * illisible, ou une autre que celle de la bulle (l'une retirée, l'autre faite entre les deux lectures) ; `retry` relit l'état et la
 * proposition. `stateRereading` : l'état B1 se relit. Des parts « Autre » proposées se disent pour chacun : la première place, dont
 * elles donnent la part, se lit alors aussi ; illisible, la règle se dit par son nom.
 */
export type PendingProposal = { status: 'none' } | { status: 'reading' } | { status: 'read'; detail: ProposalDetail } | { status: 'failed'; retry: () => void }

export function usePendingProposal(state: BudgetState | undefined, stateRereading: boolean): PendingProposal {
  const queryClient = useQueryClient()
  const pending = state?.bubble?.situation === 'plan_change_to_answer' ? state.pending_for_me.proposal : null
  const budgetProposal = useQuery({ ...expectedProposalOptions(pending?.id ?? ''), enabled: pending?.kind === 'plan' || pending?.kind === 'review' })
  // Le reste se lit aussi ailleurs (réglages, point) : lu frais avant la proposition, il la dirait retirée. Il se relit donc ici.
  const leftover = useQuery({ ...leftoverOptions, enabled: pending?.kind === 'leftover_rule', staleTime: 0 })
  const customShare = budgetProposal.data?.proposal?.changes.some(
    (change) => change.type === 'share_rule' && (change.after?.rule === 'custom' || change.before?.rule === 'custom'),
  )
  const setup = useQuery({ ...setupOptions, enabled: customShare === true })
  if (pending === null || pending.kind === 'leftover') return { status: 'none' }
  if (customShare && setup.isPending) return { status: 'reading' }
  const query = pending.kind === 'leftover_rule' ? leftover : budgetProposal
  const detail = pending.kind === 'leftover_rule' ? ruleDetail(leftover.data, pending.id) : budgetDetail(budgetProposal.data, pending.id, firstSeatOf(setup.data))
  if (detail !== null) return { status: 'read', detail }
  // Une réponse ou un retrait relit l'état et la proposition ensemble : la proposition close revient souvent avant l'état qui ne
  // l'attend plus. Une autre que celle de la bulle ne dit donc rien tant que l'une ou l'autre se relit.
  const other = query.isSuccess && !query.isFetching && !stateRereading
  if (query.isError || other) return { status: 'failed', retry: () => void queryClient.invalidateQueries({ queryKey: budgetOptions.queryKey }) }
  return { status: 'reading' }
}

function budgetDetail(read: CurrentProposal | undefined, expected: string, firstSeat: string | null): ProposalDetail | null {
  const proposal = read?.proposal
  return proposal?.id === expected ? { kind: 'budget', proposal, firstSeat } : null
}

const firstSeatOf = (setup: Setup | undefined) => setup?.places.toSorted((first, second) => first.slot - second.slot)[0]?.id ?? null

function ruleDetail(read: CurrentLeftover | undefined, expected: string): ProposalDetail | null {
  const proposed = read?.rule_proposal
  return read && proposed?.id === expected ? { kind: 'leftover_rule', rule: proposed.rule, current: read.rule } : null
}
