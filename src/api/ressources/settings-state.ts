import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { lit } from '../appel'
import { client } from '../client'
import type { components } from '../schema'

export type SettingsState = components['schemas']['SettingsState']
export type SettingsCards = components['schemas']['SettingsStateCards']
export type CardName = SettingsState['dots']['to_set'][number]

/**
 * Relue à chaque arrivée sur les réglages et oubliée dès qu'on les quitte (`gcTime: 0`) : une écriture faite ailleurs change une carte,
 * et la ligne lue avant ne doit pas se montrer le temps de la relecture (§ 4 : « 2 400 kcal » seule alors qu'un changement attend
 * passerait pour un échec).
 */
export const settingsStateOptions = queryOptions({
  queryKey: ['reglages', 'etat'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/me/settings', { signal })),
  gcTime: 0,
})

/**
 * L'état des cartes, tant qu'elles sont à l'écran ; indéfini tant qu'il n'est pas lu, ou s'il est illisible. Toute écriture finie
 * pendant ce temps le relit : le sujet ouvert à côté de la colonne des cartes change la sienne (objectifs, cuisine, notifications,
 * foyer, signalements), sans que chaque écriture ait à le savoir. Un refus aussi : un `412` dit que l'autre a écrit entre-temps.
 */
export function useSettingsState(): SettingsState | undefined {
  const queryClient = useQueryClient()
  useEffect(
    () =>
      queryClient.getMutationCache().subscribe((event) => {
        const settled = event.type === 'updated' && (event.action.type === 'success' || event.action.type === 'error')
        if (settled) void queryClient.invalidateQueries({ queryKey: settingsStateOptions.queryKey })
      }),
    [queryClient],
  )
  return useQuery(settingsStateOptions).data
}
