import { queryOptions, type QueryClient } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import { ErreurApi, estRefus } from '../erreurs'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

/* Le plan d'une session (spec du monde Cuisiner, § 10) : qui cuisine avec quoi, le calcul du plan et le plan rendu. */

type Schemas = components['schemas']
export type Crew = Schemas['Crew']
export type CrewChange = Schemas['CrewChange']
export type CrewCookChange = CrewChange['cooks'][number]
export type CrewAppliance = Schemas['CrewAppliance']
export type PlanJob = Schemas['PlanJob']
export type CookingPlan = Schemas['CookingPlan']
export type PlanTimeline = Schemas['PlanTimeline']
export type TimelineStep = Schemas['PlanStep']
export type PlanPhrase = PlanTimeline['phrases'][number]

const sessionKey = (id: string) => ['cuisiner', 'session', id] as const

/** L'équipage : celui de la session, sinon celui de la dernière session du foyer, sinon toi seul avec le four et les plaques. */
export const crewOptions = (id: string) =>
  queryOptions({
    queryKey: [...sessionKey(id), 'equipage'],
    queryFn: ({ signal }) => lit(client.GET('/api/v1/cooking-sessions/{id}/crew', { params: { path: { id } }, signal })),
    staleTime: 0,
  })

/**
 * Le plan à jour, ou `null` quand il n'a pas été calculé depuis le dernier changement du menu ou de l'équipage. « Préparer » pose
 * l'équipage avant de demander le plan : sans équipage posé sur la session, il n'y a aucun plan, et sa lecture serait une 404 de plus
 * dans la console à chaque ouverture. L'équipage est relu avec le plan (une seule lecture quand les deux partent ensemble) : celui du
 * cache peut dater d'avant la pose sur l'autre téléphone.
 */
export const currentPlanOptions = (id: string) =>
  queryOptions({
    queryKey: [...sessionKey(id), 'plan'],
    queryFn: async ({ client: queryClient, signal }) => {
      const crew = await queryClient.fetchQuery(crewOptions(id))
      if (crew.source !== 'session') return null
      try {
        return await lit(client.GET('/api/v1/cooking-sessions/{id}/plans/current', { params: { path: { id } }, signal }))
      } catch (error) {
        if (estRefus(error, 404, 'plan_introuvable')) return null
        throw error
      }
    },
    staleTime: 0,
  })

/** Un calcul de plan, où il en est. */
export const readPlanJob = (id: string, jobId: string) =>
  lit(client.GET('/api/v1/cooking-sessions/{id}/plan-jobs/{job_id}', { params: { path: { id, job_id: jobId } } }))

/** L'équipage et le plan relus : un équipage posé oublie le plan, et la session change de version. */
export const rereadPlan = (queryClient: QueryClient, id: string) => queryClient.invalidateQueries({ queryKey: sessionKey(id) })

/** Poser l'équipage, à la version lue ; reposer celui qui est posé ne change rien. */
export const putCrew = (id: string, change: CrewChange, version: number, key: CleIdempotence) =>
  lit(
    client.PUT('/api/v1/cooking-sessions/{id}/crew', {
      params: { path: { id }, header: { 'If-Match': `"v${version}"`, 'Idempotency-Key': key } },
      body: change,
    }),
  )

/** Pourquoi le plan ne se calcule pas, dit par l'API avant tout calcul (§ 10.1, § 10.3) : ce qu'il faut pour le dire. */
export type PlanRefusal =
  | { code: 'recette_introuvable'; recipeIds: string[] }
  | { code: 'plan_trop_gros' }
  | { code: 'appareil_manquant'; appliance: string; recipeIds: string[] }
  | { code: 'appareil_trop_petit'; appliance: string; needed: number; places: number }
  | { code: 'dependance_en_boucle'; recipeId: string; steps: string[] }
  | { code: 'durees_manquantes'; steps: { recipeId: string; rank: number }[] }

/** La réponse à « Préparer le plan » : le plan à jour existe déjà, un calcul est en file, ou un refus. */
export type PlanAnswer = { kind: 'current'; planVersion: string } | { kind: 'job'; job: PlanJob } | { kind: 'refused'; refusal: PlanRefusal }

