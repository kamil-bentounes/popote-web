import { queryOptions } from '@tanstack/react-query'
import { lit, litVide } from '../appel'
import { client } from '../client'
import { estRefus } from '../erreurs'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

/** Un produit de « Nos produits » : ses valeurs pour 100 g, son unité et la version à renvoyer pour le corriger ou le retirer. */
export type EditableFood = components['schemas']['EditableFood']

/** Un produit à apprendre au foyer : ses valeurs pour 100 g ou pour une portion, tapées ou lues sur l'étiquette. */
export type NewFood = components['schemas']['NewFood']

/** Une correction (merge patch) : une clé absente ne change rien ; `unit` et `unit_g` vont ensemble. */
export type FoodChange = components['schemas']['FoodChange']

// Cent par page, le plus que l'API rende : un foyer n'en apprend que quelques dizaines, toutes lues pour la liste et le complément.
const FOODS_PER_PAGE = 100

export const foodsOptions = queryOptions({
  queryKey: ['foyer', 'produits'],
  queryFn: async ({ signal }) => {
    const foods: EditableFood[] = []
    let cursor: string | undefined
    do {
      const page = await lit(client.GET('/api/v1/foods', { params: { query: { limit: FOODS_PER_PAGE, cursor } }, signal }))
      foods.push(...page.items)
      cursor = page.next_cursor ?? undefined
    } while (cursor !== undefined)
    return foods
  },
})

/** Le produit a changé depuis sa lecture (`412`) : l'API rend le produit à jour, que l'écran montre. */
export class StaleFood extends Error {
  override readonly name = 'StaleFood'
  readonly current: EditableFood

  constructor(current: EditableFood) {
    super('produit périmé')
    this.current = current
  }
}

type Result<Data> = { data?: Data; error?: unknown; response: Response }

/** Un `412` qui porte le produit à jour devient `StaleFood` ; le reste passe tel quel à `lit`. */
function rejectStale<Data>(call: Promise<Result<Data>>): Promise<Result<Data>> {
  return call.then((result) => {
    const { error, response } = result
    if (response.status === 412 && typeof error === 'object' && error !== null && 'current' in error && error.current !== null) {
      throw new StaleFood(error.current as EditableFood)
    }
    return result
  })
}

const ifMatch = (version: number) => `"v${version}"`

/**
 * Apprend un produit au foyer. L'`id` du produit et la clé, gardés par l'appelant tant que le produit ne change pas, rendent l'envoi
 * rejouable sans l'apprendre deux fois. Un nom déjà pris avec d'autres valeurs : `409 aliment_existe`.
 */
export async function learnFood({ food, cle, signal }: { food: NewFood; cle: CleIdempotence; signal?: AbortSignal }): Promise<void> {
  await lit(client.POST('/api/v1/foods', { params: { header: { 'Idempotency-Key': cle } }, body: food, signal }))
}

export interface FoodCorrection {
  id: string
  /** La version lue, que la correction remplace. */
  version: number
  change: FoodChange
  cle: CleIdempotence
  signal?: AbortSignal
}

export function correctFood({ id, version, change, cle, signal }: FoodCorrection): Promise<EditableFood> {
  return lit(
    rejectStale(
      client.PATCH('/api/v1/foods/{id}', {
        params: { path: { id }, header: { 'If-Match': ifMatch(version), 'Idempotency-Key': cle } },
        body: change,
        signal,
      }),
    ),
  )
}

export interface FoodRemoval {
  id: string
  version: number
  signal?: AbortSignal
}

/**
 * Le retrait n'a pas de clé d'idempotence : un produit retiré n'existe plus. Un `404` après une reprise, ou parce que l'autre l'a retiré
 * entre-temps, dit donc la même chose qu'un succès.
 */
export async function removeFood({ id, version, signal }: FoodRemoval): Promise<void> {
  try {
    await litVide(rejectStale(client.DELETE('/api/v1/foods/{id}', { params: { path: { id }, header: { 'If-Match': ifMatch(version) } }, signal })))
  } catch (error) {
    if (!estRefus(error, 404, 'produit_introuvable')) throw error
  }
}
