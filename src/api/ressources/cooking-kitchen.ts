import { queryOptions, type QueryClient } from '@tanstack/react-query'
import { erreurs as textes } from '../../textes/erreurs'
import { lit, litSiChangee } from '../appel'
import { client } from '../client'
import { ErreurApi } from '../erreurs'
import { nouvelleCle, type CleIdempotence } from '../idempotence'
import type { components } from '../schema'

/*
 * L'écran de cuisine d'une session (spec du monde Cuisiner, § 11.1), tel que le voit un cuisinier : sa carte, ce qu'elle attend, les
 * autres, les minuteurs ; ses gestes, ses soucis (« C'est raté », un départ, un appareil pris) et ses minuteurs à la demande.
 */
type Schemas = components['schemas']
export type Kitchen = Schemas['CookingKitchen']
export type CurrentCard = Schemas['CurrentCard']
export type CardAhead = Schemas['CardAhead']
export type CardIngredient = Schemas['CardIngredient']
export type IngredientFood = Schemas['IngredientFood']
export type OtherCook = Schemas['OtherCook']
export type OtherCard = Schemas['OtherCookCard']
export type KitchenTimer = Schemas['KitchenTimer']
export type OtherTodo = Schemas['OtherTodo']
/** Un appareil pris en cuisine, et les recettes qui l'attendent. */
export type ApplianceOut = Schemas['ApplianceOut']
/** Une étape que « C'est raté » remet à faire. */
export type StepLeft = Schemas['StepLeft']
/** « Terminer quand même » : les étapes qui restent, et les recettes à demander. */
export type ForcedFinishOffer = Schemas['ForcedFinishOffer']
export type StepFailed = Schemas['StepFailed']
/** « Il me manque un ingrédient » : ce qu'on peut faire, ou ce qui est fait. */
export type IngredientMissing = Schemas['IngredientMissing']
export type IngredientReplacement = Schemas['IngredientReplacement']
export type MissingChoice = NonNullable<Schemas['MissingIngredient']['choice']>
export type CookPresence = Schemas['CookPresence']
/** « Fait » ou « Passer » : un geste sur une étape d'un cuisinier. */
export type StepGesture = Schemas['StepGesture']
/** « Sorti » ou « + 5 min » : un geste sur un minuteur. */
export type TimerGesture = Schemas['TimerGesture']
/** Un geste tel que l'API le prend : « Fait » ou « Passer » d'une étape, « Sorti » ou « + 5 min » d'un minuteur, « Pause ». */
export type KitchenGesture = StepGesture | TimerGesture | Schemas['PauseGesture']

export const isStepGesture = (gesture: KitchenGesture): gesture is StepGesture => gesture.kind === 'done' || gesture.kind === 'skip'

const kitchenKey = (id: string) => ['cuisiner', 'session', id, 'cuisine'] as const

/** L'API demande de relire l'écran toutes les 3 s : la carte de l'autre, un minuteur qui sonne et la fin prévue changent sans nous. */
export const KITCHEN_POLL_MS = 3_000
/** Le plan se refait, en moins d'une seconde : la fin du plan refait se lit dès la seconde suivante, pas au relevé d'après (§ 11.4). */
export const REPLANNING_POLL_MS = 1_000

export interface KitchenRead {
  kitchen: Kitchen
  /** L'`ETag` de cette version, renvoyé en `If-None-Match` : tant qu'elle ne change pas, l'API répond `304` sans corps. */
  etag: string | null
  /**
   * L'instant de la lecture de `kitchen` sur l'horloge monotone (`performance.now()`) : l'heure du serveur est son `server_now` plus le
   * temps écoulé depuis, qui ne saute pas si l'on change l'heure du téléphone (§ 11.3, § 19).
   */
  readAt: number
}

/** Le temps qu'un geste fait sans réseau peut dire écoulé depuis la lecture de son jeton : 12 heures (le contrat). */
const MAX_ELAPSED_MS = 43_200_000

/**
 * L'écran d'un cuisinier : le sien (`cookId` nul), ou celui d'un cuisinier sans compte qu'on a ajouté. Chaque relecture renvoie l'étiquette
 * de la version gardée : une `304` la garde telle quelle, avec l'instant de sa lecture (l'étiquette ne dépend pas de `server_now`, et le
 * jeton de synchro signe l'heure de cette lecture-là).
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
      return { kitchen: read.data as Kitchen, etag: read.etag, readAt: performance.now() }
    },
    staleTime: 0,
    refetchInterval: (query) => (query.state.data?.kitchen.replanning ? REPLANNING_POLL_MS : KITCHEN_POLL_MS),
    refetchOnWindowFocus: 'always',
  })

/** Un cuisinier sans compte n'a de prénom que pour qui l'a ajouté (le contrat) : celui-là cuisine sur ce téléphone, avec sa propre carte. */
export const isMyGuest = (cook: OtherCook) => cook.person_id === null && cook.display_name !== null

