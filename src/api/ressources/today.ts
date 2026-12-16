import { queryOptions, useQuery } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

/*
 * L'écran « Aujourd'hui » (P1) : tout ce que l'accueil lit, pour le jour et le repas de Paris, la chose à faire réglée (P2) et le
 * « Jeté » annulé, la note d'un repas (P3) et son annulation (P4).
 */

export type Today = components['schemas']['Today']
export type MealRow = components['schemas']['MealRow']
export type MealPatch = components['schemas']['MealPatch']
export type NewMealEntry = components['schemas']['NewMealEntry']
export type StockDishChoice = components['schemas']['StockDishChoice']
export type MealEntryNoted = components['schemas']['MealEntryNoted']
export type ReplacementOffer = components['schemas']['ReplacementOffer']
export type EntryCancellation = components['schemas']['EntryCancellation']
export type MealEntryCancelled = components['schemas']['MealEntryCancelled']
export type Chore = NonNullable<Today['chore']>
export type ChorePatch = components['schemas']['ChorePatch']
export type ChoreResolution = components['schemas']['ChoreResolution']
/** Les choses que « Jeté » ou « Je les sors » règlent par P2 ; les autres ont leurs gestes dans la bulle du frigo (N7). */
export type ResolvableChore = Extract<Chore, { kind: ChoreResolution['kind'] }>
export type ChoreResolved = components['schemas']['ChoreResolved']
export type DiscardCancelled = components['schemas']['DiscardCancelled']

const REFRESH_MS = 60_000

/**
 * Le jour, le repas et la salutation changent pendant que l'écran est ouvert : il relit toutes les minutes tant qu'il est visible
 * (TanStack Query suspend l'intervalle quand l'onglet est caché), à chaque retour sur la fenêtre et à chaque retour sur l'écran.
 */
export const todayOptions = queryOptions({
  queryKey: ['today'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/me/today', { signal })),
  staleTime: 0,
  refetchInterval: REFRESH_MS,
  refetchOnWindowFocus: 'always',
})

/**
 * Sans suspendre : l'en-tête, la marmite et la barre s'affichent avant la réponse (spec, § 8). Une première lecture en panne remonte
 * à la frontière d'erreur de la route ; une relecture en panne garde l'écran déjà lu.
 */
export function useToday() {
  return useQuery({ ...todayOptions, throwOnError: (_error, query) => query.state.data === undefined })
}

/** P1 après une note : les clés que le repas change, l'heure du serveur en moins (P1 ne la porte pas). */
export function withPatch(state: Today, { meal_row, journey, streak, chore, worlds }: MealPatch): Today {
  return { ...state, meal_row, journey, streak, chore, worlds: { ...state.worlds, ...worlds } }
}

export const isResolvable = (chore: Chore): chore is ResolvableChore => chore.kind === 'take_out' || chore.kind === 'discard'

/** Une session à ranger ou en pause (spec du monde Cuisiner, § 14) : elle se règle dans la session, pas depuis la bulle. */
export type SessionChore = Extract<Chore, { kind: 'to_store' | 'paused' }>
export const isSessionChore = (chore: Chore): chore is SessionChore => chore.kind === 'to_store' || chore.kind === 'paused'

/** P1 après une chose réglée ou un « Jeté » annulé : la chose suivante et la tuile Frigo. */
export function withChorePatch(state: Today, { chore, worlds }: ChorePatch): Today {
  return { ...state, chore, worlds: { ...state.worlds, ...worlds } }
}

/** Le serveur a refusé l'écriture sur un état qu'il rend à jour (`today`) : rien n'est écrit, l'écran fusionne cet état. */
abstract class Conflict<Patch> extends Error {
  readonly code: string
  readonly today: Patch

  constructor(code: string, today: Patch) {
    super(`refusé sur un état à jour : ${code}`)
    this.code = code
    this.today = today
  }
}

/** Le plat a changé, le repas est déjà noté, l'autre membre a pris la dernière part, la saisie montrée n'est plus la dernière. */
export class MealConflict extends Conflict<MealPatch> {
  override readonly name = 'MealConflict'
}

/** Le « Jeté » ne s'annule plus : les 30 s du serveur sont passées. */
export class ChoreConflict extends Conflict<ChorePatch> {
  override readonly name = 'ChoreConflict'
}

/**
 * Un `409` qui rend l'état (`today`) devient le conflit de sa route ; un `409` sans état (`requete_en_cours`, le premier envoi tourne
 * encore) reste une `ErreurApi`.
 */
function throwingConflicts<Patch>(Kind: new (code: string, today: Patch) => Conflict<Patch>) {
  return <Result extends { response: Response; error?: unknown }>(result: Result): Result => {
    const problem = result.error
    if (result.response.status !== 409 || typeof problem !== 'object' || problem === null || !('code' in problem) || !('today' in problem)) return result
    const { code, today } = problem
    if (typeof code === 'string' && typeof today === 'object' && today !== null) throw new Kind(code, today as Patch)
    return result
  }
}

/** Note une saisie. L'identifiant de la saisie et la clé naissent à l'appui et ne changent plus : rejouer l'envoi ne note rien de plus. */
export function postMealEntry(entry: NewMealEntry, key: CleIdempotence): Promise<MealEntryNoted> {
  return lit(client.POST('/api/v1/me/meal-entries', { params: { header: { 'Idempotency-Key': key } }, body: entry }).then(throwingConflicts(MealConflict)))
}

/** Note une saisie sur le repas d'un membre du foyer, comme `postMealEntry` : la saisie est la sienne, notée par moi. */
export function postMemberMealEntry(personId: string, entry: NewMealEntry, key: CleIdempotence): Promise<MealEntryNoted> {
  return lit(
    client
      .POST('/api/v1/members/{person_id}/meal-entries', { params: { path: { person_id: personId }, header: { 'Idempotency-Key': key } }, body: entry })
      .then(throwingConflicts(MealConflict)),
  )
}

/**
 * Annule la saisie que la ligne montre, à la version lue. Déjà annulée, d'ici ou d'ailleurs, elle rend la même réponse, sans
 * erreur ; n'étant plus la dernière du repas, elle est refusée avec l'état à jour.
 */
export function postCancellation(entryId: string, cancellation: EntryCancellation, key: CleIdempotence): Promise<MealEntryCancelled> {
  return lit(
    client
      .POST('/api/v1/me/meal-entries/{entry_id}/cancellations', {
        params: { path: { entry_id: entryId }, header: { 'Idempotency-Key': key } },
        body: cancellation,
      })
      .then(throwingConflicts(MealConflict)),
  )
}

/**
 * Règle la chose que P1 montrait, sur ses parts. Rejouée avec la même clé, elle rend la même réponse ; une chose déjà réglée, par
 * l'autre membre par exemple, rend `already_done` et la chose suivante.
 */
export function postChoreResolution(resolution: ChoreResolution, key: CleIdempotence): Promise<ChoreResolved> {
  return lit(client.POST('/api/v1/me/chore-resolutions', { params: { header: { 'Idempotency-Key': key } }, body: resolution }))
}

/** Remet les parts d'un « Jeté » dans leur état d'avant, dans les 30 s du serveur ; plus tard, le refus rend l'état à jour. */
export function postChoreCancellation(resolutionId: string, key: CleIdempotence): Promise<DiscardCancelled> {
  return lit(
    client
      .POST('/api/v1/me/chore-resolutions/{resolution_id}/cancellations', {
        params: { path: { resolution_id: resolutionId }, header: { 'Idempotency-Key': key } },
      })
      .then(throwingConflicts(ChoreConflict)),
  )
}
