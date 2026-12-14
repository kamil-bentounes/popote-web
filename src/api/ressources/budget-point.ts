import { queryOptions, useQuery, type QueryClient } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import { ErreurApi } from '../erreurs'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

export type MonthReview = components['schemas']['PointDuMois']
export type ShortfallChoice = components['schemas']['DecisionDemandee']['choice']

/** Sous `['budget']` : relire le budget après une écriture relit aussi le point ouvert. */
export const reviewQueryKey = ['budget', 'point'] as const

/** Le point d'un mois bouclé (B10) : tout le foyer lit le même. */
export const reviewOptions = (month: string) =>
  queryOptions({
    queryKey: [...reviewQueryKey, month],
    queryFn: ({ signal }) => lit(client.GET('/api/v1/budget/reviews/{month}', { params: { path: { month } }, signal })),
  })

export const isNoReview = (error: unknown) => error instanceof ErreurApi && error.status === 404

/** Sans suspendre ; un point introuvable (`404`) ne remonte pas : l'écran rend la main à l'écran Budget. */
export const useReview = (month: string) =>
  useQuery({ ...reviewOptions(month), throwOnError: (error, query) => query.state.data === undefined && !isNoReview(error) })

export const fetchFreshReview = (queryClient: QueryClient, month: string) => queryClient.fetchQuery({ ...reviewOptions(month), staleTime: 0 })

type ReadReview = Pick<MonthReview, 'month' | 'version'>

const writeHeaders = (review: ReadReview, key: CleIdempotence) => ({ 'If-Match': `"v${review.version}"`, 'Idempotency-Key': key })

/** « Verser plus » ou « Prendre sur le coussin » ; redemander la décision en place ne change rien. */
export const putDecision = (review: ReadReview, choice: ShortfallChoice, key: CleIdempotence) =>
  lit(
    client.PUT('/api/v1/budget/reviews/{month}/decision', {
      params: { path: { month: review.month }, header: writeHeaders(review, key) },
      body: { choice },
    }),
  )

/** Le bouton du bas : valide le point, sans attendre l'accord sur « Verser plus ». C'est elle qui ouvre la question du reste. */
export const postValidation = (review: ReadReview, key: CleIdempotence) =>
  lit(client.POST('/api/v1/budget/reviews/{month}/validations', { params: { path: { month: review.month }, header: writeHeaders(review, key) } }))

export const postAnswer = (proposalId: string, answer: 'accept' | 'refuse', key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/budget/proposals/{proposition_id}/answers', {
      params: { path: { proposition_id: proposalId }, header: { 'Idempotency-Key': key } },
      body: { answer },
    }),
  )