/** Demander le plan des entrées actuelles. `jobId`, tiré par l'écran, désigne le calcul ; la clé rejoue la même demande. */
export async function requestPlan(id: string, jobId: string, key: CleIdempotence): Promise<PlanAnswer> {
  const answer = client.POST('/api/v1/cooking-sessions/{id}/plans', {
    params: { path: { id }, header: { 'Idempotency-Key': key } },
    body: { job_id: jobId },
  })
  try {
    const data = await lit(answer)
    return 'state' in data ? { kind: 'job', job: data } : { kind: 'current', planVersion: data.plan_version }
  } catch (error) {
    // `lit` ne garde d'un refus que son code : ce qui le dit (l'appareil, les recettes, les étapes) est lu ici, dans son corps. Un
    // `409` ou un `422` est une réponse lue : `answer` a abouti.
    const refused = error instanceof ErreurApi && (error.status === 409 || error.status === 422)
    const refusal = refused ? refusalOf(error.code, (await answer).error) : undefined
    if (refusal === undefined) throw error
    return { kind: 'refused', refusal }
  }
}

/** La réponse à « C'est parti ! » : la session lancée (ici ou par l'autre téléphone), une autre déjà en cuisine, ou une recette disparue. */
export type StartAnswer = { kind: 'started' } | { kind: 'elsewhere'; sessionId: string } | { kind: 'refused'; refusal: PlanRefusal }

/** Lancer la session sur le plan lu ; la clé rejoue le même lancement, et un second lancement rend la session lancée. */
export async function startCooking(id: string, planVersion: string, key: CleIdempotence): Promise<StartAnswer> {
  const answer = client.POST('/api/v1/cooking-sessions/{id}/starts', {
    params: { path: { id }, header: { 'Idempotency-Key': key } },
    body: { plan_version: planVersion },
  })
  try {
    await lit(answer)
    return { kind: 'started' }
  } catch (error) {
    if (!(error instanceof ErreurApi && error.status === 409)) throw error
    const body: unknown = (await answer).error
    if (error.code === 'autre_session_en_cuisine' && isObject(body) && isText(body.id)) return { kind: 'elsewhere', sessionId: body.id }
    const refusal = error.code === 'recette_introuvable' ? refusalOf(error.code, body) : undefined
    if (refusal === undefined) throw error
    return { kind: 'refused', refusal }
  }
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0
const texts = (value: unknown): string[] | undefined => (Array.isArray(value) && value.every(isText) ? value : undefined)

/** Le refus lu de son corps ; un corps qui n'a pas sa forme le laisse une erreur comme une autre. */
function refusalOf(code: string | undefined, body: unknown): PlanRefusal | undefined {
  if (!isObject(body)) return undefined
  switch (code) {
    case 'recette_introuvable': {
      const recipeIds = texts(body.recipe_ids)
      return recipeIds ? { code, recipeIds } : undefined
    }
    case 'plan_trop_gros':
      return { code }
    case 'appareil_manquant': {
      const recipeIds = texts(body.recipe_ids)
      return isText(body.appliance) && recipeIds ? { code, appliance: body.appliance, recipeIds } : undefined
    }
    case 'appareil_trop_petit':
      return isText(body.appliance) && isCount(body.needed) && isCount(body.places)
        ? { code, appliance: body.appliance, needed: body.needed, places: body.places }
        : undefined
    case 'dependance_en_boucle': {
      const steps = texts(body.steps)
      return isText(body.recipe_id) && steps ? { code, recipeId: body.recipe_id, steps } : undefined
    }
    case 'durees_manquantes': {
      if (!Array.isArray(body.steps)) return undefined
      const steps = body.steps.flatMap((step: unknown) =>
        isObject(step) && isText(step.recipe_id) && isCount(step.rank) ? [{ recipeId: step.recipe_id, rank: step.rank }] : [],
      )
      return steps.length === body.steps.length ? { code, steps } : undefined
    }
    default:
      return undefined
  }
}
