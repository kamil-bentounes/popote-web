import { queryOptions, useQuery } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

// La liste de courses du foyer (spec du monde Cuisiner, § 9).

export type ShoppingList = components['schemas']['ShoppingList']
export type ShoppingLine = components['schemas']['ShoppingLine']
export type Aisle = components['schemas']['AisleLines']['aisle']
export type Quantity = components['schemas']['Quantity-Output']
export type CheckedLine = components['schemas']['CheckedLine']
export type UncheckedLine = components['schemas']['UncheckedLine']
export type AtHomeOut = components['schemas']['AtHomeOut']
export type NewItem = components['schemas']['NewItem']
export type AddedLine = components['schemas']['AddedLine']
export type RemovedLine = components['schemas']['RemovedLine']
export type RecipeToRemove = components['schemas']['RecipeToRemove']
export type RecurringLine = components['schemas']['RecurringLine']
export type MovedLine = components['schemas']['MovedLine']

export type NotFoundChoice = components['schemas']['NotFoundChoice']['choice']
export type NotFoundLine = components['schemas']['NotFoundLine']
export type Proposal = components['schemas']['Proposal']
export type SubstitutedLine = components['schemas']['SubstitutedLine']
export type AtHomeLine = components['schemas']['AtHomeLine']
export type CompletionMode = components['schemas']['ShoppingCompletion']['mode']
export type FinishedShopping = components['schemas']['FinishedShopping']

// Quinze secondes, et non la minute du monde Cuisiner : à deux dans le magasin, chacun voit vite ce que l'autre a coché.
const REFRESH_MS = 15_000

export const shoppingListOptions = queryOptions({
  queryKey: ['courses', 'liste'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/shopping-list', { signal })),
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

/**
 * Le geste a visé une ligne qu'une autre personne, ou un menu, vient de changer (`409 ligne_changee`, `pas_une_recette`,
 * `remplacant_refuse`) : rien n'est écrit.
 */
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
/** La ligne telle que la personne l'a vue : `If-Match` porte sa version. */
const seen = (line: ShoppingLine) => ({ path: { line_key: line.line_key }, header: { 'If-Match': ifMatch(line) } })
/** De même pour un geste rejouable : sa clé repart telle quelle à chaque reprise, et l'API ne l'écrit qu'une fois. */
const seenOnce = (line: ShoppingLine, key: CleIdempotence) => ({
  path: { line_key: line.line_key },
  header: { 'If-Match': ifMatch(line), 'Idempotency-Key': key },
})

/**
 * Cocher la ligne telle que la personne l'a vue : sa version et la quantité qu'elle affichait. Rejouer est sans danger : la même
 * clé ne prend l'article qu'une fois, et la même quantité rend `already_done`, d'ici ou d'un autre téléphone.
 */
export const checkLine = (line: ShoppingLine, taken: Quantity[], key: CleIdempotence) =>
  lit(client.PUT('/api/v1/shopping-lines/{line_key}/taken', { params: seenOnce(line, key), body: { taken } }).then(throwingChanges))

/** Décocher, à la version vue. Une ligne déjà décochée rend `already_done`. */
export const uncheckLine = (line: ShoppingLine) =>
  lit(client.DELETE('/api/v1/shopping-lines/{line_key}/taken', { params: seen(line) }).then(throwingChanges))

/** « Je n'en ai plus » sur une ligne de « Déjà chez toi ». L'API ne rend pas la liste : l'écran la relit. */
export const reportAtHomeOut = (line: ShoppingLine, key: CleIdempotence) =>
  lit(client.POST('/api/v1/shopping-lines/{line_key}/at-home-outs', { params: seenOnce(line, key) }).then(throwingChanges))

/**
 * Ajouter un article : l'API devine son rayon et ne rend pas la liste, que l'écran relit. `id` identifie le geste : rejoué, même sous
 * une autre clé, il n'ajoute rien de plus.
 */
export const addLine = (item: NewItem, key: CleIdempotence) =>
  lit(client.POST('/api/v1/shopping-lines', { params: { header: { 'Idempotency-Key': key } }, body: item }))

/** Retirer la ligne vue. Un ingrédient qu'une recette du menu demande ne se retire pas : `remove_recipe` nomme ces recettes. */
export const removeLine = (line: ShoppingLine) =>
  lit(client.DELETE('/api/v1/shopping-lines/{line_key}', { params: seen(line) }).then(throwingChanges))

/** « Le remettre à chaque fois », pour un article ajouté à la main seulement (`409 pas_a_la_main` sinon). */
export const setRecurring = (line: ShoppingLine, recurring: boolean, key: CleIdempotence) =>
  lit(client.PUT('/api/v1/shopping-lines/{line_key}/recurring', { params: seenOnce(line, key), body: { recurring } }).then(throwingChanges))

/** Ranger la ligne dans un autre rayon que celui que l'API a deviné ; elle le garde. */
export const moveLine = (line: ShoppingLine, aisle: Aisle, key: CleIdempotence) =>
  lit(client.PUT('/api/v1/shopping-lines/{line_key}/aisle', { params: seenOnce(line, key), body: { aisle } }).then(throwingChanges))

/**
 * « Pas trouvé » (§ 9.4) sur la ligne vue. `replace` n'écrit rien : il propose un remplaçant sûr, ou aucun. `without` sur un ingrédient
 * qui compte n'écrit rien non plus : `remove_recipe` nomme les recettes à retirer. L'API ne rend pas la liste : l'écran la relit.
 */
export const reportNotFound = (line: ShoppingLine, choice: NotFoundChoice, key: CleIdempotence) =>
  lit(client.POST('/api/v1/shopping-lines/{line_key}/not-found', { params: seenOnce(line, key), body: { choice } }).then(throwingChanges))

/**
 * « Remplacer » (§ 9.4) sur la ligne vue : la table des voisins d'abord, puis Popote pour un aliment qu'elle ne connaît pas. N'écrit
 * rien. `429 limite_assistant` quand Popote a atteint sa limite ; `503` (`pas_encore_possible`, `assistant_indisponible`) quand elle ne
 * peut pas chercher.
 */
export const proposeReplacement = (line: ShoppingLine) =>
  lit(client.POST('/api/v1/shopping-lines/{line_key}/replacement-proposals', { params: seen(line) }).then(throwingChanges))

/** « D'accord » au remplaçant proposé : la ligne lui laisse sa place. Un remplaçant qui n'est plus sûr rend `409 remplacant_refuse`. */
export const substitute = (line: ShoppingLine, proposal: Proposal, key: CleIdempotence) =>
  lit(
    client
      .POST('/api/v1/shopping-lines/{line_key}/substitutions', { params: seenOnce(line, key), body: { food_id: proposal.food_id } })
      .then(throwingChanges),
  )

/** « Non, j'en ai » au lieu de retirer les recettes : la ligne passe dans « Déjà chez toi », sans rien ajouter au placard. */
export const keepAtHome = (line: ShoppingLine, key: CleIdempotence) =>
  lit(client.PUT('/api/v1/shopping-lines/{line_key}/at-home', { params: seenOnce(line, key) }).then(throwingChanges))

/** « J'ai fini » (§ 9.5) pour une session : `blocking` nomme les lignes qui la retiennent encore, chacune une question à poser. */
export const finishShopping = (sessionId: string, mode: CompletionMode, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/cooking-sessions/{id}/shopping-completions', {
      params: { path: { id: sessionId }, header: { 'Idempotency-Key': key } },
      body: { mode },
    }),
  )
