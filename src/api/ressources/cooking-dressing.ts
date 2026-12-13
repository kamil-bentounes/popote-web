import { queryOptions } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit, litSiChangee } from '../appel'
import { client } from '../client'
import type { components as endComponents, paths as endPaths } from '../cooking-end-schema'
import { estRefus } from '../erreurs'
import type { CleIdempotence } from '../idempotence'

/*
 * Le dressage d'une session cuite (spec du monde Cuisiner, § 12.1) : les barquettes de chaque recette, leur partage et leur poids, un
 * état de la session avec sa version, que les deux téléphones changent. Ces routes ont leurs types dans `cooking-end-schema.d.ts` et
 * passent par `pendingClient` : elles ne sont pas encore dans le contrat épinglé ; ce transtypage disparaît au `contrat:sync` qui les
 * apporte.
 */
const pendingClient = client as unknown as Client<endPaths>

type Schemas = endComponents['schemas']
export type Dressing = Schemas['Dressing']
export type DressedRecipe = Schemas['DressedRecipe']
/** Le nombre de barquettes d'une recette et leur partage : `split` nul les partage à égalité. */
export type DressingChange = Schemas['DressingRecipeChange']

/** Le poids d'un plat pesé, en grammes, et le nombre de barquettes d'une recette : bornes du contrat comprises. */
export const WEIGHT_G = { min: 1, max: 50_000 } as const
export const CONTAINERS_MAX = 40

/** L'autre téléphone dresse aussi : l'écran relit le dressage, sans corps tant qu'il n'a pas bougé (`304`). */
export const DRESSING_POLL_MS = 5_000

interface DressingRead {
  dressing: Dressing
  /** L'`ETag` de cette version, renvoyé en `If-None-Match`. */
  etag: string | null
}

/** Sous la clé de la session : la relire après une écriture relit aussi son dressage. */
export const dressingOptions = (id: string) =>
  queryOptions({
    queryKey: ['cuisiner', 'session', id, 'dressage'],
    queryFn: async ({ client: queryClient, queryKey, signal }): Promise<DressingRead> => {
      const kept = queryClient.getQueryData<DressingRead>(queryKey)
      const read = await litSiChangee(
        pendingClient.GET('/api/v1/cooking-sessions/{id}/dressing', {
          params: { path: { id } },
          // Le contrat ne déclare pas cet en-tête, que la route honore (« `304` si elle n'a pas bougé »).
          headers: kept?.etag ? { 'If-None-Match': kept.etag } : {},
          signal,
        }),
      )
      if (read === null) {
        if (kept === undefined) throw new Error('Une 304 sans version gardée : l’étiquette envoyée n’était pas la nôtre.')
        return kept
      }
      return { dressing: read.data, etag: read.etag }
    },
    staleTime: 0,
    refetchInterval: DRESSING_POLL_MS,
    refetchOnWindowFocus: 'always',
  })

/** Le dressage a changé depuis sa lecture (`412`) : rien n'est écrit, l'écran le relit. */
export const OUTDATED = 'outdated'

/**
 * Change le nombre de barquettes ou leur partage des recettes données, sur la version lue ; un partage nul les partage à égalité. Rend le
 * dressage à jour, ou `OUTDATED` quand l'autre l'a changé entre-temps.
 */
export async function changeDressing(id: string, version: number, recipes: readonly DressingChange[]): Promise<Dressing | typeof OUTDATED> {
  try {
    return await lit(
      pendingClient.PUT('/api/v1/cooking-sessions/{id}/dressing', {
        params: { path: { id }, header: { 'If-Match': `"v${version}"` } },
        body: { recipes: [...recipes] },
      }),
    )
  } catch (error) {
    if (estRefus(error, 412, 'precondition_echouee')) return OUTDATED
    throw error
  }
}

/** Le poids dit est hors de la moitié au double de l'estimation : il faut le confirmer (« 1 180 g, sans le récipient ? »). */
export const CONFIRM = 'confirm'

/** Pèse le plat entier, sans le récipient : ses barquettes se partagent ce poids. `confirmed` répond « Oui » au poids invraisemblable. */
export async function weighDish(id: string, recipeId: string, grams: number, confirmed: boolean, key: CleIdempotence) {
  try {
    return await lit(
      pendingClient.POST('/api/v1/cooking-sessions/{id}/dressing/weighings', {
        params: { path: { id }, header: { 'Idempotency-Key': key } },
        body: { recipe_id: recipeId, grams, confirm: confirmed },
      }),
    )
  } catch (error) {
    if (estRefus(error, 422, 'poids_hors_bornes')) return CONFIRM
    throw error
  }
}
