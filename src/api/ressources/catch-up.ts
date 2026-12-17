import { queryOptions } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import { depuisReponse, ErreurApi } from '../erreurs'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

/*
 * Rattraper les repas passés et pas notés (S4) : les cartes, leurs réponses, et « Je ne note pas ce jour ».
 */
export type CatchUpCard = components['schemas']['CatchUpCard']
export type CatchUpAnswer = components['schemas']['CatchUpAnswer']
export type CatchUpAnswered = components['schemas']['CatchUpAnswered']
export type PartFate = NonNullable<CatchUpAnswer['part_fate']>
export type MealOffer = components['schemas']['MealOffer']
export type IneligibleReason = components['schemas']['IneligiblePortion']['reason']
type WeekPatch = CatchUpAnswered['week_patch']
type Problem = components['schemas']['ProblemeDuRattrapage']

/**
 * Les cartes d'un membre du foyer (soi compris), de la plus ancienne à la plus récente ; avec `only`, la carte de ce seul repas, même
 * laissé en « Je ne sais plus ». Elles changent à chaque réponse : rien n'est gardé. La clé d'un seul repas est sous celle du membre :
 * relire ses cartes la relit aussi.
 */
export const catchUpOptions = (personId: string, only?: Pick<CatchUpCard, 'day' | 'meal'>) =>
  queryOptions({
    queryKey: only === undefined ? ['catch-up', personId] : ['catch-up', personId, only.day, only.meal],
    queryFn: ({ signal }) =>
      lit(client.GET('/api/v1/me/catch-up', { params: { query: { for_person_id: personId, day: only?.day, meal: only?.meal } }, signal })),
    gcTime: 0,
  })

const REFUSALS = ['semaine_changee', 'repas_note', 'plus_de_part', 'part_non_eligible', 'cible_impossible'] as const
export type CatchUpRefusal = (typeof REFUSALS)[number]

const isRefusal = (code: unknown): code is CatchUpRefusal => REFUSALS.includes(code as CatchUpRefusal)

/**
 * Une réponse refusée (`409`, ou `422 cible_impossible`), rien n'est écrit. Un `409` porte la semaine relue ; `plus_de_part`, le plat ;
 * `part_non_eligible`, pourquoi la part prévue refuse son devenir.
 */
export class CatchUpRefused extends ErreurApi {
  override readonly name: string = 'CatchUpRefused'
  readonly refusal: CatchUpRefusal
  readonly weekPatch: WeekPatch | null
  readonly reasons: readonly IneligibleReason[]

  constructor(error: ErreurApi, refusal: CatchUpRefusal, problem: Problem) {
    super(error)
    this.refusal = refusal
    this.weekPatch = problem.week_patch ?? null
    this.reasons = (problem.parts ?? []).map((part) => part.reason)
  }
}

type Result<Data> = { data?: Data; error?: unknown; response: Response }

// `lit` ne garde d'un problème que ses champs communs : la semaine et les raisons d'un refus se lisent avant lui.
function refusalOf<Data>(result: Result<Data>): Result<Data> {
  const { error, response } = result
  const code = typeof error === 'object' && error !== null ? (error as Problem).code : undefined
  if ((response.status === 409 || response.status === 422) && isRefusal(code)) {
    const failure = depuisReponse(response, error)
    // Seul un vrai problème (`application/problem+json`) porte un code : un corps quelconque n'est pas un refus.
    if (failure.code === code) throw new CatchUpRefused(failure, code, error as Problem)
  }
  return result
}

/** La réponse à une carte, à la version lue de sa case : `answer.id` et la clé naissent au toucher, et se rejouent à l'identique. */
export const answerCatchUp = (answer: CatchUpAnswer, key: CleIdempotence) =>
  lit(client.POST('/api/v1/catch-up-answers', { params: { header: { 'Idempotency-Key': key } }, body: answer }).then(refusalOf))

/** « Je ne note pas ce jour » : pour soi seulement, d'aujourd'hui à 7 jours en arrière ; rejoué, rien ne change. */
export const skipDay = (day: string, key: CleIdempotence) =>
  lit(client.PUT('/api/v1/me/day-marks/{day}', { params: { path: { day }, header: { 'Idempotency-Key': key } } }))

/** « Je le note finalement » : le jour revient dans les cartes. */
export const unskipDay = (day: string) => lit(client.DELETE('/api/v1/me/day-marks/{day}', { params: { path: { day } } }))
