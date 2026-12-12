import { queryOptions, useQuery, useSuspenseQuery, type QueryClient } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import type { components as cookingComponents, paths as cookingPaths } from '../cooking-schema'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

/*
 * Le monde Cuisiner (spec du monde Cuisiner, § 3 à § 5) : son état (les sessions ouvertes, la bulle, les minuteurs qui sonnent) et ses
 * sessions. Les routes encore absentes du contrat épinglé (ici, l'état et les recettes d'une session) ont leurs types dans
 * `cooking-schema.d.ts` et passent par `pendingClient` : ce transtypage disparaît au `contrat:sync` qui les apporte. D'ici là, elles ne
 * sont pas non plus dans `routes-protegees.ts` : une 401 sur l'une d'elles n'ouvre pas « session expirée ».
 */
const pendingClient = client as unknown as Client<cookingPaths>

export type CookingState = cookingComponents['schemas']['CookingState']
export type CookingBubble = CookingState['bubble']
export type OpenSession = cookingComponents['schemas']['OpenSession']
export type CookingSession = components['schemas']['CookingSession']
export type SessionState = CookingSession['state']
export type SessionRecipe = CookingSession['recipes'][number]

/** Les parts que vise une session (§ 4.3), de 1 à 40 ; une recette retenue en a de 1 à 20, comme à la fiche (`SERVINGS_MAX`). */
export const TARGET_MIN = 1
export const TARGET_MAX = 40

// Une minute, comme l'accueil : deux téléphones voient le travail de l'autre sans relire à chaque seconde.
const REFRESH_MS = 60_000

/** L'état du monde : relu toutes les minutes tant que l'écran est visible, et à chaque retour sur la fenêtre ou sur l'écran. */
export const cookingStateOptions = queryOptions({
  queryKey: ['cuisiner', 'etat'],
  queryFn: ({ signal }) => lit(pendingClient.GET('/api/v1/cooking/state', { signal })),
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
 * Ouvrir une session au menu. L'identifiant vient de l'écran : le renvoyer rend la session déjà ouverte. Avec `reuse`, l'API propose
 * plutôt le menu déjà ouvert du foyer (`409 session_au_menu_existe`, avec son `id`).
 */
export const createSession = (id: string, target: number, reuse: boolean, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/cooking-sessions', {
      params: { header: { 'Idempotency-Key': key } },
      body: { id, target_servings: target, reuse },
    }),
  )

/** Retenir une recette au menu, au bout de la liste, avec ses parts. */
export const retainRecipe = (id: string, recipeId: string, servings: number, key: CleIdempotence) =>
  lit(
    pendingClient.POST('/api/v1/cooking-sessions/{id}/recipes', {
      params: { path: { id }, header: { 'Idempotency-Key': key } },
      body: { recipe_id: recipeId, servings },
    }),
  )

/** Les parts d'une recette retenue, à la version lue de la session. */
export const changeRecipeServings = (id: string, recipeId: string, servings: number, version: number, key: CleIdempotence) =>
  lit(
    pendingClient.PATCH('/api/v1/cooking-sessions/{id}/recipes/{recipe_id}', {
      params: { path: { id, recipe_id: recipeId }, header: { 'If-Match': ifMatch(version), 'Idempotency-Key': key } },
      body: { servings },
    }),
  )

/** Retirer une recette du menu, à la version lue de la session. */
export const removeRecipe = (id: string, recipeId: string, version: number) =>
  lit(
    pendingClient.DELETE('/api/v1/cooking-sessions/{id}/recipes/{recipe_id}', {
      params: { path: { id, recipe_id: recipeId }, header: { 'If-Match': ifMatch(version) } },
    }),
  )
