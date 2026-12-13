import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import { depuisReponse, type ErreurApi } from '../erreurs'
import type { CleIdempotence } from '../idempotence'
import type { components, paths as stockPaths } from '../stock-schema'

/*
 * Ranger (S10) : ce que Popote comprend d'une phrase, sans rien écrire, puis le lot écrit tout d'un coup.
 *
 * Les deux routes (popote-api #875) ont leurs types dans `stock-schema.d.ts` et passent par `stockClient` : elles ne sont pas encore
 * dans le contrat épinglé, ni donc dans `routes-protegees.ts` (une `401` n'y mène pas à « Session expirée ») ; ce transtypage disparaît
 * au `contrat:sync` qui les apporte.
 */
const stockClient = client as unknown as Client<stockPaths>

type Schemas = components['schemas']
export type StockRecap = Schemas['StockRecap']
export type RecapItem = StockRecap['items'][number]
export type RecapStockChange = Schemas['RecapStockChange']
export type StockAmount = Schemas['StockAmount']
export type StockBatch = Schemas['StockBatch']
export type BatchItem = StockBatch['items'][number]
export type StockBatchDone = Schemas['StockBatchDone']
export type StockPlaces = Schemas['Places']
export type ShoppingOffer = Schemas['ShoppingOffer']
export type StockPlace = Schemas['NewProduct']['place']

/** Ce que la personne a rangé, lu par Popote : `understood` faux quand rien n'est reconnu. `id` désigne la lecture dans sa trace. */
export const readStockRecap = (text: string) =>
  lit(stockClient.POST('/api/v1/stock-recaps', { body: { id: crypto.randomUUID(), text } }))

/** Un produit du lot a changé depuis le récapitulatif : rien n'est rangé, et les trois lieux relus permettent de le recaler. */
export class StockChanged extends Error {
  override readonly name = 'StockChanged'
  readonly places: StockPlaces

  constructor(failure: ErreurApi, places: StockPlaces) {
    super(failure.message, { cause: failure })
    this.places = places
  }
}

type Result<Data> = { data?: Data; error?: unknown; response: Response }

// `lit` ne garde d'un problème que ses champs communs : les lieux relus d'un `produit_change` se lisent avant lui.
function throwingStockChanged<Data>(result: Result<Data>): Result<Data> {
  const { error, response } = result
  if (response.status !== 409) return result
  const failure = depuisReponse(response, error)
  // Seul un vrai problème (`application/problem+json`, un objet) porte un code : un corps quelconque n'est pas un refus.
  if (failure.code !== 'produit_change') return result
  const { places } = error as Schemas['ProblemeDeStock']
  if (places) throw new StockChanged(failure, places)
  return result
}

/** Range le lot, tout ou rien. Rejoué avec le même `id` et la même clé, il ne range rien de plus (`already_done`). */
export const storeStockBatch = (batch: StockBatch, key: CleIdempotence) =>
  lit(stockClient.POST('/api/v1/stock-batches', { params: { header: { 'Idempotency-Key': key } }, body: batch }).then(throwingStockChanged))
