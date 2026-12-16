import { queryOptions, useQuery, type QueryClient } from '@tanstack/react-query'
import { lit, litVide } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

export type Setup = components['schemas']['Setup']
export type Seat = components['schemas']['Place']
export type SetupStep = NonNullable<Setup['step']>
export type Charge = components['schemas']['Charge']
export type ChargeSaid = components['schemas']['ChargeDite']
export type ChargeChange = components['schemas']['ChangementDeCharge']
export type Period = Charge['period']
export type Catalog = components['schemas']['Catalogue']
export type CatalogTheme = components['schemas']['ThemeDuCatalogue']
export type CatalogPill = components['schemas']['PastilleDuCatalogue']
export type Forgotten = components['schemas']['Oubli']
export type ShareRule = components['schemas']['RegleDePartage']['rule']
export type ShareOptions = components['schemas']['OptionsDePartage']
export type ShareOption = components['schemas']['RegleDePartage']

/**
 * Le brouillon du budget (B2) : les places et leurs revenus, les charges, l'étape et le thème où le foyer en est. Il se reprend sur
 * n'importe quel appareil. Sous `['budget']` : poser le budget invalide l'état et le brouillon d'un même geste.
 */
export const setupOptions = queryOptions({
  queryKey: ['budget', 'setup'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/budget/setup', { signal })),
})

/**
 * Sans suspendre, comme l'écran Budget : l'en-tête et les étapes se posent avant la réponse. Seule une PREMIÈRE lecture en panne
 * remonte à la frontière d'erreur : une relecture ratée (la vérification d'une écriture, le retour sur la fenêtre) laisse l'écran
 * sur le brouillon déjà lu, dont la petite ligne dit ce qui reste incertain.
 */
export function useSetup() {
  return useQuery({ ...setupOptions, throwOnError: (_error, query) => query.state.data === undefined })
}

/** Les sept thèmes des charges et leurs pastilles (B2) : des données, rendues telles quelles, comme les libellés des charges. */
export const catalogOptions = queryOptions({
  queryKey: ['budget', 'catalog'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/budget/catalog', { signal })),
})

export const useCatalog = () => useQuery({ ...catalogOptions, throwOnError: (_error, query) => query.state.data === undefined })

/** Le catalogue pour ce que Popote dit, s'il est là : sans lui, elle se tait sur les charges dites ailleurs, et l'écran ne tombe pas. */
export const useCatalogIfAny = (enabled: boolean) => useQuery({ ...catalogOptions, enabled }).data

/** Une écriture refusée parce que le brouillon a changé depuis sa lecture (`409 plan_perime`) : l'API rend le brouillon à jour. */
export class StaleDraft extends Error {
  override readonly name = 'StaleDraft'
  readonly draft: Setup

  constructor(draft: Setup) {
    super('brouillon périmé')
    this.draft = draft
  }
}

type Result<Data> = { data?: Data; error?: unknown; response: Response }

function staleDraftOf(error: unknown): Setup | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error) || error.code !== 'plan_perime') return undefined
  return 'draft' in error && typeof error.draft === 'object' && error.draft !== null ? (error.draft as Setup) : undefined
}

/** `lit`, qui sait en plus reconnaître le brouillon périmé et le rend tel quel (pas de seconde lecture). */
function writesDraft<Data>(call: Promise<Result<Data>>): Promise<Data> {
  return lit(
    call.then((result) => {
      const draft = result.response.status === 409 ? staleDraftOf(result.error) : undefined
      if (draft) throw new StaleDraft(draft)
      return result
    }),
  )
}

/**
 * Une charge écrite ailleurs entre-temps : sa version a changé (`412`, `current`), elle a été retirée (`404`, `null`), ou elle était
 * déjà dite avec un autre montant (`409 charge_existe`, `existing`). L'API rend la charge telle qu'elle est : l'écran la montre.
 */
export class StaleCharge extends Error {
  override readonly name = 'StaleCharge'
  readonly id: string
  readonly current: Charge | null

  constructor(id: string, current: Charge | null) {
    super('charge périmée')
    this.id = id
    this.current = current
  }
}

const field = (error: unknown, name: 'current' | 'existing'): Charge | null =>
  typeof error === 'object' && error !== null && name in error ? ((error as Record<string, Charge | null>)[name] ?? null) : null

/** Avant `lit` : reconnaît une charge écrite ailleurs (voir `StaleCharge`) et la rend telle quelle. */
function writesCharge<Call extends Promise<Result<unknown>>>(id: string, call: Call): Call {
  return call.then((result) => {
    const { status } = result.response
    if (status === 412 || status === 404) throw new StaleCharge(id, status === 412 ? field(result.error, 'current') : null)
    const existing = status === 409 ? field(result.error, 'existing') : null
    if (existing) throw new StaleCharge(id, existing)
    return result
  }) as Call
}

