import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import { optionsEcriture, reessaie } from '../reprises'
import type { components } from '../schema'

type Schemas = components['schemas']

export type Allergen = Schemas['Allergen']
/** Les quatorze allergènes à déclarer (règlement UE 1169/2011, annexe II), ceux que le filtre de « Cuisiner » sait vérifier, dans l'ordre de
 * l'écran. */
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
] as const satisfies readonly Allergen[]

/**
 * Ce que mange une personne du foyer. Chacun voit ce que l'autre a dit (pas de cloisonnement) ; `first_name` : du texte, jamais du HTML.
 * `allergies.consented` faux : la personne n'a rien dit (le filtre ne sait pas) ; vrai avec une liste vide : elle n'a aucune allergie.
 */
export type MemberFood = Schemas['MemberFood']

export type TasteKey = 'vegetarian' | 'more_protein'

export const foodPreferencesOptions = queryOptions({
  queryKey: ['foyer', 'alimentation'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/household/food-preferences', { signal })),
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
      lit(client.PUT('/api/v1/me/food-preferences/{key}', { params: { path: { key }, header: { 'Idempotency-Key': cle } }, body: { enabled }, signal })),
    ),
    onSuccess: update,
  })
}

export function useAllergiesSave() {
  const update = useMyRowUpdate()
  return useMutation({
    ...optionsEcriture(({ allergens, cle }: { allergens: Allergen[]; cle: CleIdempotence }) =>
      lit(client.PUT('/api/v1/me/allergies', { params: { header: { 'Idempotency-Key': cle } }, body: { allergens, consent: true } })),
    ),
    onSuccess: update,
  })
}

/** Retire l'accord et efface les allergies. Sans clé : l'effacement rejoué est sans effet (l'API le garantit). */
export function useAllergiesWithdraw() {
  const update = useMyRowUpdate()
  return useMutation({
    mutationFn: () => lit(client.DELETE('/api/v1/me/allergies')),
    retry: reessaie,
    onSuccess: update,
  })
}
