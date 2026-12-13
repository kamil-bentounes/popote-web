import { queryOptions } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

/*
 * Les objectifs (popote-api #680, #687, #691, #697) : routes ABSENTES DU CONTRAT ÉPINGLÉ au moment d'écrire l'écran, encore en demande de
 * fusion. Leurs formes sont recopiées de l'OpenAPI de `feat/objectifs-changement` et passent par le vrai client : au `contrat:sync` qui
 * les apporte, `MissingPaths` s'efface au profit de `paths` et le type dira ce qui a changé. D'ici là, `routes-protegees.ts` ne les connaît
 * pas : une `401` sur l'une d'elles ne mène pas à « Session expirée ».
 */

export interface GoalBound {
  min: number
  max: number
  /** Une valeur admise est `min` plus un multiple du pas. */
  step: number
}

export interface DatedGoal {
  energy_kcal: number
  protein_g: number
  /** Le premier jour de Paris où il vaut. */
  effective_from: string
}

export interface PerMeal {
  energy_kcal: number
  protein_g: number
}

export interface MyGoals {
  bounds: { energy_kcal: GoalBound; protein_g: GoalBound }
  /** Celui qui vaut aujourd'hui ; nul avant le premier. */
  current: DatedGoal | null
  pending: DatedGoal | null
  /** Le dernier enregistré, celui en attente d'abord : ce que « Comme avant » remet. */
  latest: DatedGoal | null
  per_meal: PerMeal | null
  /** Vrai tant qu'aucun objectif n'a été enregistré : un objectif enregistré maintenant vaudrait dès aujourd'hui. */
  first_time: boolean
  /** Le jour où vaudrait un objectif enregistré maintenant, que l'écriture renvoie : la base refuse s'il a changé. */
  effective_from_next: string
  version: string
}

export interface MemberGauge {
  value: number
  goal: number | null
}

export interface MemberGoals {
  current: DatedGoal | null
  pending: DatedGoal | null
  today: { day: string; energy: MemberGauge; protein: MemberGauge }
}

export interface GoalChange {
  /** Choisi par l'appareil, un par appui sur « Oui » : le même appui rejoué est déjà fait. */
  id: string
  energy_kcal: number
  protein_g: number
  effective_from: string
}

type Problem = components['schemas']['ProblemDetails']
type Json<T> = { content: { 'application/json': T } }
type Fail = { content: { 'application/problem+json': Problem } }
type Fails = { 401: Fail; 403: Fail; 404: Fail; 409: Fail; 422: Fail }

interface MissingPaths {
  '/api/v1/me/goals': { get: { responses: { 200: Json<MyGoals> } & Fails } }
  '/api/v1/me/goals/preview': {
    get: { parameters: { query: { energy_kcal: number; protein_g: number } }; responses: { 200: Json<{ per_meal: PerMeal }> } & Fails }
  }
  '/api/v1/me/goal-changes': {
    post: {
      parameters: { header: { 'Idempotency-Key': string } }
      requestBody: Json<GoalChange>
      // `patch` porte la carte des réglages à jour, que l'écran ne lit pas : les cartes relisent leur état entier (`useSettingsState`).
      responses: { 200: Json<{ outcome: 'done' | 'already_done'; effective_from: string }>; 201: Json<{ outcome: 'done'; effective_from: string }> } & Fails
    }
  }
  '/api/v1/household/members/{member_id}/goals': { get: { parameters: { path: { member_id: string } }; responses: { 200: Json<MemberGoals> } & Fails } }
}

const api = client as unknown as Client<MissingPaths>

export const myGoalsOptions = queryOptions({
  queryKey: ['moi', 'objectifs'],
  queryFn: ({ signal }) => lit(api.GET('/api/v1/me/goals', { signal })),
})

/** La part d'un repas, que seule l'API calcule ; la même paire rend toujours la même part. */
export const goalPreviewOptions = (energy: number, protein: number) =>
  queryOptions({
    queryKey: ['moi', 'objectifs', 'apercu', energy, protein],
    queryFn: ({ signal }) => lit(api.GET('/api/v1/me/goals/preview', { params: { query: { energy_kcal: energy, protein_g: protein } }, signal })),
    staleTime: Infinity,
  })

export const memberGoalsOptions = (memberId: string) =>
  queryOptions({
    queryKey: ['foyer', 'membres', memberId, 'objectifs'],
    queryFn: ({ signal }) => lit(api.GET('/api/v1/household/members/{member_id}/goals', { params: { path: { member_id: memberId } }, signal })),
  })

export interface GoalChangeVariables {
  change: GoalChange
  cle: CleIdempotence
  /** « Annuler » : l'écriture qui attend le réseau est abandonnée. */
  signal: AbortSignal
}

export const postGoalChange = ({ change, cle, signal }: GoalChangeVariables) =>
  lit(api.POST('/api/v1/me/goal-changes', { params: { header: { 'Idempotency-Key': cle } }, body: change, signal }))
