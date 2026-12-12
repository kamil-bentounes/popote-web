import { queryOptions, useQuery } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components, paths } from '../shopping-schema'

/*
 * La liste de courses du foyer (spec du monde Cuisiner, § 9). Ces routes ne sont pas encore dans le contrat épinglé : leurs types
 * viennent de `shopping-schema.d.ts`, et ce transtypage disparaît au `contrat:sync` qui les apporte. D'ici là, elles ne sont pas non
 * plus dans `routes-protegees.ts` : une 401 sur l'une d'elles n'ouvre pas « session expirée ».
 */
const shoppingClient = client as unknown as Client<paths>

export type ShoppingList = components['schemas']['ShoppingList']
export type ShoppingLine = components['schemas']['ShoppingLine']
export type Aisle = components['schemas']['AisleLines']['aisle']
export type Quantity = components['schemas']['Quantity']
export type CheckedLine = components['schemas']['CheckedLine']
export type UncheckedLine = components['schemas']['UncheckedLine']
export type AtHomeOut = components['schemas']['AtHomeOut']
export type NewItem = components['schemas']['NewItem']
export type AddedLine = components['schemas']['AddedLine']
export type RemovedLine = components['schemas']['RemovedLine']
export type RecipeToRemove = components['schemas']['RecipeToRemove']
export type RecurringLine = components['schemas']['RecurringLine']
export type MovedLine = components['schemas']['MovedLine']

// Quinze secondes, et non la minute du monde Cuisiner : à deux dans le magasin, chacun voit vite ce que l'autre a coché.
const REFRESH_MS = 15_000

export const shoppingListOptions = queryOptions({
  queryKey: ['courses', 'liste'],
  queryFn: ({ signal }) => lit(shoppingClient.GET('/api/v1/shopping-list', { signal })),
  staleTime: 0,
  refetchInterval: REFRESH_MS,
  refetchOnWindowFocus: 'always',
})

/**
 * Sans suspendre : Popote et sa bulle s'affichent avant la réponse. Une première lecture en panne remonte à la frontière d'erreur de la
 * route ; une relecture en panne (hors ligne, dans le magasin) garde la liste déjà lue.
 */
export function useShoppingList() {
  return useQuery({ ...shoppingListOptions, throwOnError: (_error, query) => query.state.data === undefined })
}

/** Le geste a visé une ligne qu'une autre personne, ou un menu, vient de changer (`409 ligne_changee`) : rien n'est écrit. */
export class LineChanged extends Error {
  override readonly name = 'LineChanged'
  readonly code: string
  readonly list: ShoppingList

  constructor(code: string, list: ShoppingList) {
    super(`ligne changée : ${code}`)
    this.code = code
    this.list = list
  }
}

/** Un `409` qui rend la liste à jour devient `LineChanged` ; un `409` sans elle (le premier envoi tourne encore) reste une `ErreurApi`. */
function throwingChanges<Result extends { response: Response; error?: unknown }>(result: Result): Result {
  const problem = result.error
  if (result.response.status !== 409 || typeof problem !== 'object' || problem === null) return result
  if (!('code' in problem) || !('shopping_list' in problem)) return result
  const { code, shopping_list: list } = problem
  if (typeof code === 'string' && typeof list === 'object' && list !== null) throw new LineChanged(code, list as ShoppingList)
  return result
}

const ifMatch = (line: ShoppingLine) => `"v${line.version}"`
const target = (line: ShoppingLine) => ({ path: { line_key: line.line_key }, header: { 'If-Match': ifMatch(line) } })

/**
 * Cocher la ligne telle que la personne l'a vue : sa version et la quantité qu'elle affichait. Rejouer est sans danger : la même
 * quantité rend `already_done`, d'ici ou d'un autre téléphone.
 */
export const checkLine = (line: ShoppingLine, taken: Quantity[]) =>
  lit(shoppingClient.PUT('/api/v1/shopping-lines/{line_key}/taken', { params: target(line), body: { taken } }).then(throwingChanges))

/** Décocher, à la version vue. Une ligne déjà décochée rend `already_done`. */
export const uncheckLine = (line: ShoppingLine) =>
  lit(shoppingClient.DELETE('/api/v1/shopping-lines/{line_key}/taken', { params: target(line) }).then(throwingChanges))

/** « Je n'en ai plus » sur une ligne de « Déjà chez toi ». L'API ne rend pas la liste : l'écran la relit. */
export const reportAtHomeOut = (line: ShoppingLine, key: CleIdempotence) =>
  lit(
    shoppingClient
      .POST('/api/v1/shopping-lines/{line_key}/at-home-outs', {
        params: { path: { line_key: line.line_key }, header: { 'If-Match': ifMatch(line), 'Idempotency-Key': key } },
      })
      .then(throwingChanges),
  )

/**
 * Ajouter un article : l'API devine son rayon et ne rend pas la liste, que l'écran relit. `id` identifie le geste : rejoué, même sous
 * une autre clé, il n'ajoute rien de plus.
 */
export const addLine = (item: NewItem, key: CleIdempotence) =>
  lit(shoppingClient.POST('/api/v1/shopping-lines', { params: { header: { 'Idempotency-Key': key } }, body: item }))

/** Retirer la ligne vue. Un ingrédient qu'une recette du menu demande ne se retire pas : `remove_recipe` nomme ces recettes. */
export const removeLine = (line: ShoppingLine) =>
  lit(shoppingClient.DELETE('/api/v1/shopping-lines/{line_key}', { params: target(line) }).then(throwingChanges))

/** « Le remettre à chaque fois », pour un article ajouté à la main seulement (`409 pas_a_la_main` sinon). */
export const setRecurring = (line: ShoppingLine, recurring: boolean) =>
  lit(shoppingClient.PUT('/api/v1/shopping-lines/{line_key}/recurring', { params: target(line), body: { recurring } }).then(throwingChanges))

/** Ranger la ligne dans un autre rayon que celui que l'API a deviné ; elle le garde. */
export const moveLine = (line: ShoppingLine, aisle: Aisle) =>
  lit(shoppingClient.PUT('/api/v1/shopping-lines/{line_key}/aisle', { params: target(line), body: { aisle } }).then(throwingChanges))
