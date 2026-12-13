import { queryOptions } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { components } from '../schema'

/** La limite de Popote, la même pour les deux membres du foyer : ce qu'il reste du jour et du mois, leurs retours, ce qui bloque. */
export type AssistantLimit = components['schemas']['AssistantLimit']

export const assistantLimitOptions = queryOptions({
  queryKey: ['popote', 'limite'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/assistant/limite', { signal })),
})