/** Relire l'écran de chaque cuisinier de ce téléphone, après un geste : la suite vient de l'API, jamais de l'écran. */
export const rereadKitchen = (queryClient: QueryClient, id: string) => queryClient.refetchQueries({ queryKey: kitchenKey(id) })

/**
 * Refusé parce que l'écran n'était plus à jour : la carte n'est plus la sienne (`stale`, le plan a changé, ou son minuteur n'est plus)
 * ou l'étape est à un autre (`taken`). Refusé, rien n'est écrit ; relu, l'écran montre la cuisine à jour.
 */
export type Outdated = 'stale' | 'taken'

/** « Passer » refusé : des étapes à faire attendent celle-là ; leurs recettes, quand l'API les dit. */
export interface NotSkippable {
  kind: 'not_skippable'
  recipeIds: readonly string[]
}

/**
 * Un geste écrit, refusé parce que l'écran n'était plus à jour, « Passer » refusé, ou refusé à un cuisinier qui n'était pas en cuisine à
 * l'heure de l'appui (`away`).
 */
export type GestureAnswer = 'written' | Outdated | NotSkippable | 'away'

const OUTDATED: Partial<Record<string, { status: number; outdated: Outdated }>> = {
  plan_perime: { status: 409, outdated: 'stale' },
  etape_deja_prise: { status: 409, outdated: 'taken' },
  minuteur_introuvable: { status: 404, outdated: 'stale' },
}

/** Le refus d'un écran qui n'était plus à jour ; toute autre erreur remonte. */
function outdatedOf(error: unknown): Outdated {
  if (error instanceof ErreurApi) {
    const known = OUTDATED[error.code ?? '']
    if (known?.status === error.status) return known.outdated
  }
  throw error
}

async function outdatedOr<T>(write: Promise<T>): Promise<T | Outdated> {
  try {
    return await write
  } catch (error) {
    return outdatedOf(error)
  }
}

async function answerOf(write: Promise<unknown>): Promise<GestureAnswer> {
  try {
    await write
    return 'written'
  } catch (error) {
    if (error instanceof ErreurApi && error.status === 409 && error.code === 'etape_non_passable') {
      return { kind: 'not_skippable', recipeIds: error.neededByRecipes ?? [] }
    }
    if (error instanceof ErreurApi && error.status === 409 && error.code === 'cuisinier_absent') return 'away'
    return outdatedOf(error)
  }
}

/**
 * Un geste qui attend son envoi, dans l'ordre des appuis : son corps tel qu'il part, et la clé d'idempotence de son envoi. Sa clé de
 * geste (`gesture.key`), tirée à l'appui, le nomme pour toujours : l'API ne l'écrit qu'une fois, même renvoyé (« Annuler » la rejoue).
 */
export interface PendingGesture {
  gesture: KitchenGesture
  idempotencyKey: CleIdempotence
  /** Posé sans réseau : l'écran a déjà montré sa suite, si bien qu'un refus au retour doit se dire. */
  offline?: true
}

/**
 * Un geste fait sans réseau porte le jeton de la dernière lecture de l'écran et le temps écoulé depuis, sur l'horloge monotone : l'API en
 * tire l'heure de l'appui (§ 19). Sans jeton (l'API n'en signe pas) ou trop tard pour en avoir un, il partira à l'heure de sa réception.
 */
export function timed(gesture: KitchenGesture, read: KitchenRead): KitchenGesture {
  const elapsed = Math.round(performance.now() - read.readAt)
  if (read.kitchen.sync_token === null || elapsed > MAX_ELAPSED_MS) return gesture
  return { ...gesture, sync_token: read.kitchen.sync_token, elapsed_ms: Math.max(0, elapsed) }
}

const postGesture = (id: string, gesture: KitchenGesture, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/cooking-sessions/{id}/gestures', {
      params: { path: { id }, header: { 'Idempotency-Key': key } },
      body: gesture,
    }),
  )

