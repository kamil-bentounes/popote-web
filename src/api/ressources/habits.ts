import { queryOptions } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { components } from '../schema'

/** Une habitude de la personne (« Mon dessert habituel ») : ses lignes telles qu'à l'enregistrement, `available` si l'aliment l'est encore. */
export type Habit = components['schemas']['Habit']

/** Les quantités d'une habitude ajustées au reste du jour, et leurs valeurs arrondies par ligne. */
export type HabitDosage = components['schemas']['HabitDosage']

/** Les habitudes de la personne, la plus récemment reprise d'abord : la première page suffit aux trois raccourcis de la feuille. */
export const habitsOptions = queryOptions({
  queryKey: ['moi', 'habitudes'],
  queryFn: async ({ signal }) => (await lit(client.GET('/api/v1/me/habits', { signal }))).items,
})

/**
 * Le dosage dépend de la journée notée : il se relit à chaque choix, jamais gardé. Jamais relu en cours de dosage non plus : la
 * réponse remplacerait les pas de la personne.
 */
export const dosageOptions = (habitId: string) =>
  queryOptions({
    queryKey: ['moi', 'dosage', habitId],
    queryFn: ({ signal }) => lit(client.GET('/api/v1/me/habits/{habit_id}/dosage', { params: { path: { habit_id: habitId } }, signal })),
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
