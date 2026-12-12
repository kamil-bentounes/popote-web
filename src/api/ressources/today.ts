import { queryOptions, useQuery } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components, paths } from '../today-schema'

/*
 * L'écran « Aujourd'hui » (P1) : tout ce que l'accueil lit, pour le jour et le repas de Paris, la note d'un repas (P3) et son
 * annulation (P4). Ces routes
 * ne sont pas encore dans le contrat épinglé : leurs types viennent de `today-schema.d.ts`, et ce transtypage disparaît au
 * `contrat:sync` qui les apporte. D'ici là, elles ne sont pas non plus dans `routes-protegees.ts` : une 401 sur elles n'ouvre pas
 * « session expirée ».
 */
const todayClient = client as unknown as Client<paths>

export type Today = components['schemas']['Today']
export type MealRow = components['schemas']['MealRow']
export type MealPatch = components['schemas']['MealPatch']
export type NewMealEntry = components['schemas']['NewMealEntry']
export type MealEntryNoted = components['schemas']['MealEntryNoted']
export type EntryCancellation = components['schemas']['EntryCancellation']
export type MealEntryCancelled = components['schemas']['MealEntryCancelled']

const REFRESH_MS = 60_000

/**
 * Le jour, le repas et la salutation changent pendant que l'écran est ouvert : il relit toutes les minutes tant qu'il est visible
 * (TanStack Query suspend l'intervalle quand l'onglet est caché), à chaque retour sur la fenêtre et à chaque retour sur l'écran.
 */
export const todayOptions = queryOptions({
  queryKey: ['today'],
  queryFn: ({ signal }) => lit(todayClient.GET('/api/v1/me/today', { signal })),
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

/**
 * Le serveur a refusé la note ou l'annulation sur un état qu'il rend à jour : le plat a changé, le repas est déjà noté, l'autre
 * membre a pris la dernière part, la saisie montrée n'est plus la dernière. Rien n'est écrit ; l'écran fusionne `today`.
 */
export class MealConflict extends Error {
  override readonly name = 'MealConflict'
  readonly code: string
  readonly today: MealPatch

  constructor(code: string, today: MealPatch) {
    super(`repas refusé : ${code}`)
    this.code = code
    this.today = today
  }
}

/** Le corps d'un `409` du repas, quand il rend l'état à jour (`ProblemeDuRepas.today`). */
function conflictOf(problem: unknown): MealConflict | undefined {
  if (typeof problem !== 'object' || problem === null || !('code' in problem) || !('today' in problem)) return undefined
  const { code, today } = problem
  return typeof code === 'string' && typeof today === 'object' && today !== null ? new MealConflict(code, today as MealPatch) : undefined
}

/** Un `409` qui rend l'état devient un `MealConflict` ; un `409` sans état (`requete_en_cours`, le premier envoi tourne encore) reste une `ErreurApi`. */
function throwingConflicts<Result extends { response: Response; error?: unknown }>(result: Result): Result {
  const conflict = result.response.status === 409 ? conflictOf(result.error) : undefined
  if (conflict) throw conflict
  return result
}

/** Note une saisie. L'identifiant de la saisie et la clé naissent à l'appui et ne changent plus : rejouer l'envoi ne note rien de plus. */
export function postMealEntry(entry: NewMealEntry, key: CleIdempotence): Promise<MealEntryNoted> {
  return lit(todayClient.POST('/api/v1/me/meal-entries', { params: { header: { 'Idempotency-Key': key } }, body: entry }).then(throwingConflicts))
}

/**
 * Annule la saisie que la ligne montre, à la version lue. Déjà annulée, d'ici ou d'ailleurs, elle rend la même réponse, sans
 * erreur ; n'étant plus la dernière du repas, elle est refusée avec l'état à jour.
 */
export function postCancellation(entryId: string, cancellation: EntryCancellation, key: CleIdempotence): Promise<MealEntryCancelled> {
  return lit(
    todayClient
      .POST('/api/v1/me/meal-entries/{entry_id}/cancellations', {
        params: { path: { entry_id: entryId }, header: { 'Idempotency-Key': key } },
        body: cancellation,
      })
      .then(throwingConflicts),
  )
}
