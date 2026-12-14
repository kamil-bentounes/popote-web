import { queryOptions } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { components } from '../schema'

/** Un fournisseur de modèle ouvert ; ses champs sont des phrases de l'API, écrites par le propriétaire : du texte, jamais du HTML. */
export type DataService = components['schemas']['DataService']

export const dataServicesOptions = queryOptions({
  queryKey: ['popote', 'services'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/assistant/services', { signal })),
  select: ({ services }) => services,
})
