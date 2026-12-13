import { infiniteQueryOptions, queryOptions, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit, litVide } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import { optionsEcriture, reessaie } from '../reprises'
import type { components } from '../schema'

/*
 * Ce que Popote a retenu du foyer, et son oubli (popote-api #517) : routes ABSENTES DU CONTRAT ÉPINGLÉ au moment d'écrire l'écran,
 * encore en demande de fusion. Leurs formes sont recopiées de ce contrat et passent par le vrai client : au `contrat:sync` qui les apporte,
 * `MissingPaths` s'efface au profit de `paths`. D'ici là, `routes-protegees.ts` ne les connaît pas : une `401` sur l'une d'elles ne mène
 * pas à « Session expirée ».
 */

export type RememberedGenre = 'unit_weight' | 'step_duration' | 'aisle_order'

export interface RememberedSummary {
  total: number
  /** Les genres non vides, dans l'ordre d'affichage. L'API peut en apprendre d'autres avant l'écran : il les laisse de côté. */
  genres: { genre: string; scope: 'household'; count: number; can_forget_all: boolean }[]
}

/** « Un pot de yaourt, c'est 125 g ». `food_name` est écrit par le foyer : du texte, jamais du HTML. */
export interface UnitWeight {
  id: string
  genre: 'unit_weight'
  scope: 'household'
  food_id: string
  food_name: string
  unit: string
  grams: number
  kind: 'piece' | 'container'
  in_use: boolean
}
/** Les durées des gestes : une seule ligne, qui s'oublie d'un coup. */
export interface StepDurations {
  id: string
  genre: 'step_duration'
  scope: 'household'
  observations: number
}
/** L'ordre des rayons d'un magasin ; `id` est le magasin. */
export interface AisleOrder {
  id: string
  genre: 'aisle_order'
  scope: 'household'
  store_name: string
  aisles: string[]
}
export type RememberedItem = UnitWeight | StepDurations | AisleOrder

interface RememberedPage {
  items: RememberedItem[]
  next_cursor: string | null
}
interface Forgetting {
  id: string
  count: number
  undo_until: string
}

type Fail = { content: { 'application/problem+json': components['schemas']['ProblemDetails'] } }
type Fails = { 400: Fail; 401: Fail; 403: Fail; 404: Fail; 409: Fail; 422: Fail }

interface MissingPaths {
  '/api/v1/me/remembered': { get: { responses: { 200: { content: { 'application/json': RememberedSummary } } } & Fails } }
  '/api/v1/me/remembered/{genre}': {
    get: {
      parameters: { path: { genre: RememberedGenre }; query: { limit: number; cursor?: string } }
      responses: { 200: { content: { 'application/json': RememberedPage } } } & Fails
    }
  }
  '/api/v1/me/forgettings': {
    post: {
      parameters: { header: { 'Idempotency-Key': string } }
      requestBody: { content: { 'application/json': { id: string; genre: RememberedGenre; item_id: string | null } } }
      responses: { 201: { content: { 'application/json': Forgetting } } } & Fails
    }
  }
  '/api/v1/me/forgettings/{forgetting_id}': {
    delete: { parameters: { path: { forgetting_id: string } }; responses: { 204: { content?: never } } & Fails }
  }
}

const api = client as unknown as Client<MissingPaths>

const KNOWN_GENRES: ReadonlySet<string> = new Set<RememberedGenre>(['unit_weight', 'step_duration', 'aisle_order'])
export const isKnownGenre = (genre: string): genre is RememberedGenre => KNOWN_GENRES.has(genre)

// Le plus que l'API rend d'un coup : un foyer retient rarement plus de choses d'un même genre.
const PAGE_SIZE = 100

/** Le nombre de choses retenues et leurs genres. Sous `['moi', 'retenu']` : un oubli relit le résumé et chaque genre. */
export const rememberedOptions = queryOptions({
  queryKey: ['moi', 'retenu'],
  queryFn: ({ signal }) => lit(api.GET('/api/v1/me/remembered', { signal })),
})

/** Les choses d'un genre, dans l'ordre de l'API. */
export const rememberedGenreOptions = (genre: RememberedGenre) =>
  infiniteQueryOptions({
    queryKey: ['moi', 'retenu', genre],
    queryFn: ({ pageParam, signal }) =>
      lit(
        api.GET('/api/v1/me/remembered/{genre}', {
          params: { path: { genre }, query: pageParam === null ? { limit: PAGE_SIZE } : { limit: PAGE_SIZE, cursor: pageParam } },
          signal,
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
  })

/**
 * Relit le résumé et chaque genre déjà lu, même ceux que l'écran ne montre plus : un genre oublié en entier puis remis revient avec
 * ses lignes, pas avec la page vide qu'il avait laissée.
 */
const reread = (queryClient: QueryClient) => queryClient.invalidateQueries({ queryKey: rememberedOptions.queryKey, refetchType: 'all' })

export interface ForgetVariables {
  /** L'oubli, nommé par l'écran : c'est lui qu'« Annuler » remet. */
  id: string
  genre: RememberedGenre
  /** `null` : tout le genre. */
  itemId: string | null
  cle: CleIdempotence
}

/** Oublie une chose, ou tout un genre. Ce qui est retenu est relu, que l'oubli ait pris ou non, avant que l'écriture rende la main. */
export function useForget() {
  const queryClient = useQueryClient()
  return useMutation({
    ...optionsEcriture(({ id, genre, itemId, cle }: ForgetVariables) =>
      lit(api.POST('/api/v1/me/forgettings', { params: { header: { 'Idempotency-Key': cle } }, body: { id, genre, item_id: itemId } })),
    ),
    onSettled: () => reread(queryClient),
  })
}

/** Remet ce qu'un oubli a retiré, dans ses 10 secondes. Sans clé : l'annulation rejouée est sans effet (l'API le garantit). */
export function useUndoForget() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (forgettingId: string) => litVide(api.DELETE('/api/v1/me/forgettings/{forgetting_id}', { params: { path: { forgetting_id: forgettingId } } })),
    retry: reessaie,
    onSettled: () => reread(queryClient),
  })
}
