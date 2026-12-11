import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

// Route absente du contrat : les routes de la banque (B5, B6) ne sont pas encore dans `contrat/openapi.json`. Leurs types sont
// écrits ici, à la main, d'après la branche `feat/banque-retour` de popote-api (banques, départ, retour, lecture) et d'après son
// plan pour les connexions (`GET /budget/bank-connections`, `PUT …/{id}/accounts`, pas encore écrites). Les appels passent par
// le client de l'appli (mêmes en-têtes, mêmes événements, même délai). Quand `npm run contrat:sync` les apportera, ce bloc de
// types disparaît au profit de `schema.d.ts`, et `tsc -b` dira ce qui diffère.

type Problem = components['schemas']['ProblemDetails']
type Answer<Body> = { headers: { [name: string]: unknown }; content: { 'application/json': Body } }
type Failure = { headers: { [name: string]: unknown }; content: { 'application/problem+json': Problem } }
type Failures = { 400: Failure; 401: Failure; 403: Failure; 404: Failure; 409: Failure; 410: Failure; 422: Failure; 429: Failure; 503: Failure }
type NoParameters = { query?: never; header?: never; path?: never; cookie?: never }
type NoMethods = { get?: never; put?: never; post?: never; delete?: never; options?: never; head?: never; patch?: never; trace?: never }
type Path<Methods> = Omit<NoMethods, keyof Methods> & Methods & { parameters: NoParameters }

/** Une banque du prestataire ; un groupe (`entities_count` > 1) a ses caisses, qu'on liste par `?group=`. */
export interface BankProposal {
  name: string
  country: string
  group: { name: string } | null
  entities_count: number
}

export interface BankPage {
  items: BankProposal[]
  next_cursor: string | null
}

/** Ce que l'accès permettra (D33) : les phrases sont celles de l'écran, les nombres ceux de l'API. */
export interface Disclosure {
  automatic_reads_per_day: number
  balance: boolean
  consent_days: number
  manual_refresh: boolean
  max_unattended_reads_per_24h: number
  min_reads_per_day: number
}

export interface AuthorizationStarted {
  id: string
  /** L'adresse de la banque : l'écran ne s'y rend que si elle est en `https` (`isHttpsAddress`). */
  url: string
  expires_at: string
  disclosure: Disclosure
}

export type ReturnOutcome = 'received' | 'refused' | 'no_accounts'

export interface BankAccount {
  /** Une référence tirée par Popote, jamais l'identifiant de la banque. */
  id: string
  last4: string
  kind: string
  chosen: boolean
}

export interface BankConnection {
  id: string
  account_use: 'joint' | 'personal'
  owner: { first_name: string | null; is_me: boolean }
  can_manage: boolean
  state: 'choosing_account' | 'reading' | 'connected' | 'unreachable' | 'expiring' | 'stopped'
  valid_until: string | null
  /** La version que l'écriture rappelle par `If-Match`. */
  version: number
  accounts: BankAccount[]
}

export interface Reading {
  id: string
  connection_id: string
  account_id: string | null
  started_at: string
  finished_at: string | null
  outcome: 'running' | 'ok' | 'partial' | 'unreachable' | 'rate_limited' | 'lost_access' | 'failed'
  pages: number
  new_operations: number
  pending: number
  with_person: boolean
}

interface BankPaths {
  '/api/v1/budget/banks': Path<{
    get: {
      parameters: { query?: { query?: string | null; group?: string | null; limit?: number; cursor?: string | null }; header?: never; path?: never; cookie?: never }
      requestBody?: never
      responses: { 200: Answer<BankPage> } & Failures
    }
  }>
  '/api/v1/budget/bank-authorizations': Path<{
    post: {
      parameters: { query?: never; header: { 'Idempotency-Key': string }; path?: never; cookie?: never }
      requestBody: {
        content: {
          'application/json': { id: string; purpose: 'new' | 'renew' | 'take_over'; account_use: 'joint' | 'personal'; aspsp?: { name: string; country: string } | null }
        }
      }
      responses: { 201: Answer<AuthorizationStarted> } & Failures
    }
  }>
  '/api/v1/budget/bank-authorizations/returns': Path<{
    post: {
      parameters: NoParameters
      requestBody: { content: { 'application/json': { state: string; code?: string | null; error?: string | null } } }
      responses: { 200: Answer<{ outcome: ReturnOutcome }> } & Failures
    }
  }>
  '/api/v1/budget/bank-connections': Path<{
    get: { parameters: NoParameters; requestBody?: never; responses: { 200: Answer<{ items: BankConnection[] }> } & Failures }
  }>
  '/api/v1/budget/bank-connections/{connection_id}/accounts': Omit<NoMethods, 'put'> & {
    parameters: NoParameters
    put: {
      parameters: { query?: never; header: { 'If-Match': string }; path: { connection_id: string }; cookie?: never }
      requestBody: { content: { 'application/json': { account_ids: string[]; confirm_joint: boolean } } }
      responses: { 200: Answer<BankConnection> } & Failures
    }
  }
  '/api/v1/budget/bank-readings': Path<{
    post: {
      parameters: { query?: never; header: { 'Idempotency-Key': string }; path?: never; cookie?: never }
      requestBody: { content: { 'application/json': { id: string; connection_id: string; account_id?: string | null } } }
      responses: { 200: Answer<Reading>; 201: Answer<Reading> } & Failures
    }
  }>
  '/api/v1/budget/bank-readings/{reading_id}': Omit<NoMethods, 'get'> & {
    parameters: NoParameters
    get: {
      parameters: { query?: never; header?: never; path: { reading_id: string }; cookie?: never }
      requestBody?: never
      responses: { 200: Answer<Reading> } & Failures
    }
  }
}

