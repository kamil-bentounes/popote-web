import { queryOptions, useQuery } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { components } from '../schema'

export type PersonalOverview = components['schemas']['MonCompte']
export type PersonalOperation = components['schemas']['Operation']

/**
 * Le mois perso d'une place (B15), tel que l'API le calcule : par thème le prévu, le dépensé et le reste, les charges fixes
 * attendues, « Pas prévu » et les dernières opérations. Sous `['budget', …]` : toute écriture du budget le relit.
 */
export const personalOverviewOptions = (seatId: string) =>
  queryOptions({
    queryKey: ['budget', 'personal', seatId],
    queryFn: ({ signal }) => lit(client.GET('/api/v1/budget/personal-accounts/{seat_id}/overview', { params: { path: { seat_id: seatId } }, signal })),
  })

/** Sans suspendre, comme l'écran Budget ; une première lecture en panne remonte à la frontière d'erreur de la route. */
export const usePersonalOverview = (seatId: string) =>
  useQuery({ ...personalOverviewOptions(seatId), throwOnError: (_error, query) => query.state.data === undefined })
