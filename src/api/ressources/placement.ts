import { queryOptions } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import { depuisReponse, ErreurApi } from '../erreurs'
import type { CleIdempotence } from '../idempotence'
import type { components, paths } from '../placement-schema'

/*
 * Le placement des parts (S2) : la proposition, son écriture, la réponse « Je change » ou « Je le fais », et les repas que chacun veut
 * voir remplis. Les routes ne sont pas encore dans le contrat épinglé : leurs types viennent de `placement-schema.d.ts`, et ce
 * transtypage disparaît au `contrat:sync` qui les apporte. D'ici là, elles ne sont pas non plus dans `routes-protegees.ts`.
 */
const placementClient = client as unknown as Client<paths>

export type PlacementProposal = components['schemas']['PlacementProposal']
export type ProposedAssignment = components['schemas']['ProposedAssignment']
export type NewPlacement = components['schemas']['NewPlacement']
export type PlacementWritten = components['schemas']['PlacementWritten']
export type PlacementChoice = components['schemas']['PlacementAnswer']['choice']
export type FillMeals = components['schemas']['FillMeals']
type Problem = components['schemas']['ProblemeDuPlacement']

/**
 * `409 semaine_changee` : un repas ou une part de la proposition a bougé, le serveur n'a rien écrit. Il rend la semaine du jour, les parts
 * neuves et sa nouvelle proposition (nulle quand il n'a pas pu la refaire : elle se relit).
 */
export class WeekChanged extends ErreurApi {
  override readonly name: string = 'WeekChanged'
  readonly written: Pick<PlacementWritten, 'week_patch' | 'fresh'> | null
  readonly proposal: PlacementProposal | null

  constructor(error: ErreurApi, problem: Problem) {
    super(error)
    this.written = problem.week_patch != null && problem.fresh != null ? { week_patch: problem.week_patch, fresh: problem.fresh } : null
    this.proposal = problem.proposal ?? null
  }
}

type Result<Data> = { data?: Data; error?: unknown; response: Response }

// `lit` ne garde d'un problème que ses champs communs : la semaine et la proposition du 409 se lisent avant lui.
function weekChangedOf<Data>(result: Result<Data>): Result<Data> {
  const { error, response } = result
  if (response.status === 409 && typeof error === 'object' && error !== null && (error as Problem).code === 'semaine_changee') {
    throw new WeekChanged(depuisReponse(response, error), error as Problem)
  }
  return result
}

/** La proposition, de tout ce qui est libre ; ou, avec `dishId`, des seules parts de ce plat (« Place-les »). */
export const readProposal = (dishId: string | null) =>
  lit(placementClient.GET('/api/v1/me/placement-proposal', { params: { query: dishId === null ? {} : { dish_id: dishId } } }))

/** « Ça me va » : `placement.id` et la clé naissent au toucher, et se rejouent à l'identique. */
export const writePlacement = (placement: NewPlacement, key: CleIdempotence) =>
  lit(placementClient.POST('/api/v1/me/placements', { params: { header: { 'Idempotency-Key': key } }, body: placement }).then(weekChangedOf))

/** « Je change » (`adjust`) ou « Je le fais » (`manual`) : les parts neuves vues ne reviennent plus dans la bulle. */
export const answerPlacement = (answer: { id: string; choice: PlacementChoice; fresh_cursor: string | null }, key: CleIdempotence) =>
  lit(placementClient.POST('/api/v1/me/placement-answers', { params: { header: { 'Idempotency-Key': key } }, body: answer }))

/**
 * Le choix noté de la personne, nul tant qu'elle n'a pas répondu. Relu à chaque ouverture de « Les repas à remplir » (rien n'est gardé
 * une fois la feuille fermée) : un choix fait depuis un autre appareil ne s'y montre pas sous l'ancien.
 */
export const fillMealsOptions = queryOptions({
  queryKey: ['placement-settings'],
  queryFn: ({ signal }) => lit(placementClient.GET('/api/v1/me/placement-settings', { signal })),
  gcTime: 0,
})

/** « Je remplis quels repas ? » : le choix de la personne, que la proposition suit ensuite. Rejouer le même choix ne change rien. */
export const saveFillMeals = (fill_meals: FillMeals) => lit(placementClient.PUT('/api/v1/me/placement-settings', { body: { fill_meals } }))
