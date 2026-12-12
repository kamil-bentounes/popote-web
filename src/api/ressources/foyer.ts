import { queryOptions, useSuspenseQuery } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { components } from '../schema'

/** Le foyer de la personne connectée : ses places et ses membres, le responsable d'abord. Sans foyer, l'API répond `403 aucun_foyer`. */
export type Foyer = components['schemas']['Foyer']
export type MembreDuFoyer = components['schemas']['MembreDuFoyerLu']

export const foyerOptions = queryOptions({
  queryKey: ['foyer'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/household', { signal })),
})

export const useFoyer = () => useSuspenseQuery(foyerOptions)
