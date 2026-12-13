import { queryOptions } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import type { components as endComponents, paths as endPaths } from '../cooking-end-schema'
import { ErreurApi } from '../erreurs'
import type { CleIdempotence } from '../idempotence'

/*
 * La fin de la cuisine (spec du monde Cuisiner, § 11.6) : reprendre après la pause, arrêter la session, « Terminer quand même », et ce
 * que la session a pris au placard (§ 12.4). Ces routes ont leurs types dans `cooking-end-schema.d.ts` et passent par `pendingClient` :
 * elles ne sont pas encore dans le contrat épinglé ; ce transtypage disparaît au `contrat:sync` qui les apporte.
 */
const pendingClient = client as unknown as Client<endPaths>

type Schemas = endComponents['schemas']
type SessionEnded = Schemas['SessionEnded']
export type PantryCard = Schemas['PantryCard']
export type PantryItem = Schemas['PantryItem']
type PantryCorrection = Schemas['PantryCorrection']

/** Ce qui reste d'un aliment au placard, dans la mesure de la carte (grammes ou pièces) : au plus, selon le contrat. */
export const PANTRY_REMAINING_MAX = 100_000

/**
 * Ce que l'arrêt demande, recette par recette (« « Le gratin » : c'est cuit ? »), et ce que les recettes commencées parmi `notCooked`
 * ont pris au placard. Lu à l'ouverture de l'arrêt, puis avec les recettes dites pas cuites : jamais gardé, la cuisine bouge entre-temps.
 * Hors de la clé de la session : la relire après l'arrêt ne relit pas un aperçu qui n'a plus d'objet.
 */
export const stopPreviewOptions = (id: string, notCooked: readonly string[]) =>
  queryOptions({
    queryKey: ['cuisiner', 'arret', id, notCooked],
    queryFn: ({ signal }) =>
      lit(
        pendingClient.GET('/api/v1/cooking-sessions/{id}/stop-preview', {
          params: { path: { id }, query: notCooked.length === 0 ? {} : { not_cooked: [...notCooked] } },
          signal,
        }),
      ),
    staleTime: 0,
    gcTime: 0,
  })

/** Reprendre après la pause, pour tout le monde ; si la dernière étape a fini pendant la pause, la cuisine est finie (`to_store`). */
export const resumeSession = (id: string, key: CleIdempotence) =>
  lit(pendingClient.POST('/api/v1/cooking-sessions/{id}/resumptions', { params: { path: { id }, header: { 'Idempotency-Key': key } } }))

/**
 * Les réponses ne sont plus celles que l'API attend : une recette a commencé depuis la lecture, ou (« Terminer quand même ») ce n'est
 * plus offert. Rien n'est écrit ; on relit, et on redemande.
 */
type Outdated = 'outdated'

const OUTDATED = new Set(['recettes_a_revoir', 'terminer_impossible'])

async function endedOr(write: Promise<SessionEnded>): Promise<SessionEnded | Outdated> {
  try {
    return await write
  } catch (error) {
    if (error instanceof ErreurApi && error.status === 409 && OUTDATED.has(error.code ?? '')) return 'outdated'
    throw error
  }
}

/** Les réponses de l'arrêt : chaque recette demandée, cuite ou non, et ce qui reste au placard. */
export interface Stop {
  cooked: Record<string, boolean>
  corrections: readonly PantryCorrection[]
  touchPantry: boolean
}

/**
 * Arrêter la session : `cooked` répond pour chaque recette que la lecture demandait. Les cuites vont au rangement (`to_store`) ; sans
 * aucune, la session est arrêtée (`stopped`). Le placard perd ce que les recettes commencées et pas cuites ont pris, aux corrections
 * près, sauf « Ne touche pas au placard » (`touchPantry` faux).
 */
export const stopSession = (id: string, stop: Stop, key: CleIdempotence) =>
  endedOr(
    lit(
      pendingClient.POST('/api/v1/cooking-sessions/{id}/stops', {
        params: { path: { id }, header: { 'Idempotency-Key': key } },
        body: { cooked: stop.cooked, pantry_corrections: [...stop.corrections], touch_pantry: stop.touchPantry },
      }),
    ),
  )

/** « Terminer quand même » : la cuisine finit sans les étapes qui restent ; le placard n'est pas débité. */
export const forceFinish = (id: string, cooked: Record<string, boolean>, key: CleIdempotence) =>
  endedOr(
    lit(
      pendingClient.POST('/api/v1/cooking-sessions/{id}/forced-finishes', {
        params: { path: { id }, header: { 'Idempotency-Key': key } },
        body: { cooked },
      }),
    ),
  )
