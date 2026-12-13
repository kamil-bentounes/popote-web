import { queryOptions } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { components } from '../schema'

/** La semaine en chiffres (S6) : les 7 ou 28 jours jusqu'à hier, pour moi ou l'autre membre du foyer. */

export type Review = components['schemas']['Review']
export type ReviewedDay = components['schemas']['ReviewedDay']
export type ReviewPeriod = Review['period']
export type ReviewPhrase = Review['phrase']

/** Tous les bilans lus : une écriture qui touche les repas les fait relire. */
export const reviewsKey = ['review'] as const

export const reviewOptions = (period: ReviewPeriod, personId: string) =>
  queryOptions({
    queryKey: [...reviewsKey, period, personId],
    queryFn: ({ signal }) => lit(client.GET('/api/v1/me/review', { params: { query: { period, person_id: personId } }, signal })),
  })
