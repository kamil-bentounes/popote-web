import { queryOptions, type QueryClient } from '@tanstack/react-query'
import { lit, litSiChangee } from '../appel'
import { client } from '../client'
import { ErreurApi } from '../erreurs'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

/*
 * L'écran de cuisine d'une session (spec du monde Cuisiner, § 11.1), tel que le voit un cuisinier : sa carte, ce qu'elle attend, les
 * autres, les minuteurs.
 */

type Schemas = components['schemas']
export type Kitchen = Schemas['CookingKitchen']
export type CurrentCard = Schemas['CurrentCard']
export type OtherCook = Schemas['OtherCook']
export type OtherCookCard = Schemas['OtherCookCard']
export type KitchenTimer = Schemas['KitchenTimer']
export type OtherTodo = Schemas['OtherTodo']

const kitchenKey = (id: string) => ['cuisiner', 'session', id, 'cuisine'] as const

/** L'API demande de relire l'écran toutes les 3 s : la carte de l'autre, un minuteur qui sonne et la fin prévue changent sans nous. */
export const KITCHEN_POLL_MS = 3_000

export interface KitchenRead {
  kitchen: Kitchen
  /** L'`ETag` de cette version, renvoyé en `If-None-Match` : tant qu'elle ne change pas, l'API répond `304` sans corps. */
  etag: string | null
  /** L'avance de l'horloge du serveur sur celle de l'appareil : les minuteurs se décomptent à l'heure du serveur (§ 11.3). */
  clockOffsetMs: number
}

/**
 * L'écran d'un cuisinier : le sien (`cookId` nul), ou celui d'un cuisinier sans compte qu'on a ajouté. Chaque relecture renvoie l'étiquette
 * de la version gardée : une `304` la garde telle quelle, avec l'avance d'horloge lue avec elle (l'étiquette ne dépend pas de `server_now`).
 */
export const kitchenOptions = (id: string, cookId: string | null) =>
  queryOptions({
    queryKey: [...kitchenKey(id), cookId],
    queryFn: async ({ client: queryClient, queryKey, signal }): Promise<KitchenRead> => {
      const kept = queryClient.getQueryData<KitchenRead>(queryKey)
      const read = await litSiChangee(
        client.GET('/api/v1/cooking-sessions/{id}/kitchen', {
          params: {
            path: { id },
            query: cookId === null ? {} : { cook_id: cookId },
            header: kept?.etag ? { 'If-None-Match': kept.etag } : {},
          },
          signal,
        }),
      )
      if (read === null) {
        if (kept === undefined) throw new Error('Une 304 sans version gardée : l’étiquette envoyée n’était pas la nôtre.')
        return kept
      }
      return { kitchen: read.data, etag: read.etag, clockOffsetMs: Date.parse(read.data.server_now) - Date.now() }
    },
    staleTime: 0,
    refetchInterval: KITCHEN_POLL_MS,
    refetchOnWindowFocus: 'always',
  })

/** Un cuisinier sans compte n'a de prénom que pour qui l'a ajouté (le contrat) : celui-là cuisine sur ce téléphone, avec sa propre carte. */
export const isMyGuest = (cook: OtherCook) => cook.person_id === null && cook.display_name !== null

/** Relire l'écran de chaque cuisinier de ce téléphone, après un geste : la suite vient de l'API, jamais de l'écran. */
export const rereadKitchen = (queryClient: QueryClient, id: string) => queryClient.refetchQueries({ queryKey: kitchenKey(id) })

/**
 * Un geste écrit, ou refusé parce que l'écran n'était plus à jour : la carte n'est plus la sienne (`stale`, le plan a changé) ou
 * l'étape est à un autre (`taken`). Refusé, rien n'est écrit ; relu, l'écran montre la cuisine à jour.
 */
export type GestureAnswer = 'written' | 'stale' | 'taken'

const OUTDATED: Partial<Record<string, GestureAnswer>> = { plan_perime: 'stale', etape_deja_prise: 'taken' }

async function answerOf(write: Promise<unknown>): Promise<GestureAnswer> {
  try {
    await write
    return 'written'
  } catch (error) {
    const outdated = error instanceof ErreurApi && error.status === 409 ? OUTDATED[error.code ?? ''] : undefined
    if (outdated === undefined) throw error
    return outdated
  }
}

/**
 * « Fait » sur la carte en cours d'un cuisinier : la sienne (`cookId` nul) ou celle d'un cuisinier sans compte qu'on a ajouté. Le geste
 * vise l'étape, pas une version du plan. `gestureKey`, tirée à l'appui, le nomme pour toujours (« Annuler » la rejoue) ;
 * `key` rejoue l'envoi sans le refaire.
 */
export const markDone = (id: string, cookId: string | null, stepId: string, gestureKey: string, key: CleIdempotence) =>
  answerOf(
    lit(
      client.POST('/api/v1/cooking-sessions/{id}/gestures', {
        params: { path: { id }, header: { 'Idempotency-Key': key } },
        body: { key: gestureKey, kind: 'done', target_id: stepId, cook_id: cookId },
      }),
    ),
  )

/** Prendre pour un cuisinier une étape faisable d'un autre (`others_todo`). De deux prises ensemble, une seule l'obtient. */
export const claimStep = (id: string, cookId: string | null, step: OtherTodo, key: CleIdempotence) =>
  answerOf(
    lit(
      client.POST('/api/v1/cooking-sessions/{id}/steps/{step_id}/claims', {
        params: { path: { id, step_id: step.step_id }, header: { 'Idempotency-Key': key } },
        body: { helped_cook_id: step.cook_id, cook_id: cookId },
      }),
    ),
  )

/** Annuler un « Fait » par la clé du geste ; `too_late` dès qu'une étape qui en dépend est faite ou donnée à un cuisinier. */
export async function cancelDone(id: string, gestureKey: string, key: CleIdempotence): Promise<'cancelled' | 'too_late'> {
  try {
    await lit(
      client.POST('/api/v1/cooking-sessions/{id}/gesture-cancellations', {
        params: { path: { id }, header: { 'Idempotency-Key': key } },
        body: { key: gestureKey },
      }),
    )
    return 'cancelled'
  } catch (error) {
    if (error instanceof ErreurApi && error.code === 'annulation_impossible') return 'too_late'
    throw error
  }
}
