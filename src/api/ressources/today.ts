import { queryOptions, useQuery } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import type { components, paths } from '../today-schema'

/*
 * L'écran « Aujourd'hui » (P1) : tout ce que l'accueil lit, pour le jour et le repas de Paris. Cette route n'est pas encore dans le
 * contrat épinglé : ses types viennent de `today-schema.d.ts`, et ce transtypage disparaît au `contrat:sync` qui l'apporte. D'ici là,
 * elle n'est pas non plus dans `routes-protegees.ts` : une 401 sur elle n'ouvre pas « session expirée ».
 */
const todayClient = client as unknown as Client<paths>

export type Today = components['schemas']['Today']
export type MealRow = components['schemas']['MealRow']

const REFRESH_MS = 60_000

/**
 * Le jour, le repas et la salutation changent pendant que l'écran est ouvert : il relit toutes les minutes tant qu'il est visible
 * (TanStack Query suspend l'intervalle quand l'onglet est caché), à chaque retour sur la fenêtre et à chaque retour sur l'écran.
 */
export const todayOptions = queryOptions({
  queryKey: ['today'],
  queryFn: ({ signal }) => lit(todayClient.GET('/api/v1/me/today', { signal })),
  staleTime: 0,
  refetchInterval: REFRESH_MS,
  refetchOnWindowFocus: 'always',
})

/**
 * Sans suspendre : l'en-tête, la marmite et la barre s'affichent avant la réponse (spec, § 8). Une première lecture en panne remonte
 * à la frontière d'erreur de la route ; une relecture en panne garde l'écran déjà lu.
 */
export function useToday() {
  return useQuery({ ...todayOptions, throwOnError: (_error, query) => query.state.data === undefined })
}
