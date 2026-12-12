import { queryOptions, useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { lit, litVide } from '../appel'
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

/** L'autre membre du foyer, s'il y en a un : le foyer a deux places. */
export const autreMembre = (foyer: Foyer): MembreDuFoyer | undefined => foyer.members.find((membre) => !membre.is_me)

/**
 * Quitter son foyer (`POST /api/v1/me/household-departure`) : exige une preuve de moins de 5 minutes. Sans clé d'idempotence, donc sans
 * reprise : rejouer rend `403 aucun_foyer`.
 */
export const useDepartDuFoyer = () => useMutation({ mutationFn: () => lit(client.POST('/api/v1/me/household-departure')) })

/**
 * Le responsable retire l'autre personne (`DELETE /api/v1/household/members/{member_id}`) : exige une preuve de moins de 5 minutes. Sans
 * clé d'idempotence, donc sans reprise : rejouer rend `404 membre_introuvable`.
 */
export const useRetraitDuMembre = () =>
  useMutation({
    mutationFn: (memberId: string) => litVide(client.DELETE('/api/v1/household/members/{member_id}', { params: { path: { member_id: memberId } } })),
  })
