import { queryOptions, useQuery, type QueryClient } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

export type Setup = components['schemas']['Setup']
export type Seat = components['schemas']['Place']
export type SetupStep = NonNullable<Setup['step']>

/**
 * Le brouillon du budget (B2) : les places et leurs revenus, les charges, l'étape et le thème où le foyer en est. Il se reprend sur
 * n'importe quel appareil. Sous `['budget']` : poser le budget invalide l'état et le brouillon d'un même geste.
 */
export const setupOptions = queryOptions({
  queryKey: ['budget', 'setup'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/budget/setup', { signal })),
})

/**
 * Sans suspendre, comme l'écran Budget : l'en-tête et les étapes se posent avant la réponse. Seule une PREMIÈRE lecture en panne
 * remonte à la frontière d'erreur : une relecture ratée (la vérification d'une écriture, le retour sur la fenêtre) laisse l'écran
 * sur le brouillon déjà lu, dont la petite ligne dit ce qui reste incertain.
 */
export function useSetup() {
  return useQuery({ ...setupOptions, throwOnError: (_error, query) => query.state.data === undefined })
}

/** Une écriture refusée parce que le brouillon a changé depuis sa lecture (`409 plan_perime`) : l'API rend le brouillon à jour. */
export class StaleDraft extends Error {
  override readonly name = 'StaleDraft'
  readonly draft: Setup

  constructor(draft: Setup) {
    super('brouillon périmé')
    this.draft = draft
  }
}

type Result<Data> = { data?: Data; error?: unknown; response: Response }

function staleDraftOf(error: unknown): Setup | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error) || error.code !== 'plan_perime') return undefined
  return 'draft' in error && typeof error.draft === 'object' && error.draft !== null ? (error.draft as Setup) : undefined
}

/** `lit`, qui sait en plus reconnaître le brouillon périmé et le rend tel quel (pas de seconde lecture). */
function writesDraft<Data>(call: Promise<Result<Data>>): Promise<Data> {
  return lit(
    call.then((result) => {
      const draft = result.response.status === 409 ? staleDraftOf(result.error) : undefined
      if (draft) throw new StaleDraft(draft)
      return result
    }),
  )
}

const ifMatch = (planVersion: number) => `"v${planVersion}"`

export const putIncome = (seatId: string, amountCents: number, planVersion: number) =>
  writesDraft(
    client.PUT('/api/v1/budget/seats/{seat_id}/income', {
      params: { path: { seat_id: seatId }, header: { 'If-Match': ifMatch(planVersion) } },
      body: { amount: { amount_cents: amountCents, currency: 'EUR' } },
    }),
  )

export const patchDraft = (change: { step: SetupStep; theme: number | null }, planVersion: number, key: CleIdempotence) =>
  writesDraft(
    client.PATCH('/api/v1/budget/plan', {
      params: { header: { 'If-Match': ifMatch(planVersion), 'Idempotency-Key': key } },
      body: change,
    }),
  )

/** La place de l'autre, qui n'a pas encore rejoint le foyer. L'identifiant est tiré par l'appelant : rejouer ne crée qu'une place. */
export const postSeat = (id: string, displayName: string, key: CleIdempotence) =>
  lit(client.POST('/api/v1/budget/seats', { params: { header: { 'Idempotency-Key': key } }, body: { id, display_name: displayName } }))

/** Relit le brouillon sans se fier au cache : après une écriture sans réponse, c'est lui qui dit ce qui est noté. */
export const fetchFreshSetup = (queryClient: QueryClient) => queryClient.fetchQuery({ ...setupOptions, staleTime: 0 })