/**
 * Envoyer un geste. Le geste vise l'étape (ou le minuteur), pas une version du plan. Une heure hors des bornes de l'API ne perd pas le
 * geste : il repart sans elle, à l'heure de sa réception, sous une nouvelle clé d'envoi (le corps a changé) ; sa clé de geste le garde
 * de tout doublon. Un jeton qui n'est pas celui du compte connecté pour cette session (`jeton_de_synchro_invalide`) est un refus : le
 * geste a été posé sous un autre compte et ne se rejoue pas (§ 19).
 */
export async function sendGesture(id: string, { gesture, idempotencyKey }: PendingGesture): Promise<GestureAnswer> {
  try {
    return await answerOf(postGesture(id, gesture, idempotencyKey))
  } catch (error) {
    if (gesture.sync_token == null || !(error instanceof ErreurApi && error.status === 422 && error.code === 'geste_hors_bornes')) throw error
    const { sync_token: _token, elapsed_ms: _elapsed, ...untimed } = gesture
    return answerOf(postGesture(id, untimed, nouvelleCle()))
  }
}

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

/**
 * « C'est raté » sur une étape commencée : la refaire, avec celles qui en dépendent (`redo`), ou laisser tomber ses recettes (`drop`).
 * `gestureKey` nomme le geste pour toujours : renvoyé, il n'est écrit qu'une fois.
 */
export const reportFailure = (id: string, stepId: string, choice: StepFailed['choice'], gestureKey: string, key: CleIdempotence) =>
  outdatedOr(
    lit(
      client.POST('/api/v1/cooking-sessions/{id}/problems', {
        params: { path: { id }, header: { 'Idempotency-Key': key } },
        body: { key: gestureKey, kind: 'failed', step_id: stepId, choice },
      }),
    ).then(stepFailedOf),
  )

// La route répond aussi à « Il me manque un ingrédient » (`IngredientMissing`) : à « C'est raté », toute autre forme est inattendue.
function stepFailedOf(answer: StepFailed | IngredientMissing): StepFailed {
  if ('choice' in answer) return answer
  throw new ErreurApi({ status: 200, title: textes.inattendu })
}

/** Un choix que la question proposait et qui ne tient plus : le remplaçant, l'ingrédient mineur ou la recette pas commencée. */
export type MissingRefused = 'refused'

const REFUSED_CHOICES: ReadonlySet<string> = new Set(['remplacant_refuse', 'ingredient_majeur', 'recette_commencee'])

/** L'aliment qui manque à une étape, et le choix fait ; sans choix, la question : ce qu'on peut faire. */
export interface MissingIngredient {
  stepId: string
  foodId: string
  choice?: MissingChoice
  /** Pour `replace` : le remplaçant que la question a proposé. */
  replacementFoodId?: string
}

/**
 * « Il me manque un ingrédient » : sans choix, ce qu'on peut faire (`options`), ou le manque noté quand rien n'est possible (`noted`).
 * La question et le choix sont deux gestes : rejouée, la clé de la question rendrait sa réponse au lieu de faire le choix.
 */
export async function reportMissing(
  id: string,
  { stepId, foodId, choice, replacementFoodId }: MissingIngredient,
  gestureKey: string,
  key: CleIdempotence,
): Promise<IngredientMissing | Outdated | MissingRefused> {
  try {
    const answer = await lit(
      client.POST('/api/v1/cooking-sessions/{id}/problems', {
        params: { path: { id }, header: { 'Idempotency-Key': key } },
        body: { key: gestureKey, kind: 'missing_ingredient', step_id: stepId, food_id: foodId, choice, replacement_food_id: replacementFoodId },
      }),
    )
    return ingredientMissingOf(answer, choice)
  } catch (error) {
    if (error instanceof ErreurApi && error.status === 409 && REFUSED_CHOICES.has(error.code ?? '')) return 'refused'
    return outdatedOf(error)
  }
}

const OUTCOMES: Record<MissingChoice | 'question', readonly IngredientMissing['outcome'][]> = {
  question: ['options', 'noted'],
  replace: ['replaced'],
  without: ['without'],
  drop_recipe: ['recipe_dropped'],
}

// La question rend `options` ou `noted`, un choix ce qu'il a fait ; toute autre réponse, celle de « C'est raté » comprise, est inattendue.
function ingredientMissingOf(answer: StepFailed | IngredientMissing, choice: MissingChoice | undefined): IngredientMissing {
  if ('outcome' in answer && OUTCOMES[choice ?? 'question'].includes(answer.outcome)) return answer
  throw new ErreurApi({ status: 200, title: textes.inattendu })
}

