import { queryOptions, useQuery, useSuspenseQuery, type QueryClient } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import { estRefus } from '../erreurs'
import { nouvelleCle, type CleIdempotence } from '../idempotence'
import type { components } from '../schema'

/*
 * Le monde Cuisiner (spec du monde Cuisiner, § 3 à § 5) : son état (les sessions ouvertes, la bulle, les minuteurs qui sonnent) et ses
 * sessions.
 */

export type CookingState = components['schemas']['CookingState']
export type CookingBubble = CookingState['bubble']
export type OpenSession = components['schemas']['OpenSession']
export type CookingSession = components['schemas']['CookingSession']
export type SessionState = CookingSession['state']
export type SessionRecipe = CookingSession['recipes'][number]

/** Les parts que vise une session (§ 4.3), de 1 à 40 ; une recette retenue en a de 1 à 20, comme à la fiche (`SERVINGS_MAX`). */
export const TARGET_MIN = 1
export const TARGET_MAX = 40

export const isTarget = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= TARGET_MIN && (value as number) <= TARGET_MAX

// Une minute, comme l'accueil : deux téléphones voient le travail de l'autre sans relire à chaque seconde.
const REFRESH_MS = 60_000

/** L'état du monde : relu toutes les minutes tant que l'écran est visible, et à chaque retour sur la fenêtre ou sur l'écran. */
export const cookingStateOptions = queryOptions({
  queryKey: ['cuisiner', 'etat'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/cooking/state', { signal })),
  staleTime: 0,
  refetchInterval: REFRESH_MS,
  refetchOnWindowFocus: 'always',
})

/**
 * Sans suspendre : Popote, sa bulle et « Nouvelle session » s'affichent avant la réponse. Une première lecture en panne remonte à la
 * frontière d'erreur de la route ; une relecture en panne garde l'écran déjà lu.
 */
export function useCookingState() {
  return useQuery({ ...cookingStateOptions, throwOnError: (_error, query) => query.state.data === undefined })
}

export const sessionOptions = (id: string) =>
  queryOptions({
    queryKey: ['cuisiner', 'session', id],
    queryFn: ({ signal }) => lit(client.GET('/api/v1/cooking-sessions/{id}', { params: { path: { id } }, signal })),
    staleTime: 0,
    refetchInterval: REFRESH_MS,
    refetchOnWindowFocus: 'always',
  })

/** La session est lue par la route avant l'écran : son état choisit l'étape montrée. */
export const useSession = (id: string) => useSuspenseQuery(sessionOptions(id)).data

/** L'état et la session lus de nouveau, après une écriture : la bulle, les cartes et l'étape suivent ce que l'API garde. */
export function rereadCooking(queryClient: QueryClient, id: string) {
  void queryClient.invalidateQueries({ queryKey: cookingStateOptions.queryKey })
  return queryClient.invalidateQueries({ queryKey: sessionOptions(id).queryKey })
}

const ifMatch = (version: number) => `"v${version}"`

/** Annuler une session avant la cuisine. Rejouer est sans danger : une session déjà annulée est rendue telle quelle. */
export const cancelSession = (id: string, key: CleIdempotence) =>
  lit(client.POST('/api/v1/cooking-sessions/{id}/cancellations', { params: { path: { id }, header: { 'Idempotency-Key': key } } }))

/** « C'est pour quand ? » : le jour prévu, ou aucun (`null`), à la version lue. */
export const patchSessionDay = (id: string, day: string | null, version: number, key: CleIdempotence) =>
  lit(
    client.PATCH('/api/v1/cooking-sessions/{id}', {
      params: { path: { id }, header: { 'If-Match': ifMatch(version), 'Idempotency-Key': key } },
      body: { day },
    }),
  )

/**
 * Ouvrir une session au menu, pour `day` ou, sans jour, pour celui où elle naît. L'identifiant vient de l'écran : le renvoyer rend la
 * session déjà ouverte. Avec `reuse`, l'API propose plutôt le menu déjà ouvert du foyer (`409 session_au_menu_existe`, avec son `id`).
 */
export const createSession = (id: string, target: number, day: string | null, reuse: boolean, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/cooking-sessions', {
      params: { header: { 'Idempotency-Key': key } },
      body: { id, target_servings: target, day, reuse },
    }),
  )

/** Retenir une recette au menu, au bout de la liste, avec ses parts. */
export const retainRecipe = (id: string, recipeId: string, servings: number, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/cooking-sessions/{id}/recipes', {
      params: { path: { id }, header: { 'Idempotency-Key': key } },
      body: { recipe_id: recipeId, servings },
    }),
  )

/** Les parts d'une recette retenue, à la version lue de la session. */
export const changeRecipeServings = (id: string, recipeId: string, servings: number, version: number, key: CleIdempotence) =>
  lit(
    client.PATCH('/api/v1/cooking-sessions/{id}/recipes/{recipe_id}', {
      params: { path: { id, recipe_id: recipeId }, header: { 'If-Match': ifMatch(version), 'Idempotency-Key': key } },
      body: { servings },
    }),
  )

/** Retirer une recette du menu, à la version lue de la session. */
export const removeRecipe = (id: string, recipeId: string, version: number) =>
  lit(
    client.DELETE('/api/v1/cooking-sessions/{id}/recipes/{recipe_id}', {
      params: { path: { id, recipe_id: recipeId }, header: { 'If-Match': ifMatch(version) } },
    }),
  )

/**
 * « Je les enlève » (§ 11.4) : en cuisine, les recettes qu'un appareil pris fait attendre quittent le menu l'une après l'autre, chacune à
 * la version que rend la précédente. Une recette déjà retirée, ailleurs ou par un envoi rejoué, est faite ; une recette commencée
 * entre-temps reste au menu et arrête là (`started`).
 */
export async function removeWaitingRecipes(queryClient: QueryClient, id: string, recipeIds: readonly string[]): Promise<'removed' | 'started'> {
  let { version } = await queryClient.fetchQuery(sessionOptions(id))
  for (const recipeId of recipeIds) {
    try {
      const session = await removeRecipe(id, recipeId, version)
      queryClient.setQueryData(sessionOptions(id).queryKey, session)
      version = session.version
    } catch (error) {
      if (estRefus(error, 409, 'recette_commencee')) return 'started'
      if (!estRefus(error, 404, 'recette_introuvable')) throw error
      // La session a avancé sans cet envoi : la suivante part de sa version relue.
      version = (await queryClient.fetchQuery(sessionOptions(id))).version
    }
  }
  return 'removed'
}

/**
 * « On passe aux courses » d'un menu choisi à la main (§ 6.3) : les recettes retenues, telles quelles, à la version lue de la session.
 * `gesture`, tiré à l'appui, rejoue la même validation ; un menu déjà validé ne s'écrit pas une seconde fois.
 */
export const confirmRetainedMenu = (id: string, version: number, gesture: string) =>
  lit(
    client.POST('/api/v1/cooking-sessions/{id}/menu-confirmations', {
      params: { path: { id }, header: { 'If-Match': ifMatch(version), 'Idempotency-Key': nouvelleCle(() => gesture) } },
      body: { key: gesture },
    }),
  )
