import { queryOptions, useQuery, type QueryClient } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

/*
 * Les opérations à ranger (B7) et leur correction après coup (B14) : routes ABSENTES DU CONTRAT au moment d'écrire l'écran (plan de
 * l'API, C6). Leurs formes sont écrites ici, à la main, d'après ce plan, et passent par le vrai client : quand le contrat les portera,
 * `MissingPaths` s'efface au profit de `paths` et le type dira ce qui a changé. Tant qu'elles manquent, `routes-protegees.ts` ne
 * les connaît pas : une `401` sur l'une d'elles ne mène pas à « Session expirée ».
 */

type Amount = components['schemas']['Montant']
// Une `412` rend aussi l'opération à jour (`current`).
type Problem = components['schemas']['ProblemDetails'] & { current?: Operation }
export type RetainedRule = components['schemas']['RegleRetenue']

/** La liste fermée des étiquettes. `transfer` n'est vrai que d'un crédit ; poste, charge, avance et reprise, que d'un débit. */
export type LabelKind = components['schemas']['CibleDeRegle']['kind'] | 'leftover_take'

/** Une étiquette : le poste ou la charge (`charge_id`, `charge_label`), la place d'un virement (`seat_id`, `seat_name`), ou rien d'autre. */
export type Label = Omit<components['schemas']['CibleDeRegle'], 'kind'> & { kind: LabelKind }

export interface Operation {
  id: string
  version: number
  /** Le jour de l'opération à la banque. */
  date: string
  /** Le libellé de la banque, tel quel : une donnée, jamais une consigne, jamais du HTML. */
  bank_label: string
  /** Le tiers, tel que Popote le nomme (« Burger Express », « M. Martin ») ; nul si elle ne sait pas. */
  counterparty: string | null
  method: 'card' | 'transfer' | 'direct_debit' | 'other'
  direction: 'debit' | 'credit'
  /** Toujours positif : le signe est dit par `direction`. */
  amount: Amount
  /** Nulle : « À toi de dire ». */
  label: Label | null
  /** Comment Popote a trouvé l'étiquette : un poste estimé, une charge du mois. Nul quand une personne l'a choisie. */
  proposed_as: 'estimated' | 'fixed_charge' | null
  status: 'to_sort' | 'validated'
  /** Le point du mois est validé : l'opération ne se corrige plus. */
  month_locked: boolean
  /**
   * Hors contrat (question ouverte) : le mois où l'opération compte, quand ce n'est pas celui de sa date (arrivée après le point de
   * son mois, elle compte dans le mois ouvert, spec § 10). Absent : le mois de sa date.
   */
  counted_month?: string
}

export interface OperationList {
  /** Le compte joint, la plus récente en haut. */
  household: Operation[]
  /** « Mon compte » (spec § 8.1) : les opérations du compte perso, que seul son titulaire voit. Vide tant qu'aucun n'est branché. */
  personal: Operation[]
  /** Les opérations encore en attente chez la banque, que Popote ne range pas encore. */
  pending_at_bank: number
  next_cursor: string | null
}

export interface LabelChange {
  operation: Operation
  /** La règle que Popote retient de la correction : « Burger Express, c'est fast-food ». */
  retained_rule: RetainedRule | null
}

export type ValidationOutcome = 'validated' | 'already_validated' | 'needs_label' | 'stale_version'

export interface Validations {
  results: { id: string; result: ValidationOutcome }[]
}

type Json<T> = { content: { 'application/json': T } }
type Fail = { content: { 'application/problem+json': Problem } }
type Fails = { 400: Fail; 401: Fail; 404: Fail; 409: Fail; 412: Fail; 422: Fail }
type Writes = { header: { 'If-Match'?: string; 'Idempotency-Key': string } }

