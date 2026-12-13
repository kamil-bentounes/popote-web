import { queryOptions } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import { depuisReponse, ErreurApi } from '../erreurs'
import type { CleIdempotence } from '../idempotence'
import type { components, paths } from '../day-schema'

/*
 * Le détail d'un jour (S5) : ses trois blocs et ses jauges, pour moi ou l'autre membre du foyer ; changer la quantité d'une ligne, la
 * retirer. Les routes ne sont pas encore dans le contrat épinglé : leurs types viennent de `day-schema.d.ts`, et ce transtypage
 * disparaît au `contrat:sync` qui les apporte. D'ici là, elles ne sont pas non plus dans `routes-protegees.ts`.
 */
const dayClient = client as unknown as Client<paths>

export type Day = components['schemas']['Day']
export type DayLine = components['schemas']['DayLine']
export type DayGauges = components['schemas']['DayGauges']
export type LineQuantity = NonNullable<DayLine['quantity']>
export type LineChanged = components['schemas']['LineChanged']
export type LineRemoved = components['schemas']['LineRemoved']
export type RestoredPortion = NonNullable<LineRemoved['restored_portion']>
export type MealPatch = components['schemas']['MealPatch']
type NotedLine = LineChanged['line']

/** Toutes les journées lues : une écriture qui touche les repas les fait relire. */
export const daysKey = ['day'] as const

export const dayOptions = (day: string, personId: string) =>
  queryOptions({
    queryKey: [...daysKey, day, personId],
    queryFn: ({ signal }) => lit(dayClient.GET('/api/v1/days/{day}', { params: { path: { day }, query: { person_id: personId } }, signal })),
  })

/** La ligne a changé depuis sa lecture (`412`, ou `409 saisie_perimee` sans elle) : l'API rend, quand elle le peut, la ligne à jour. */
export class StaleLine extends ErreurApi {
  override readonly name: string = 'StaleLine'
  readonly current: NotedLine | null

  constructor(error: ErreurApi, current: NotedLine | null) {
    super(error)
    this.current = current
  }
}

const REFUSALS = ['ligne_non_modifiable', 'saisie_non_derniere', 'part_plus_disponible', 'cible_impossible'] as const
export type LineRefusal = (typeof REFUSALS)[number]

const isRefusal = (code: unknown): code is LineRefusal => REFUSALS.includes(code as LineRefusal)

/** Une écriture refusée pour une raison que l'écran dit (`409`, `422 cible_impossible`) : rien n'est écrit. */
export class LineRefused extends ErreurApi {
  override readonly name: string = 'LineRefused'
  readonly refusal: LineRefusal

  constructor(error: ErreurApi, refusal: LineRefusal) {
    super(error)
    this.refusal = refusal
  }
}

type Result<Data> = { data?: Data; error?: unknown; response: Response }

// `lit` ne garde d'un problème que ses champs communs : la ligne à jour d'un `412` se lit avant lui.
function refusalOf<Data>(result: Result<Data>): Result<Data> {
  const { error, response } = result
  if (response.ok || typeof error !== 'object' || error === null) return result
  const failure = depuisReponse(response, error)
  // Seul un vrai problème (`application/problem+json`) porte un code : un corps quelconque n'est pas un refus.
  if (failure.code === undefined) return result
  if (response.status === 412 || failure.code === 'saisie_perimee') {
    throw new StaleLine(failure, 'current' in error ? ((error.current as NotedLine | null) ?? null) : null)
  }
  if ((response.status === 409 || response.status === 422) && isRefusal(failure.code)) throw new LineRefused(failure, failure.code)
  return result
}

const ifMatch = (version: number) => `"v${version}"`

/** Change la quantité d'une ligne, à sa version lue ; rejouée sous la même clé, la même réponse. */
export const changeLine = (line: { line_id: string; line_version: number }, quantity: LineQuantity, key: CleIdempotence) =>
  lit(
    dayClient
      .PATCH('/api/v1/meal-lines/{line_id}', {
        params: { path: { line_id: line.line_id }, header: { 'If-Match': ifMatch(line.line_version), 'Idempotency-Key': key } },
        body: { quantity },
      })
      .then(refusalOf),
  )

/** Retire une ligne, à sa version lue : une part mangée revient à son état d'avant. */
export const removeLine = (line: { line_id: string; line_version: number }, key: CleIdempotence) =>
  lit(
    dayClient
      .POST('/api/v1/meal-lines/{line_id}/removals', {
        params: { path: { line_id: line.line_id }, header: { 'Idempotency-Key': key } },
        body: { line_version: line.line_version },
      })
      .then(refusalOf),
  )
