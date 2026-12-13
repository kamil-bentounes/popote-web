import { queryOptions, useQuery } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import type { components, paths } from '../fridge-schema'

/*
 * Le frigo du foyer en une lecture (S7) : par lieu, les plats et les produits, le mot de la porte et la bulle, déjà choisis par l'API.
 * La route n'est pas encore dans le contrat épinglé : ses types viennent de `fridge-schema.d.ts`, et ce transtypage disparaît au
 * `contrat:sync` qui l'apporte. D'ici là, elle n'est pas non plus dans `routes-protegees.ts` : une 401 n'ouvre pas « session expirée ».
 */
const fridgeClient = client as unknown as Client<paths>

export type FridgeView = components['schemas']['FridgeView']
export type FridgeBubble = FridgeView['bubble']
export type Door = components['schemas']['Fridge']
export type ColdPlace = components['schemas']['ColdPlace']
export type FridgeDish = components['schemas']['FridgeDish']
export type Urgency = FridgeDish['urgency']
export type Product = components['schemas']['Product']

/** L'arrivée par le rappel « À sortir » (§ 13) : s'il n'y a plus rien à sortir, la bulle le dit (§ 8). */
export type Arrival = 'take_out_reminder' | null

/** Toutes les lectures du frigo, quelle que soit l'arrivée : un geste sur une part les rend toutes à relire. */
export const fridgeKey = ['fridge'] as const

export const fridgeOptions = (arrival: Arrival) =>
  queryOptions({
    queryKey: [...fridgeKey, arrival],
    queryFn: ({ signal }) => lit(fridgeClient.GET('/api/v1/me/fridge', { params: { query: arrival === null ? {} : { arrival } }, signal })),
  })

/**
 * Sans suspendre : l'écran pose son décor et ses formes vides avant la réponse (spec § 16). Une première lecture en panne remonte à la
 * frontière d'erreur de la route ; une relecture en panne garde le frigo déjà lu. Le retour au premier plan relit
 * (`refetchOnWindowFocus`) : la réponse ne dit pas quand ses mots d'urgence changent.
 */
export function useFridge(arrival: Arrival) {
  return useQuery({ ...fridgeOptions(arrival), throwOnError: (_error, query) => query.state.data === undefined })
}
