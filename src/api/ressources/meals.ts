import { queryOptions } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import { depuisReponse, ErreurApi } from '../erreurs'
import type { CleIdempotence } from '../idempotence'
import type { components, paths } from '../meals-schema'

/*
 * Changer un repas (S3) : les plats qu'on peut y poser, le changement lui-même, et le déplacement d'une carte. Les routes ne sont pas
 * encore dans le contrat épinglé : leurs types viennent de `meals-schema.d.ts`, et ce transtypage disparaît au `contrat:sync` qui les
 * apporte. D'ici là, elles ne sont pas non plus dans `routes-protegees.ts`.
 */
const mealsClient = client as unknown as Client<paths>

export type MealChoice = components['schemas']['MealChoice']
export type MealChange = components['schemas']['MealChange']
export type MealGuest = components['schemas']['MealGuest']
export type GuestPlan = MealGuest['plan']
export type MealChanged = components['schemas']['MealChanged']
export type MealConsequence = MealChanged['consequences'][number]
export type WeekPatch = MealChanged['week_patch']
export type MealMove = components['schemas']['MealMove']
export type MealMoveEnd = MealMove['from']
export type MealMoved = components['schemas']['MealMoved']
type Problem = components['schemas']['ProblemeDuChangement']

/** Les refus dont l'écran sait quoi dire : le serveur n'a rien écrit, et le dit avec ce qu'il faut pour le montrer. */
const REFUSALS = ['semaine_changee', 'repas_note', 'plus_de_part', 'trop_tard', 'repas_passe', 'cible_impossible'] as const
export type RefusalCode = (typeof REFUSALS)[number]

const isRefusal = (code: unknown): code is RefusalCode => REFUSALS.includes(code as RefusalCode)

/**
 * Un changement ou un déplacement refusé (`409` ou `422`), rien n'est écrit. Un `409` porte la semaine relue, à montrer sans relire ;
 * `plus_de_part` et `repas_note`, les convives en cause ; `plus_de_part` et `trop_tard`, le plat ; `trop_tard`, la date de ses parts.
 */
export class MealRefused extends ErreurApi {
  override readonly name: string = 'MealRefused'
  readonly refusal: RefusalCode
  readonly weekPatch: WeekPatch | null
  readonly personIds: readonly string[]
  readonly dishId: string | null
  readonly dueOn: string | null

  constructor(error: ErreurApi, refusal: RefusalCode, problem: Problem) {
    super(error)
    this.refusal = refusal
    this.weekPatch = problem.week_patch ?? null
    this.personIds = problem.person_ids ?? []
    this.dishId = problem.dish_id ?? null
    this.dueOn = problem.due_on ?? null
  }
}

type Result<Data> = { data?: Data; error?: unknown; response: Response }

// `lit` ne garde d'un problème que ses champs communs : la semaine, les convives et le plat d'un refus se lisent avant lui.
function refusalOf<Data>(result: Result<Data>): Result<Data> {
  const { error, response } = result
  const code = typeof error === 'object' && error !== null ? (error as Problem).code : undefined
  if ((response.status === 409 || response.status === 422) && isRefusal(code)) {
    const failure = depuisReponse(response, error)
    // Seul un vrai problème (`application/problem+json`) porte un code : un corps quelconque n'est pas un refus.
    if (failure.code === code) throw new MealRefused(failure, code, error as Problem)
  }
  return result
}

/** Les plats qui ont une part libre et bonne pour ce repas, le frigo d'abord ; la part de chacun est celle que `personId` recevrait. */
export const mealChoicesOptions = (day: string, meal: MealChange['meal'], personId: string) =>
  queryOptions({
    queryKey: ['meal-choices', day, meal, personId],
    queryFn: ({ signal }) => lit(mealsClient.GET('/api/v1/meal-choices', { params: { query: { day, meal, person_id: personId } }, signal })),
    // Les parts libres changent à chaque repas posé : la liste se relit à chaque ouverture, rien n'est gardé.
    gcTime: 0,
  })

/** Le changement d'un repas, tout ou rien : `change.id` et la clé naissent au toucher, et se rejouent à l'identique. */
export const changeMeal = (change: MealChange, key: CleIdempotence) =>
  lit(mealsClient.POST('/api/v1/meal-changes', { params: { header: { 'Idempotency-Key': key } }, body: change }).then(refusalOf))

/** Le déplacement d'une carte sur un autre repas, tout ou rien : ce qui y était prévu prend sa place. `move.id` et la clé se rejouent. */
export const moveMeal = (move: MealMove, key: CleIdempotence) =>
  lit(mealsClient.POST('/api/v1/meal-moves', { params: { header: { 'Idempotency-Key': key } }, body: move }).then(refusalOf))
