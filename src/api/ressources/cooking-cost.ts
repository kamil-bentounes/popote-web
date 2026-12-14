import { queryOptions } from '@tanstack/react-query'
import { lit, litVide } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

// Ce que la session coûte (spec du monde Cuisiner, § 13) : les courses par part, par la banque.

type Schemas = components['schemas']
export type SessionCost = Schemas['SessionCost']

/**
 * Les courses par part d'une session : nulles tant qu'aucune opération de la banque ne lui est rattachée. Sous la clé de la session :
 * la relire la relit aussi.
 */
export const costOptions = (id: string) =>
  queryOptions({
    queryKey: ['cuisiner', 'session', id, 'cout'],
    queryFn: ({ signal }) => lit(client.GET('/api/v1/cooking-sessions/{id}/cost', { params: { path: { id } }, signal })),
  })

export type CostCandidate = Schemas['CostCandidate']
export type LinkedOperation = Schemas['LinkedOperation']

/**
 * Les achats « Courses » de la banque qui pourraient être ceux de la session : trois au plus, les plus récents d'abord ; aucun tant que
 * le Budget n'est pas branché. Sous la clé du coût : un rattachement relit les deux.
 */
export const costCandidatesOptions = (id: string) =>
  queryOptions({
    queryKey: [...costOptions(id).queryKey, 'propositions'],
    queryFn: ({ signal }) => lit(client.GET('/api/v1/cooking-sessions/{id}/cost-candidates', { params: { path: { id } }, signal })),
  })

/**
 * « Oui, c'était ces courses » : l'achat proposé à la session `id` lui est rattaché, ou à `sessionId`, choisie après un
 * `409 session_a_preciser`. Rend les courses par part de la session retenue.
 */
export const linkCost = (id: string, operationId: string, sessionId: string | null, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/cooking-sessions/{id}/cost-links', {
      params: { path: { id }, header: { 'Idempotency-Key': key } },
      body: sessionId === null ? { operation_id: operationId } : { operation_id: operationId, session_id: sessionId },
    }),
  )

/** « Non » : l'achat sort de la question de la session `id`, et d'elle seule. */
export const refuseCost = (id: string, operationId: string, key: CleIdempotence) =>
  litVide(
    client.POST('/api/v1/cooking-sessions/{id}/cost-links/refusals', {
      params: { path: { id }, header: { 'Idempotency-Key': key } },
      body: { operation_id: operationId },
    }),
  )
