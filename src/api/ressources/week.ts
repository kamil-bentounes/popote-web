import { queryOptions, useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

/*
 * La semaine du foyer en une lecture (S1) : quatorze jours, les repas de chacun, les cartes et la bulle, déjà calculés par l'API.
 */
export type Week = components['schemas']['Week']
export type WeekDay = components['schemas']['WeekDay']
export type WeekMeal = components['schemas']['WeekMeal']
export type MealSlot = components['schemas']['MealSlot']
export type MealCard = WeekMeal['cards'][number]
export type MealPlan = NonNullable<MealSlot['plan']>
export type MealMoment = components['schemas']['MealMoment']
export type WeekBubble = Week['bubble']
export type CardLabel = NonNullable<MealCard['label']>

export type PartTakenBubble = Extract<WeekBubble, { kind: 'part_taken' }>

export const weekOptions = queryOptions({
  queryKey: ['week'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/me/week', { signal })),
})

// Une réponse qui donnerait un `valid_until` déjà passé ne fait pas relire en boucle ; un délai au-delà de ce que `setTimeout` sait
// compter (24,8 jours) le ferait partir aussitôt.
const MINIMUM_DELAY = 1_000
const MAXIMUM_DELAY = 2 ** 31 - 1

/**
 * Sans suspendre : l'écran pose son en-tête et ses formes vides avant la réponse (spec § 16). Une première lecture en panne remonte à
 * la frontière d'erreur de la route ; une relecture en panne garde la semaine déjà lue.
 *
 * L'écran relit quand l'instant `valid_until` est passé (un repas passe, une part devient « à sortir »). L'écart se compte sur
 * l'horloge de l'API (`valid_until − server_now`), puis sur le temps écoulé depuis la réponse : l'heure de l'appareil, qui peut être
 * fausse, n'est jamais comparée à un instant de l'API. Le retour au premier plan relit aussi (`refetchOnWindowFocus`).
 */
export function useWeek() {
  const query = useQuery({ ...weekOptions, throwOnError: (_error, query) => query.state.data === undefined })
  const { data, dataUpdatedAt, refetch } = query
  useEffect(() => {
    if (data === undefined) return
    const remaining = Date.parse(data.valid_until) - Date.parse(data.server_now) - (Date.now() - dataUpdatedAt)
    if (Number.isNaN(remaining)) return
    const timer = setTimeout(() => void refetch(), Math.min(Math.max(remaining, MINIMUM_DELAY), MAXIMUM_DELAY))
    return () => clearTimeout(timer)
  }, [data, dataUpdatedAt, refetch])
  return query
}

/** « Je regarde » ou « Je verrai » sur la bulle d'une part prise : ses avis sont lus, la bulle ne les dit plus. La clé se rejoue. */
export const readTakenNotices = (ids: readonly string[], key: CleIdempotence) =>
  lit(client.POST('/api/v1/me/taken-notices/reads', { params: { header: { 'Idempotency-Key': key } }, body: { ids: [...ids] } }))
