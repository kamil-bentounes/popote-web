import { queryOptions } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { components } from '../schema'

/** Ce que « Ce que je sais de toi » nomme, en codes que l'écran traduit. */
export type DataCategory = components['schemas']['DataCategory']

/** Un fournisseur de modèle ouvert ; ses champs sont des phrases de l'API, écrites par le propriétaire : du texte, jamais du HTML. */
export type DataService = components['schemas']['DataService']

/** Ce que Popote lit, ce qui part au fournisseur du modèle, ce qui ne part jamais, et où : les listes du pare-feu de l'API. */
export const popoteKnowsOptions = queryOptions({
  queryKey: ['popote', 'savoir'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/me/popote-knows', { signal })),
})
