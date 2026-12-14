import { queryOptions, useQuery, type QueryClient } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

export type CurrentLeftover = components['schemas']['ResteCourant']
export type LeftoverRule = CurrentLeftover['rule']
export type LeftoverQuestion = components['schemas']['QuestionDuReste']
export type LeftoverAnswer = components['schemas']['ReponseProposee']
export type LeftoverChoice = LeftoverAnswer['choice']

/**
 * Le reste du mois du foyer (B10) : la question ouverte, la règle « Le reste du mois » et le changement de règle qui attend l'autre.
 * Sous `['budget']` : une écriture du budget le relit avec le reste.
 */
export const leftoverOptions = queryOptions({
  queryKey: ['budget', 'leftover'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/budget/leftovers/current', { signal })),
})

export const useLeftover = () => useQuery(leftoverOptions)

/** Relit sans se fier au cache : après une proposition sans réponse, c'est le reste relu qui dit si elle attend l'autre. */
export const fetchFreshLeftover = (queryClient: QueryClient) => queryClient.fetchQuery({ ...leftoverOptions, staleTime: 0 })

/** Propose une règle à l'autre (B11) ; rejouée avec la même clé, la même proposition attend, rien ne change. */
export const postLeftoverRule = (rule: LeftoverRule, key: CleIdempotence) =>
  lit(client.POST('/api/v1/budget/settings/leftover-rule-proposals', { params: { header: { 'Idempotency-Key': key } }, body: { rule } }))

/** Propose une réponse au reste ; l'autre l'accepte ou la refuse. Rejouée avec la même clé, la même proposition attend. */
export const postLeftoverProposal = (question: Pick<LeftoverQuestion, 'id' | 'version'>, answer: LeftoverAnswer, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/budget/leftovers/{leftover_id}/proposals', {
      params: { path: { leftover_id: question.id }, header: { 'If-Match': `"v${question.version}"`, 'Idempotency-Key': key } },
      body: answer,
    }),
  )
