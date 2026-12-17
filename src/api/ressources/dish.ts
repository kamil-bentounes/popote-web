import { queryOptions } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import { depuisReponse, ErreurApi } from '../erreurs'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'
import type { IneligibleReason, MealOffer } from './catch-up'

/*
 * La fiche d'un plat (S8) : le plat et ses parts vivantes, les plus pressées d'abord, chacune avec son jeton et ses gestes permis ; les
 * parts qu'un geste prendrait ; manger, jeter, sortir, congeler, annuler, corriger et retirer ; le devenir d'une part prévue pas mangée.
 */

export type DishDetail = components['schemas']['DishDetail']
export type DishPortion = components['schemas']['DishPortion']
export type ChosenPortion = components['schemas']['SelectedPortion']
export type GestureCancelled = components['schemas']['popote_api__schemas__plats__GestureCancelled']
export type PortionFateAnswer = components['schemas']['PortionFateAnswer']
export type ReleasedMeal = components['schemas']['ReleasedMeal']
type Problem = components['schemas']['ProblemeDuGeste']

/** Les gestes de la fiche (§ 9, § 10) : « En manger une », sortir, congeler, jeter, « Je l'ai mangée », corriger et retirer (« Il y en a moins »). */
export type Gesture = 'eat' | 'take_out' | 'freeze' | 'discard' | 'ate_expired' | 'correct' | 'remove'

/** Les gestes dont le serveur choisit les parts pour « Combien ? » ; « Je l'ai mangée » prend une part à la fois. */
export type CountedGesture = Exclude<Gesture, 'ate_expired'>

/** Un repas de la personne : celui qu'« Aujourd'hui » montre, ou un repas passé. */
export interface Meal {
  day: string
  meal: 'lunch' | 'dinner'
}

/** Ce que « Corriger » change : le vrai jour de cuisson, ou pour qui sont les parts (`null` : pour tout le foyer). */
export type Correction = { cooked_on: string } | { for_person_id: string | null }

/** Un geste sur des parts choisies, et ce que chacun demande de plus. */
export type GestureRequest = { parts: readonly ChosenPortion[] } & (
  /** Le repas où les parts se mangent, lu sur l'écran au toucher : jamais déduit de l'heure. */
  | { gesture: 'eat'; meal: Meal }
  /** Le repas passé où la part à jeter a été mangée ; `null` : « Il y a plus longtemps », elle se retire sans repas. */
  | { gesture: 'ate_expired'; meal: Meal | null }
  | { gesture: 'discard' }
  | { gesture: 'take_out' }
  | { gesture: 'remove' }
  /** « Oui » à « Je les retire de lundi soir ? » vide les repas prévus de ces parts. */
  | { gesture: 'freeze'; releasePlanned: boolean }
  | { gesture: 'correct'; correction: Correction }
)

/**
 * Un geste : son identifiant naît au toucher et se garde d'un essai à l'autre ; « Annuler » le désigne. Manger, corriger et retirer ne
 * s'annulent pas depuis la fiche (§ 10) : la clé d'idempotence seule les rejoue.
 */
export type GestureWrite = GestureRequest & { id: string; dishId: string }

/**
 * Ce qu'un geste fait rend : la fiche relue (nulle si le plat n'a plus de part), son identifiant s'il s'annule, les repas qu'il a vidés,
 * et, pour une sortie, un repas vide de demain où poser chaque part sortie sans repas.
 */
export interface GestureDone {
  gestureId: string | null
  dish: DishDetail | null
  releasedMeals: readonly ReleasedMeal[]
  offers: readonly MealOffer[]
}

export const dishKey = (dishId: string) => ['dish', dishId] as const

export const dishOptions = (dishId: string) =>
  queryOptions({
    queryKey: dishKey(dishId),
    queryFn: ({ signal }) => lit(client.GET('/api/v1/dishes/{dish_id}', { params: { path: { dish_id: dishId } }, signal })),
  })

/** Toutes les sélections de parts d'un plat, quels que soient le geste et le nombre. */
export const selectionsKey = (dishId: string) => [...dishKey(dishId), 'selection'] as const

/**
 * Les `count` premières parts qui permettent le geste, dans l'ordre du serveur (§ 9) : l'écran ne trie rien. « Manger en plus » (§ 6.1)
 * choisit ses parts de la même façon que « En manger une ».
 */
export const selectionOptions = (dishId: string, gesture: CountedGesture, count: number) =>
  queryOptions({
    queryKey: [...selectionsKey(dishId), gesture, count],
    queryFn: ({ signal }) =>
      lit(client.GET('/api/v1/dishes/{dish_id}/selections', { params: { path: { dish_id: dishId }, query: { gesture, count } }, signal })),
    // Les parts changent à chaque geste : le choix se relit à chaque « Combien ? », rien n'est gardé.
    gcTime: 0,
  })

/**
 * Les repas prévus que corriger le jour de cuisson de ces parts viderait (§ 9) : le serveur joue la correction sans rien écrire, et la
 * fiche le dit avant de confirmer.
 */
export const correctionPreviewOptions = (dishId: string, portionIds: readonly string[], cookedOn: string) =>
  queryOptions({
    queryKey: [...dishKey(dishId), 'correction-preview', cookedOn, ...portionIds],
    queryFn: async ({ signal }) => {
      const params = { path: { dish_id: dishId }, query: { cooked_on: cookedOn, portion_id: [...portionIds] } }
      const preview = await lit(client.GET('/api/v1/dishes/{dish_id}/correction-preview', { params, signal }))
      return preview.released_meals
    },
    // Comme le choix des parts : relu à chaque « Combien ? », la semaine a pu changer.
    gcTime: 0,
  })

