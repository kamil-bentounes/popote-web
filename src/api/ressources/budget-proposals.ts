import { queryOptions, useQuery } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

export type Proposal = components['schemas']['Proposition']
export type CurrentProposal = components['schemas']['PropositionCourante']
export type ProposedChange = components['schemas']['ChangementPropose']

/**
 * La proposition de budget ouverte et la dernière réponse (B11) : ce qui change, par qui, et les virements qu'elle donnerait. Sous
 * `['budget']` : une écriture du budget relit l'état, le plan et la proposition d'un même geste.
 */
const readCurrent = ({ signal }: { signal: AbortSignal }) => lit(client.GET('/api/v1/budget/proposals/current', { signal }))

export const proposalOptions = queryOptions({ queryKey: ['budget', 'proposal'], queryFn: readCurrent })

/**
 * La même lecture, pour la proposition qu'attend la bulle (`expected`, de B1) : une autre attendue relit, plutôt que de rendre la
 * lecture d'avant. Sous `['budget', 'proposal']` : ce qui relit la proposition la relit aussi.
 */
export const expectedProposalOptions = (expected: string) => queryOptions({ queryKey: ['budget', 'proposal', expected], queryFn: readCurrent })

export const useProposal = () => useQuery({ ...proposalOptions, throwOnError: (_error, query) => query.state.data === undefined })

/** « Compris » : l'auteur a lu le refus de sa proposition, que sa bulle ne dit plus. Rejoué avec la même clé, rien ne change. */
export const postAcknowledgement = (proposalId: string, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/budget/proposals/{proposition_id}/acknowledgements', {
      params: { path: { proposition_id: proposalId }, header: { 'Idempotency-Key': key } },
    }),
  )

/** « Retirer ma proposition » : le plan revient au dernier budget accepté. Rejouée avec la même clé, rien ne change. */
export const postWithdrawal = (proposalId: string, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/budget/proposals/{proposition_id}/withdrawals', {
      params: { path: { proposition_id: proposalId }, header: { 'Idempotency-Key': key } },
    }),
  )