/** Un cuisinier s'en va : le plan se refait sans lui ; le dernier qui part met la session en pause (`state: paused`). */
export const sendDeparture = (id: string, cookId: string, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/cooking-sessions/{id}/cooks/{cook_id}/departures', {
      params: { path: { id, cook_id: cookId }, header: { 'Idempotency-Key': key } },
    }),
  )

/**
 * « Je suis là ! » de qui tient le téléphone : son cuisinier revient, ou il entre dans l'équipage s'il n'y était pas (laissé éteint
 * dans « Qui cuisine ? »). Le plan se refait avec lui ; une session en pause le reste, « Reprendre » la relance. Quatre cuisiniers
 * déjà dans la session : `crew_full`.
 */
export async function sendArrival(id: string, key: CleIdempotence): Promise<'arrived' | 'crew_full'> {
  try {
    await lit(client.POST('/api/v1/cooking-sessions/{id}/arrivals', { params: { path: { id }, header: { 'Idempotency-Key': key } } }))
    return 'arrived'
  } catch (error) {
    if (error instanceof ErreurApi && error.status === 409 && error.code === 'equipage_complet') return 'crew_full'
    throw error
  }
}

/** L'écoute mains libres de la session : tenue par cet appareil, ou prise par un autre (`personId` : mon compte ailleurs, ou l'autre). */
export type HandsFreeLease = { kind: 'held' } | { kind: 'taken'; personId: string }

/**
 * Prendre, ou reprendre, l'écoute mains libres : un seul appareil de la session écoute (critère 52). Le bail dure 60 s ; l'écran le
 * reprend avant qu'il ne tombe. Un autre appareil qui le tient le dit (`taken`) ; toute autre erreur remonte.
 */
export async function takeHandsFree(id: string): Promise<HandsFreeLease> {
  const answer = client.POST('/api/v1/cooking-sessions/{id}/hands-free', { params: { path: { id } } })
  try {
    await lit(answer)
    return { kind: 'held' }
  } catch (error) {
    if (!(error instanceof ErreurApi && error.status === 409 && error.code === 'mains_libres_prises')) throw error
    const personId = listenerOf((await answer).error)
    if (personId === null) throw error
    return { kind: 'taken', personId }
  }
}

/** Le `listener` du refus est un `HandsFreeListener` du contrat ; `mine` y est toujours faux (cet appareil, lui, aurait repris l'écoute). */
function listenerOf(body: unknown): string | null {
  const listener = typeof body === 'object' && body !== null && 'listener' in body ? body.listener : undefined
  if (typeof listener !== 'object' || listener === null || !('person_id' in listener)) return null
  const personId = listener.person_id
  return typeof personId === 'string' && personId !== '' ? personId : null
}

/** Rendre l'écoute : un autre appareil peut la prendre sans attendre la fin du bail. */
export const releaseHandsFree = (id: string) => lit(client.DELETE('/api/v1/cooking-sessions/{id}/hands-free', { params: { path: { id } } }))

/** Un appareil de la session n'est plus là (« Le four est pris ») : le plan se refait sans lui. */
export const reportOutage = (id: string, appliance: string, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/cooking-sessions/{id}/appliance-outages', {
      params: { path: { id }, header: { 'Idempotency-Key': key } },
      body: { appliance },
    }),
  )

/** « Le four est libre » : l'appareil pris revient, et le plan se refait avec lui. */
export const returnAppliance = (id: string, appliance: string, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/cooking-sessions/{id}/appliance-returns', {
      params: { path: { id }, header: { 'Idempotency-Key': key } },
      body: { appliance },
    }),
  )

/** Les minutes d'un minuteur à la demande, bornes comprises (le contrat). */
export const CUSTOM_TIMER_MINUTES = { min: 1, max: 600 } as const

/**
 * Un minuteur à la demande (§ 11.3), sans étape : `timerId`, tiré par l'écran, le nomme pour toujours, si bien qu'un envoi rejoué ne
 * lance pas un second minuteur. `too_many` : dix tournent déjà, l'API n'en lance pas un de plus.
 */
export async function startTimer(id: string, timerId: string, minutes: number, key: CleIdempotence): Promise<'started' | 'too_many'> {
  try {
    await lit(
      client.POST('/api/v1/cooking-sessions/{id}/timers', {
        params: { path: { id }, header: { 'Idempotency-Key': key } },
        body: { id: timerId, minutes },
      }),
    )
    return 'started'
  } catch (error) {
    if (error instanceof ErreurApi && error.status === 409 && error.code === 'trop_de_minuteurs') return 'too_many'
    throw error
  }
}