const REFUSALS = ['parts_changees', 'part_non_eligible', 'annulation_trop_tard', 'repas_change', 'repas_deja_note'] as const
export type GestureRefusal = (typeof REFUSALS)[number]

const isRefusal = (code: unknown): code is GestureRefusal => REFUSALS.includes(code as GestureRefusal)

/**
 * Un geste ou une annulation refusé (`409`), rien n'est écrit : le refus porte la fiche relue, à montrer sans relire ;
 * `part_non_eligible`, pourquoi les parts refusent le geste.
 */
export class GestureRefused extends ErreurApi {
  override readonly name: string = 'GestureRefused'
  readonly refusal: GestureRefusal
  readonly dish: DishDetail | null
  readonly reasons: readonly IneligibleReason[]

  constructor(error: ErreurApi, refusal: GestureRefusal, problem: Problem) {
    super(error)
    this.refusal = refusal
    this.dish = problem.dish ?? null
    this.reasons = (problem.parts ?? []).map((part) => part.reason)
  }
}

type Result<Data> = { data?: Data; error?: unknown; response: Response }

// `lit` ne garde d'un problème que ses champs communs : la fiche d'un refus se lit avant lui.
function refusalOf<Data>(result: Result<Data>): Result<Data> {
  const { error, response } = result
  const code = typeof error === 'object' && error !== null ? (error as Problem).code : undefined
  if (response.status === 409 && isRefusal(code)) {
    const failure = depuisReponse(response, error)
    // Seul un vrai problème (`application/problem+json`) porte un code : un corps quelconque n'est pas un refus.
    if (failure.code === code) throw new GestureRefused(failure, code, error as Problem)
  }
  return result
}

/** Le geste, tout ou rien, sur les parts montrées à leur version lue ; `write.id` et la clé se rejouent à l'identique. */
export async function writeGesture(write: GestureWrite, key: CleIdempotence): Promise<GestureDone> {
  const params = { path: { dish_id: write.dishId }, header: { 'Idempotency-Key': key } }
  const parts = [...write.parts]
  if (write.gesture === 'correct') {
    const done = await lit(client.POST('/api/v1/dishes/{dish_id}/corrections', { params, body: { parts, ...write.correction } }).then(refusalOf))
    return { gestureId: null, dish: done.dish, releasedMeals: done.released_meals, offers: [] }
  }
  const removal = async (reason: 'fewer' | 'ate_it'): Promise<GestureDone> => {
    const done = await lit(client.POST('/api/v1/dishes/{dish_id}/removals', { params, body: { parts, reason } }).then(refusalOf))
    return { gestureId: null, dish: done.dish, releasedMeals: done.released_meals, offers: [] }
  }
  if (write.gesture === 'remove') return removal('fewer')
  const body = { id: write.id, parts }
  if (write.gesture === 'eat' || write.gesture === 'ate_expired') {
    // Une part à jeter mangée il y a plus de 7 jours n'a plus de repas où se noter : elle se retire, sans être comptée jetée.
    if (write.meal === null) return removal('ate_it')
    const { day, meal } = write.meal
    // Un autre plat prévu à ce repas redevient libre (§ 9) ; seules les parts à jeter demandent `expired_ok`.
    const eating = { ...body, day, meal, part_fate: 'fridge' as const, expired_ok: write.gesture === 'ate_expired' }
    const done = await lit(client.POST('/api/v1/dishes/{dish_id}/eatings', { params, body: eating }).then(refusalOf))
    return { gestureId: null, dish: done.dish, releasedMeals: done.lost_meals, offers: [] }
  }
  if (write.gesture === 'take_out') {
    const done = await lit(client.POST('/api/v1/dishes/{dish_id}/take-outs', { params, body }).then(refusalOf))
    return { gestureId: done.gesture_id, dish: done.dish, releasedMeals: done.released_meals, offers: done.offers }
  }
  const done = await lit(
    write.gesture === 'discard'
      ? client.POST('/api/v1/dishes/{dish_id}/discards', { params, body }).then(refusalOf)
      : client.POST('/api/v1/dishes/{dish_id}/freezings', { params, body: { ...body, release_planned: write.releasePlanned } }).then(refusalOf),
  )
  return { gestureId: done.gesture_id, dish: done.dish, releasedMeals: done.released_meals, offers: [] }
}

/** « Annuler » un geste par son identifiant ; rejouée, la même réponse. */
export const cancelGesture = (gestureId: string, key: CleIdempotence) =>
  lit(
    client
      .POST('/api/v1/gestures/{gesture_id}/cancellations', { params: { path: { gesture_id: gestureId }, header: { 'Idempotency-Key': key } } })
      .then(refusalOf),
  )

/** « Et ta part de lasagnes ? » : le devenir d'une part prévue qu'on n'a pas mangée, à sa version lue. `answer.id` et la clé se rejouent. */
export const answerPortionFate = (portionId: string, answer: PortionFateAnswer, key: CleIdempotence) =>
  lit(
    client
      .POST('/api/v1/parts/{portion_id}/fates', { params: { path: { portion_id: portionId }, header: { 'Idempotency-Key': key } }, body: answer })
      .then(refusalOf),
  )
