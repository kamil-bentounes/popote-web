import { queryOptions } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

/*
 * Les objectifs. Les lectures sont au contrat ; l'écriture (`POST /me/goal-changes`, popote-api #697) n'y est pas encore : sa forme est
 * recopiée de l'OpenAPI de `feat/objectifs-changement` et passe par le vrai client. Au `contrat:sync` qui l'apporte, `MissingPaths`
 * s'efface et le type dira ce qui a changé ; d'ici là, `routes-protegees.ts` ne la connaît pas : une `401` sur elle ne mène pas à
 * « Session expirée ».
 */

type Schemas = components['schemas']
export type MyGoals = Schemas['MyGoals']
export type PerMeal = Schemas['PerMeal']
export type MemberGauge = Schemas['Gauge']

export interface GoalChange {
  /** Choisi par l'appareil, un par appui sur « Oui » : le même appui rejoué est déjà fait. */
  id: string
  energy_kcal: number
  protein_g: number
  effective_from: string
}

type Json<T> = { content: { 'application/json': T } }
type Fail = { content: { 'application/problem+json': Schemas['ProblemDetails'] } }
type Fails = { 401: Fail; 403: Fail; 404: Fail; 409: Fail; 422: Fail }

interface MissingPaths {
  '/api/v1/me/goal-changes': {
    post: {
      parameters: { header: { 'Idempotency-Key': string } }
      requestBody: Json<GoalChange>
      // `patch` porte la carte des réglages à jour, que l'écran ne lit pas (il n'y a pas encore de `GET /me/settings`).
      responses: { 200: Json<{ outcome: 'done' | 'already_done'; effective_from: string }>; 201: Json<{ outcome: 'done'; effective_from: string }> } & Fails
    }
  }
}

const missing = client as unknown as Client<MissingPaths>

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
  lit(missing.POST('/api/v1/me/goal-changes', { params: { header: { 'Idempotency-Key': cle } }, body: change, signal }))
