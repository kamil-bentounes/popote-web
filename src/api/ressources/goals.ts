import { queryOptions } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

type Schemas = components['schemas']
export type MyGoals = Schemas['MyGoals']
export type PerMeal = Schemas['PerMeal']
export type MemberGauge = Schemas['Gauge']

/** `id` est choisi par l'appareil, un par appui sur « Oui » : le même appui rejoué est déjà fait. */
export type GoalChange = Schemas['GoalChange']

export const myGoalsOptions = queryOptions({
  queryKey: ['moi', 'objectifs'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/me/goals', { signal })),
})

/** La part d'un repas, que seule l'API calcule ; la même paire rend toujours la même part. */
export const goalPreviewOptions = (energy: number, protein: number) =>
  queryOptions({
    queryKey: ['moi', 'objectifs', 'apercu', energy, protein],
    queryFn: ({ signal }) => lit(client.GET('/api/v1/me/goals/preview', { params: { query: { energy_kcal: energy, protein_g: protein } }, signal })),
    staleTime: Infinity,
  })

export const memberGoalsOptions = (memberId: string) =>
  queryOptions({
    queryKey: ['foyer', 'membres', memberId, 'objectifs'],
    queryFn: ({ signal }) => lit(client.GET('/api/v1/household/members/{member_id}/goals', { params: { path: { member_id: memberId } }, signal })),
  })

export interface GoalChangeVariables {
  change: GoalChange
  cle: CleIdempotence
  /** « Annuler » : l'écriture qui attend le réseau est abandonnée. */
  signal: AbortSignal
}

export const postGoalChange = ({ change, cle, signal }: GoalChangeVariables) =>
  lit(client.POST('/api/v1/me/goal-changes', { params: { header: { 'Idempotency-Key': cle } }, body: change, signal }))
