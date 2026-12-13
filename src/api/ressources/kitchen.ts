import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import { optionsEcriture, reessaie } from '../reprises'
import type { components } from '../schema'

/*
 * La cuisine du foyer (popote-api #486), les repas que la personne remplit (#472) et les produits du foyer (#453) : routes ABSENTES DU
 * CONTRAT ÉPINGLÉ au moment d'écrire l'écran, encore en demande de fusion. Leurs formes sont recopiées de ces contrats et passent par le
 * vrai client : au `contrat:sync` qui les apporte, `MissingPaths` s'efface au profit de `paths` et le type dira ce qui a changé. D'ici là,
 * `routes-protegees.ts` ne les connaît pas : une `401` sur l'une d'elles ne mène pas à « Session expirée ».
 */

export interface Appliance {
  /** Un code du catalogue de l'API ; c'est le front qui le nomme. */
  code: string
  owned: boolean
  /** Ce qu'il prend à la fois (1 à 8) ; nul s'il est éteint. */
  capacity: number | null
  default_capacity: number
}

export interface Supplement {
  food_id: string
  /** Le nom du produit, tel que le foyer l'a écrit : une donnée, jamais du HTML. */
  name: string
  protein_100g: number
}

export interface Kitchen {
  /** Celle de `If-Match: "v<version>"` ; 0 tant que la cuisine n'a jamais été réglée (le foyer a alors tout). */
  version: number
  configured: boolean
  /** Tout le catalogue, éteints compris. */
  appliances: Appliance[]
  supplement: Supplement | null
}

export interface HouseholdFood {
  id: string
  name: string
  per_100g: { kcal: number; protein_g: number }
  unit: string
  unit_g: number
  source: 'manual' | 'label' | 'barcode'
}

/** Nul tant que la personne n'a pas répondu : le placement remplit alors ses soirs. */
export type FillMeals = { lunch: boolean; dinner: boolean } | null

type Problem = components['schemas']['ProblemDetails']
type Json<T> = { content: { 'application/json': T } }
type Fail = { content: { 'application/problem+json': Problem } }
type Fails = { 400: Fail; 401: Fail; 403: Fail; 404: Fail; 409: Fail; 422: Fail }
type KitchenWrite = { header: { 'If-Match': string; 'Idempotency-Key': string } }
type Stale = { content: { 'application/problem+json': Problem & { current: Kitchen } } }
// L'écriture rend aussi le morceau des cartes des réglages à remplacer (`patch`), que l'écran ne lit pas : les cartes relisent leur état
// entier après toute écriture réussie (`useSettingsState`), points compris, que le morceau ne porte pas.
type UpdatedKitchen = Kitchen & { patch: unknown }

interface MissingPaths {
  '/api/v1/household/kitchen': { get: { responses: { 200: Json<Kitchen> } & Fails } }
  '/api/v1/household/kitchen/appliances/{code}': {
    put: {
      parameters: { path: { code: string } } & KitchenWrite
      requestBody: Json<{ owned: boolean; capacity?: number }>
      responses: { 200: Json<UpdatedKitchen>; 412: Stale } & Fails
    }
  }
  '/api/v1/household/kitchen/supplement': {
    put: {
      parameters: KitchenWrite
      requestBody: Json<{ food_id: string | null }>
      responses: { 200: Json<UpdatedKitchen>; 412: Stale } & Fails
    }
  }
  '/api/v1/me/placement-settings': {
    get: { responses: { 200: Json<{ fill_meals: FillMeals }> } & Fails }
    put: { requestBody: Json<{ fill_meals: NonNullable<FillMeals> }>; responses: { 200: Json<{ fill_meals: FillMeals }> } & Fails }
  }
  '/api/v1/foods': {
    get: {
      parameters: { query: { limit?: number; cursor?: string } }
      responses: { 200: Json<{ items: HouseholdFood[]; next_cursor: string | null }> } & Fails
    }
  }
}

const api = client as unknown as Client<MissingPaths>

export const kitchenOptions = queryOptions({
  queryKey: ['foyer', 'cuisine'],
  queryFn: ({ signal }) => lit(api.GET('/api/v1/household/kitchen', { signal })),
})