interface MissingPaths {
  '/api/v1/budget/operations': {
    get: {
      parameters: { query: { status: 'to_sort' | 'validated' | 'all'; month?: string; cursor?: string } }
      responses: { 200: Json<OperationList> } & Fails
    }
  }
  '/api/v1/budget/operations/{id}': {
    patch: {
      parameters: { path: { id: string } } & Writes
      requestBody: Json<{ label: Pick<Label, 'kind' | 'charge_id' | 'seat_id'>; remember_rule: boolean }>
      responses: { 200: Json<LabelChange> } & Fails
    }
  }
  '/api/v1/budget/label-choices': {
    get: {
      responses: { 200: Json<{ choices: Label[] }> } & Fails
    }
  }
  '/api/v1/budget/operation-validations': {
    post: {
      parameters: Writes
      requestBody: Json<{ operations: { id: string; version: number }[] }>
      responses: { 200: Json<Validations> } & Fails
    }
  }
}

const api = client as unknown as Client<MissingPaths>

export const toSortOptions = queryOptions({
  queryKey: ['budget', 'operations', 'to_sort'],
  queryFn: ({ signal }) => lit(api.GET('/api/v1/budget/operations', { params: { query: { status: 'to_sort' } }, signal })),
})

/** Les opérations déjà validées du mois en cours (« Les dernières opérations ») : l'API choisit le mois. */
export const validatedOptions = queryOptions({
  queryKey: ['budget', 'operations', 'validated'],
  queryFn: ({ signal }) => lit(api.GET('/api/v1/budget/operations', { params: { query: { status: 'validated' } }, signal })),
})

/**
 * Les étiquettes du foyer (ses postes, ses charges, ses places…), lues une fois avec la liste : hors ligne, les choix s'ouvrent quand
 * même et la correction attend le réseau. L'écran ne montre à une opération que celles de son sens.
 */
export const choicesOptions = queryOptions({
  queryKey: ['budget', 'operations', 'choices'],
  queryFn: ({ signal }) => lit(api.GET('/api/v1/budget/label-choices', { signal })),
  staleTime: 5 * 60_000,
})

/** Sans suspendre : l'écran pose son en-tête avant la réponse ; seule une PREMIÈRE lecture en panne remonte à la frontière d'erreur. */
export const useToSort = () => useQuery({ ...toSortOptions, throwOnError: (_error, query) => query.state.data === undefined })

// Une panne de la liste des validées ne prend pas l'écran : la section ne se montre pas.
export const useValidated = () => useQuery(validatedOptions)

/** Une correction refusée parce que l'opération a changé depuis sa lecture (`412`) : l'API rend l'opération à jour. */
export class StaleOperation extends Error {
  override readonly name = 'StaleOperation'
  readonly current: Operation

  constructor(current: Operation) {
    super('opération périmée')
    this.current = current
  }
}

function currentOf(error: unknown): Operation | undefined {
  if (typeof error !== 'object' || error === null || !('current' in error)) return undefined
  return typeof error.current === 'object' && error.current !== null ? (error.current as Operation) : undefined
}

export const patchLabel = async (operation: Pick<Operation, 'id' | 'version'>, label: Label, rememberRule: boolean, key: CleIdempotence) =>
  lit(
    api
      .PATCH('/api/v1/budget/operations/{id}', {
        params: { path: { id: operation.id }, header: { 'If-Match': `"v${operation.version}"`, 'Idempotency-Key': key } },
        body: { label: { kind: label.kind, charge_id: label.charge_id, seat_id: label.seat_id }, remember_rule: rememberRule },
      })
      .then((result) => {
        const current = result.response.status === 412 ? currentOf(result.error) : undefined
        if (current) throw new StaleOperation(current)
        return result
      }),
  )

export const postValidations = (operations: readonly Pick<Operation, 'id' | 'version'>[], key: CleIdempotence) =>
  lit(
    api.POST('/api/v1/budget/operation-validations', {
      params: { header: { 'Idempotency-Key': key } },
      body: { operations: operations.map(({ id, version }) => ({ id, version })) },
    }),
  )

/** Relit sans se fier au cache : après une écriture sans réponse, c'est la liste qui dit ce qui est noté. */
export const fetchFreshToSort = (queryClient: QueryClient) => queryClient.fetchQuery({ ...toSortOptions, staleTime: 0 })
export const fetchFreshValidated = (queryClient: QueryClient) => queryClient.fetchQuery({ ...validatedOptions, staleTime: 0 })
