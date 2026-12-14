import { queryOptions } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import { depuisReponse, type ErreurApi } from '../erreurs'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'
import type { components as photoComponents, paths as photoPaths } from '../stock-photo-schema'

/*
 * Ranger (S10) : ce que Popote comprend d'une phrase ou voit sur une photo, sans rien écrire, puis le lot écrit tout d'un coup. Un produit (§ 11.4) : sa
 * feuille, son changement et son « Fini », qui s'annule.
 *
 * La photo (popote-api #918) a ses types dans `stock-photo-schema.d.ts` et passe par `photoClient` : elle n'est pas encore dans le
 * contrat épinglé, ni donc dans `routes-protegees.ts` (une `401` n'y mène pas à « Session expirée ») ; ce transtypage disparaît au
 * `contrat:sync` qui l'apporte.
 */
const photoClient = client as unknown as Client<photoPaths>

type Schemas = components['schemas']
export type StockRecap = Schemas['StockRecap']
export type RecapItem = StockRecap['items'][number]
export type StockPhotoRecap = photoComponents['schemas']['StockPhotoRecap']
export type PhotoRecapProduct = photoComponents['schemas']['PhotoRecapProduct']
export type PhotoKind = photoPaths['/api/v1/stock-photo-recaps']['post']['requestBody']['content']['multipart/form-data']['kind']
export type RecapStockChange = Schemas['RecapStockChange']
export type StockAmount = Schemas['StockAmount']
export type StockBatch = Schemas['StockBatch']
export type BatchItem = StockBatch['items'][number]
export type StockBatchDone = Schemas['StockBatchDone']
export type StockPlaces = Schemas['Places']
export type ShoppingOffer = Schemas['ShoppingOffer']
export type StockPlace = Schemas['NewProduct']['place']
export type ProductDetail = Schemas['ProductDetail']
export type ProductChange = Schemas['ProductChange']
export type ProductSaved = Schemas['ProductChanged']
export type ProductFinished = Schemas['ProductFinished']
export type ProductFinishCancelled = Schemas['ProductFinishCancelled']

/** Ce que la personne a rangé, lu par Popote : `understood` faux quand rien n'est reconnu. `id` désigne la lecture dans sa trace. */
export const readStockRecap = (text: string) =>
  lit(client.POST('/api/v1/stock-recaps', { body: { id: crypto.randomUUID(), text } }))

/**
 * Ce que Popote voit sur une photo déjà réduite sur l'appareil : `understood` faux quand rien n'est lisible. Le formulaire part tel quel :
 * le navigateur pose sa frontière (`multipart/form-data`). Le contrat type les octets d'une photo (`format: binary`) en chaîne.
 */
export const readStockPhoto = (kind: PhotoKind, photo: Blob) =>
  lit(
    photoClient.POST('/api/v1/stock-photo-recaps', {
      body: { kind, photo: [photo as unknown as string] },
      bodySerializer: (body) => {
        const form = new FormData()
        form.append('kind', body.kind)
        for (const part of body.photo) form.append('photo', part as unknown as Blob, 'photo.jpg')
        return form
      },
    }),
  )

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
  lit(client.POST('/api/v1/stock-batches', { params: { header: { 'Idempotency-Key': key } }, body: batch }).then(throwingStockChanged))

const ifMatch = (version: number) => `"v${version}"`

// Hors de la clé du frigo : les lieux relus s'y posent par `setQueriesData`, qui ne doit pas toucher la feuille d'un produit.
export const productKey = (productId: string) => ['product', productId] as const

export const productOptions = (productId: string) =>
  queryOptions({
    queryKey: productKey(productId),
    queryFn: ({ signal }) => lit(client.GET('/api/v1/products/{product_id}', { params: { path: { product_id: productId } }, signal })),
  })

/** Le produit a changé depuis sa lecture (`412`) : rien n'est écrit, et l'API rend le produit à jour. */
export class StaleProduct extends Error {
  override readonly name = 'StaleProduct'
  readonly current: ProductDetail

  constructor(failure: ErreurApi, current: ProductDetail) {
    super(failure.message, { cause: failure })
    this.current = current
  }
}

function throwingStale<Data>(result: Result<Data>): Result<Data> {
  const { error, response } = result
  if (response.status !== 412) return result
  const { current } = error as Schemas['ProblemeDeProduitPerime']
  if (current) throw new StaleProduct(depuisReponse(response, error), current)
  return result
}

/** Change ce que `change` donne, sur la version lue ; rejoué sous la même clé, il ne change rien de plus. */
export const changeProduct = (product: Pick<ProductDetail, 'product_id' | 'version'>, change: ProductChange, key: CleIdempotence) =>
  lit(
    client
      .PATCH('/api/v1/products/{product_id}', {
        params: { path: { product_id: product.product_id }, header: { 'If-Match': ifMatch(product.version), 'Idempotency-Key': key } },
        body: change,
      })
      .then(throwingStale),
  )

/** « Fini » : le produit quitte le stock. `finishId` désigne le « Fini » pour l'annuler ; renvoyé, il ne refait rien. */
export const finishProduct = (productId: string, finishId: string, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/products/{product_id}/finishes', {
      params: { path: { product_id: productId }, header: { 'Idempotency-Key': key } },
      body: { id: finishId },
    }),
  )

/** « Annuler » un « Fini » : le produit revient tel qu'il était, avec une version de plus. */
export const cancelProductFinish = (finishId: string, key: CleIdempotence) =>
  lit(client.POST('/api/v1/product-finishes/{finish_id}/cancellations', { params: { path: { finish_id: finishId }, header: { 'Idempotency-Key': key } } }))