const ifMatch = (version: number) => `"v${version}"`

export const putIncome = (seatId: string, amountCents: number, planVersion: number) =>
  writesDraft(
    client.PUT('/api/v1/budget/seats/{seat_id}/income', {
      params: { path: { seat_id: seatId }, header: { 'If-Match': ifMatch(planVersion) } },
      body: { amount: { amount_cents: amountCents, currency: 'EUR' } },
    }),
  )

export const patchDraft = (change: { step: SetupStep; theme: number | null }, planVersion: number, key: CleIdempotence) =>
  writesDraft(
    client.PATCH('/api/v1/budget/plan', {
      params: { header: { 'If-Match': ifMatch(planVersion), 'Idempotency-Key': key } },
      body: change,
    }),
  )

/** La place de l'autre, qui n'a pas encore rejoint le foyer. L'identifiant est tiré par l'appelant : rejouer ne crée qu'une place. */
export const postSeat = (id: string, displayName: string, key: CleIdempotence) =>
  lit(client.POST('/api/v1/budget/seats', { params: { header: { 'Idempotency-Key': key } }, body: { id, display_name: displayName } }))

/** Pose une charge. L'identifiant est tiré par l'appelant ; la même charge déjà dite (par l'autre, ailleurs) rend celle qui existe. */
export const postCharge = (charge: ChargeSaid, key: CleIdempotence) =>
  lit(writesCharge(charge.id, client.POST('/api/v1/budget/charges', { params: { header: { 'Idempotency-Key': key } }, body: charge })))

export const patchCharge = (id: string, change: ChargeChange, version: number, key: CleIdempotence) =>
  lit(
    writesCharge(
      id,
      client.PATCH('/api/v1/budget/charges/{id}', { params: { path: { id }, header: { 'If-Match': ifMatch(version), 'Idempotency-Key': key } }, body: change }),
    ),
  )

/**
 * Une charge qui change de mains ou de pastille : la neuve posée et l'ancienne (`id`, à sa `version`) retirée d'un bloc. Un refus
 * (l'ancienne changée ou retirée ailleurs, la neuve déjà dite avec un autre montant) ne change rien.
 */
export const moveCharge = (id: string, charge: ChargeSaid, version: number, key: CleIdempotence) =>
  lit(
    writesCharge(
      id,
      client.POST('/api/v1/budget/charges/{id}/moves', { params: { path: { id }, header: { 'If-Match': ifMatch(version), 'Idempotency-Key': key } }, body: charge }),
    ),
  )

export const deleteCharge = (id: string, version: number) =>
  litVide(writesCharge(id, client.DELETE('/api/v1/budget/charges/{id}', { params: { path: { id }, header: { 'If-Match': ifMatch(version) } } })))

/**
 * Les règles de partage et leurs parts (B4), calculées par l'API pour le brouillon à cette version : la version est dans la clé, pour
 * que « C'est bon » parte avec celle des montants affichés. « Autre » n'y est que si `customBps` (la part de la première place) est
 * donné. Une clé par demande : une réponse lente ne prend jamais la place d'une plus récente.
 */
export const shareOptionsOf = (planVersion: number, customBps: number | null) =>
  queryOptions({
    queryKey: ['budget', 'share-options', planVersion, customBps],
    queryFn: ({ signal }) =>
      lit(client.GET('/api/v1/budget/share-options', { params: { query: customBps === null ? {} : { custom_bps: customBps } }, signal })),
  })

export const putShare = (rule: ShareRule, customBps: number | null, planVersion: number) =>
  writesDraft(
    client.PUT('/api/v1/budget/share', {
      params: { header: { 'If-Match': ifMatch(planVersion) } },
      body: rule === 'custom' ? { rule, custom_bps: customBps } : { rule },
    }),
  )

/** Pose le budget (« C'est bon »), à la version des montants affichés : périmée, l'API rend le brouillon à jour. */
export const postValidation = (planVersion: number, key: CleIdempotence) =>
  writesDraft(client.POST('/api/v1/budget/plan-validations', { params: { header: { 'Idempotency-Key': key } }, body: { plan_version: planVersion } }))

/** Relit le brouillon sans se fier au cache : après une écriture sans réponse, c'est lui qui dit ce qui est noté. */
export const fetchFreshSetup = (queryClient: QueryClient) => queryClient.fetchQuery({ ...setupOptions, staleTime: 0 })