// Le même client, vu avec les routes de la banque : `openapi-fetch` ne lit les chemins qu'au type.
const bank = client as unknown as Client<BankPaths>

/** Combien de banques montre la première liste, avant « Toutes les banques » (capture 16). */
export const COMMON_BANKS = 4
const ALL_BANKS = 100

/**
 * Les banques, ou les caisses d'un groupe (`group`), page à page. Sans recherche, la première liste n'en montre que quelques-unes,
 * les plus courantes selon l'API ; « Toutes les banques » (`all`) demande la liste entière.
 */
export const banksOptions = ({ query, group, all }: { query: string; group: string | null; all: boolean }) => {
  const limit = all || query !== '' || group !== null ? ALL_BANKS : COMMON_BANKS
  return infiniteQueryOptions({
    queryKey: ['budget', 'banks', { query, group, limit }],
    queryFn: ({ signal, pageParam }) =>
      lit(
        bank.GET('/api/v1/budget/banks', {
          params: { query: { ...(query === '' ? {} : { query }), ...(group === null ? {} : { group }), limit, ...(pageParam === null ? {} : { cursor: pageParam }) } },
          signal,
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
    // La liste change peu (l'API la garde 24 h) : la relire à chaque lettre retapée ne sert à rien.
    staleTime: 5 * 60_000,
  })
}

export const startAuthorization = (body: { id: string; aspsp: { name: string; country: string } }, key: CleIdempotence) =>
  lit(
    bank.POST('/api/v1/budget/bank-authorizations', {
      params: { header: { 'Idempotency-Key': key } },
      body: { id: body.id, purpose: 'new', account_use: 'joint', aspsp: body.aspsp },
    }),
  )

/** Le jeton de la demande d'accord tel que l'API le forme (`<uuid>.<secret>`) : rien d'autre ne part. */
const TOKEN = /^[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/
export const isReturnToken = (value: unknown): value is string => typeof value === 'string' && TOKEN.test(value)

/**
 * Échange le jeton du retour (route publique, sans session). C'est l'API qui dit l'issue ; un jeton inconnu, rejoué, périmé ou
 * d'un autre rend `404`. Sans en-tête `Referer` : l'adresse de la page porte encore le jeton à ce moment.
 */
export const returnFromBank = (body: { state: string; code?: string; error?: string }) =>
  lit(bank.POST('/api/v1/budget/bank-authorizations/returns', { body, referrerPolicy: 'no-referrer' }))

export const bankConnectionsOptions = queryOptions({
  queryKey: ['budget', 'bank-connections'],
  queryFn: ({ signal }) => lit(bank.GET('/api/v1/budget/bank-connections', { signal })),
})

/** Le compte joint choisi, confirmé par la personne (« C'est bien votre compte joint ? ») : `confirm_joint` le dit à l'API. */
export const chooseJointAccount = (connection: Pick<BankConnection, 'id' | 'version'>, accountId: string) =>
  lit(
    bank.PUT('/api/v1/budget/bank-connections/{connection_id}/accounts', {
      params: { path: { connection_id: connection.id }, header: { 'If-Match': `"v${connection.version}"` } },
      body: { account_ids: [accountId], confirm_joint: true },
    }),
  )

export const startReading = (body: { id: string; connection_id: string; account_id: string | null }, key: CleIdempotence) =>
  lit(bank.POST('/api/v1/budget/bank-readings', { params: { header: { 'Idempotency-Key': key } }, body }))

export const readingOptions = (id: string) =>
  queryOptions({
    queryKey: ['budget', 'bank-readings', id],
    queryFn: ({ signal }) => lit(bank.GET('/api/v1/budget/bank-readings/{reading_id}', { params: { path: { reading_id: id } }, signal })),
  })

/**
 * L'adresse de la banque est-elle en `https` ? Seule l'API la donne ; l'écran refuse tout le reste (`http:`, `javascript:`, un
 * chemin relatif, une adresse mal formée) plutôt que d'y envoyer la personne.
 */
export function isHttpsAddress(address: unknown): address is string {
  if (typeof address !== 'string') return false
  try {
    return new URL(address).protocol === 'https:'
  } catch {
    return false
  }
}