export const placementOptions = queryOptions({
  queryKey: ['moi', 'repas-a-remplir'],
  queryFn: ({ signal }) => lit(api.GET('/api/v1/me/placement-settings', { signal })),
})

// Cent par page, le plus que l'API rende : un foyer n'en apprend que quelques dizaines, toutes lues pour choisir le complément.
const FOODS_PER_PAGE = 100

export const foodsOptions = queryOptions({
  queryKey: ['foyer', 'produits'],
  queryFn: async ({ signal }) => {
    const foods: HouseholdFood[] = []
    let cursor: string | undefined
    do {
      const page = await lit(api.GET('/api/v1/foods', { params: { query: { limit: FOODS_PER_PAGE, cursor } }, signal }))
      foods.push(...page.items)
      cursor = page.next_cursor ?? undefined
    } while (cursor !== undefined)
    return foods
  },
})

/** La cuisine a changé depuis sa lecture (`412`) : l'API rend la cuisine à jour, que l'écran montre. */
export class StaleKitchen extends Error {
  override readonly name = 'StaleKitchen'
  readonly current: Kitchen

  constructor(current: Kitchen) {
    super('cuisine périmée')
    this.current = current
  }
}

type Result<Data> = { data?: Data; error?: unknown; response: Response }

/** La cuisine que rend une écriture, sans le morceau des cartes ; sur un `412`, `StaleKitchen` porte la cuisine à jour. */
function writtenKitchen(call: Promise<Result<UpdatedKitchen>>): Promise<Kitchen> {
  const checked = call.then((result) => {
    const { error, response } = result
    if (response.status === 412 && typeof error === 'object' && error !== null && 'current' in error) throw new StaleKitchen(error.current as Kitchen)
    return result
  })
  return lit(checked).then(({ patch: _patch, ...kitchen }) => kitchen)
}

export type KitchenChange = { kind: 'appliance'; code: string; owned: boolean; capacity?: number } | { kind: 'supplement'; foodId: string | null }

export interface KitchenWriteVariables {
  change: KitchenChange
  /** La version lue, que l'écriture remplace. */
  version: number
  cle: CleIdempotence
  /** « Annuler » : l'écriture en cours est abandonnée (elle a pu passer : l'écran relit la cuisine). */
  signal: AbortSignal
}

const ifMatch = (version: number) => `"v${version}"`

function writeKitchen({ change, version, cle, signal }: KitchenWriteVariables): Promise<Kitchen> {
  const header = { 'If-Match': ifMatch(version), 'Idempotency-Key': cle }
  if (change.kind === 'supplement') {
    return writtenKitchen(api.PUT('/api/v1/household/kitchen/supplement', { params: { header }, body: { food_id: change.foodId }, signal }))
  }
  const { code, owned, capacity } = change
  return writtenKitchen(
    api.PUT('/api/v1/household/kitchen/appliances/{code}', {
      params: { path: { code }, header },
      body: capacity === undefined ? { owned } : { owned, capacity },
      signal,
    }),
  )
}

/** Une écriture de la cuisine : la réponse, ou la cuisine à jour d'un `412`, remplace celle de l'écran sans la relire. */
export function useKitchenWrite() {
  const queryClient = useQueryClient()
  return useMutation({
    ...optionsEcriture(writeKitchen),
    onSuccess: (kitchen) => queryClient.setQueryData(kitchenOptions.queryKey, kitchen),
    onError: (error) => {
      if (error instanceof StaleKitchen) queryClient.setQueryData(kitchenOptions.queryKey, error.current)
    },
  })
}

/** Les repas que la personne remplit. Un `PUT` sans clé : rejoué, il écrit la même chose. */
export function usePlacementWrite() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ fillMeals, signal }: { fillMeals: NonNullable<FillMeals>; signal: AbortSignal }) =>
      lit(api.PUT('/api/v1/me/placement-settings', { body: { fill_meals: fillMeals }, signal })),
    retry: reessaie,
    onSuccess: (settings) => queryClient.setQueryData(placementOptions.queryKey, settings),
  })
}
