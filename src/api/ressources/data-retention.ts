import { queryOptions } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { components } from '../schema'

export type RetainedThing = components['schemas']['RetainedThing']

/** Une chose gardée, en codes : l'écran en fait des phrases, sans y ajouter aucune durée. */
export type RetentionItem = components['schemas']['RetentionItem']

/** Le registre de conservation : le même pour tous, avec ou sans foyer. */
export const dataRetentionOptions = queryOptions({
  queryKey: ['conservation'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/me/data-retention', { signal })),
})
