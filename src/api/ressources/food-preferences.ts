import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import { optionsEcriture } from '../reprises'
import type { components } from '../schema'

/*
 * « Ce que je mange » : routes ABSENTES DE L'API au moment d'écrire l'écran, demandées au chantier de l'API (journal de coordination,
 * « DEMANDE API »). Leur forme est écrite ici et passe par le vrai client : au `contrat:sync` qui les apporte, `MissingPaths` s'efface
 * au profit de `paths`. D'ici là, `routes-protegees.ts` ne les connaît pas : une `401` sur l'une d'elles ne mène pas à « Session expirée ».
 */

/** Les quatorze allergènes à déclarer (règlement UE 1169/2011, annexe II), ceux que le filtre de « Cuisiner » sait vérifier. */
export const ALLERGENS = [
  'peanut',
  'tree_nut',
  'milk',
  'egg',
  'gluten',
  'fish',
  'shellfish',
  'soy',
  'sesame',
  'mustard',
  'celery',
  'lupin',
  'mollusc',
  'sulphite',
] as const
export type Allergen = (typeof ALLERGENS)[number]

/** Ce que mange une personne du foyer. Chacun voit ce que l'autre a dit (pas de cloisonnement) ; `first_name` : du texte, jamais du HTML. */
export interface MemberFood {
  member_id: string
  first_name: string | null
  is_me: boolean
  vegetarian: boolean
  more_protein: boolean
  /** `consented: false` : la personne n'a rien dit (le filtre ne sait pas) ; vrai avec une liste vide : elle n'a aucune allergie. */
  allergies: { consented: boolean; allergens: string[] }
}

export type TasteKey = 'vegetarian' | 'more_protein'

type Problem = components['schemas']['ProblemDetails']
type Fail = { content: { 'application/problem+json': Problem } }
type Key = { 'Idempotency-Key': string }
type Row = { 200: { content: { 'application/json': MemberFood } }; 401: Fail; 403: Fail; 422: Fail }

interface MissingPaths {
  '/api/v1/household/food-preferences': {
    get: { responses: { 200: { content: { 'application/json': { members: MemberFood[] } } }; 401: Fail; 403: Fail } }
  }
  '/api/v1/me/food-preferences/{key}': {
    put: {
      parameters: { path: { key: TasteKey }; header: Key }
      requestBody: { content: { 'application/json': { enabled: boolean } } }
      responses: Row
    }
  }
  '/api/v1/me/allergies': {
    // L'accord est explicite et porté par chaque enregistrement : sans lui, l'API refuse (`422`).
    put: { parameters: { header: Key }; requestBody: { content: { 'application/json': { allergens: Allergen[]; consent: true } } }; responses: Row }
    // Retire l'accord et efface les allergies.
    delete: { parameters: { header: Key }; responses: Row }
  }
}

const api = client as unknown as Client<MissingPaths>

export const foodPreferencesOptions = queryOptions({
  queryKey: ['foyer', 'alimentation'],
  queryFn: ({ signal }) => lit(api.GET('/api/v1/household/food-preferences', { signal })),
  select: ({ members }) => members,
})

/** La ligne de la personne, rendue par l'API après chaque écriture, remplace celle de l'écran, sans relire. */
function useMyRowUpdate() {
  const queryClient = useQueryClient()
  return (mine: MemberFood) =>
    queryClient.setQueryData(foodPreferencesOptions.queryKey, (read) =>
      read === undefined ? read : { members: read.members.map((member) => (member.is_me ? mine : member)) },
    )
}

export interface TasteVariables {
  key: TasteKey
  enabled: boolean
  cle: CleIdempotence
  /** « Annuler » : l'écriture en cours est abandonnée (elle a pu passer : l'écran relit). */
  signal: AbortSignal
}

export function useTasteWrite() {
  const update = useMyRowUpdate()
  return useMutation({
    ...optionsEcriture(({ key, enabled, cle, signal }: TasteVariables) =>
      lit(api.PUT('/api/v1/me/food-preferences/{key}', { params: { path: { key }, header: { 'Idempotency-Key': cle } }, body: { enabled }, signal })),
    ),
    onSuccess: update,
  })
}

export function useAllergiesSave() {
  const update = useMyRowUpdate()
  return useMutation({
    ...optionsEcriture(({ allergens, cle }: { allergens: Allergen[]; cle: CleIdempotence }) =>
      lit(api.PUT('/api/v1/me/allergies', { params: { header: { 'Idempotency-Key': cle } }, body: { allergens, consent: true } })),
    ),
    onSuccess: update,
  })
}

export function useAllergiesWithdraw() {
  const update = useMyRowUpdate()
  return useMutation({
    ...optionsEcriture(({ cle }: { cle: CleIdempotence }) => lit(api.DELETE('/api/v1/me/allergies', { params: { header: { 'Idempotency-Key': cle } } }))),
    onSuccess: update,
  })
}
