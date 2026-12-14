import { queryOptions, useQuery } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

/*
 * Les dépenses à la main et les avances (B9) : confirmer, annuler, répéter une avance et répondre à « Payée deux fois ? » suivent le
 * contrat. Deux routes y MANQUENT encore : la validation d'un bloc de Popote (plan IA, P5) et la liste des avances du mois (DEMANDE
 * API). Leurs formes sont écrites ici, à la main, et passent par le vrai client : quand le contrat les portera, `MissingPaths`
 * s'efface au profit de `paths`. Tant qu'elles manquent, `routes-protegees.ts` ne les connaît pas : une `401` sur l'une d'elles ne
 * mène pas à « Session expirée ». Chaque montant vient de l'API : l'écran n'additionne ni ne retranche rien.
 */

type Amount = components['schemas']['Montant']
type Problem = components['schemas']['ProblemDetails']

export interface Person {
  first_name: string | null
  is_me: boolean
}

/** Le report d'une avance plus grande que le virement : ce qui passe sur le virement d'un mois suivant (`YYYY-MM`). */
export interface Carry {
  amount: Amount
  month: string
}

/** « Courses, au marché », 20 € : une dépense à deux payée par l'un, en liquide ou de son compte (une avance à une ligne de poste). */
export interface ExpenseBlock {
  genre: 'depense'
  id: string
  thread_id: string
  version: number
  /** Le poste, tel que le budget le nomme. */
  post: string
  /** Où, tel que la personne l'a dit (« au marché ») : une donnée, jamais du HTML. */
  place: string | null
  amount: Amount
  cash: boolean
  payer: Person
  /** Le jour de la dépense. */
  incurred_on: string
  /** Ce que le compte joint doit au payeur. */
  owed: Amount
}

/** « Trois charges à deux, payées par toi » : le récapitulatif d'une avance, et le virement d'où elle se retire. */
export interface AdvanceBlock {
  genre: 'avance'
  id: string
  thread_id: string
  version: number
  payer: Person
  lines: { label: string; amount: Amount }[]
  owed: Amount
  /** Le virement d'où elle se retire (`YYYY-MM`) : le premier ni annoncé ni reçu, choisi par l'API (`budget_prochain_virement`). */
  deduct_month: string
  transfer_before: Amount
  transfer_after: Amount
  carried: Carry | null
}

export type BudgetBlock = ExpenseBlock | AdvanceBlock

/** Ce que l'API a fait d'un bloc validé : chaque phrase de l'écran se lit dans ces champs, aucun ne se calcule. */
export type BlockResult =
  | {
      status: 'noted'
      advance: { id: string; version: number }
      /** Le poste après la dépense (« Courses : 345 € sur 500 ») ; nul pour une avance de charges. */
      post: { label: string; spent: Amount; planned: Amount } | null
      owed: Amount
      deduct_month: string
      transfer_after: Amount
      carried: Carry | null
    }
  /** Dite pour l'autre : rien ne change pour lui tant qu'il ne l'a pas confirmée. */
  | { status: 'pending_confirmation'; advance: { id: string; version: number }; payer: Person }
  /** « Pas deux fois » : la charge est déjà passée sur le compte joint ce mois-ci ; rien n'est noté. */
  | { status: 'deja_passee'; line: string; op_date: string }
  /** « Me rembourser plutôt » : rien n'est retiré du virement. */
  | { status: 'reimburse'; advance: { id: string; version: number }; owed: Amount }

/** « Valider », « Me rembourser plutôt », ou l'abandon du bloc. `rembourser` n'est pas dans la liste du plan IA (QUESTION). */
export type BlockAction = 'valider' | 'rembourser' | 'abandonner'

/** Une avance ou une dépense à la main du mois (« Les dernières opérations »), que son payeur ou celui qui l'a dite peut annuler. */
export interface AdvanceEntry {
  id: string
  version: number
  kind: 'expense' | 'advance'
  /** Le poste ou les charges, tels que le budget les nomme. */
  label: string
  amount: Amount
  payer: Person
  incurred_on: string
  state: 'pending_confirmation' | 'confirmed'
  /** Faux une fois le point du mois validé, ou pour qui n'est ni le payeur ni celui qui l'a dite. */
  can_cancel: boolean
}

/** Une avance que l'autre a dite pour moi, à confirmer (B1, `pending_for_me.advances_to_confirm`) : rien ne change avant ma réponse. */
export type AdvanceToConfirm = components['schemas']['AvanceAConfirmer']

/** « Payée deux fois ? » (B1, `double_payments`, D28) : la charge avancée qui passe aussi sur le compte joint. */
export type DoublePayment = components['schemas']['DoublePaiement']

type Json<T> = { content: { 'application/json': T } }
type Fail = { content: { 'application/problem+json': Problem } }
type Fails = { 400: Fail; 401: Fail; 403: Fail; 404: Fail; 409: Fail; 410: Fail; 412: Fail; 422: Fail }
type Writes = { header: { 'If-Match'?: string; 'Idempotency-Key': string } }

interface MissingPaths {
  '/api/v1/threads/{thread_id}/blocks/{block_id}/validations': {
    post: {
      parameters: { path: { thread_id: string; block_id: string } } & Writes
      requestBody: Json<{ version: number; action: BlockAction }>
      responses: { 200: Json<{ result: BlockResult }> } & Fails
    }
  }
  '/api/v1/budget/advances': {
    get: {
      responses: { 200: Json<{ advances: AdvanceEntry[] }> } & Fails
    }
  }
}

const api = client as unknown as Client<MissingPaths>

/** Les avances et dépenses à la main du mois en cours : l'API choisit le mois. */
export const advancesOptions = queryOptions({
  queryKey: ['budget', 'advances'],
  queryFn: ({ signal }) => lit(api.GET('/api/v1/budget/advances', { signal })),
})

// Une panne de cette lecture ne prend pas l'écran : les lignes ne se montrent pas.
export const useAdvances = () => useQuery(advancesOptions)

export const postBlockValidation = (block: Pick<BudgetBlock, 'id' | 'thread_id' | 'version'>, action: BlockAction, key: CleIdempotence) =>
  lit(
    api.POST('/api/v1/threads/{thread_id}/blocks/{block_id}/validations', {
      params: { path: { thread_id: block.thread_id, block_id: block.id }, header: { 'Idempotency-Key': key } },
      body: { version: block.version, action },
    }),
  )

export const patchRecurring = (advance: { id: string; version: number }, recurring: boolean, key: CleIdempotence) =>
  lit(
    client.PATCH('/api/v1/budget/advances/{avance_id}', {
      params: { path: { avance_id: advance.id }, header: { 'If-Match': `"v${advance.version}"`, 'Idempotency-Key': key } },
      body: { recurring },
    }),
  )

export const postConfirmation = (id: string, key: CleIdempotence) =>
  lit(client.POST('/api/v1/budget/advances/{avance_id}/confirmations', { params: { path: { avance_id: id }, header: { 'Idempotency-Key': key } } }))

export const postCancellation = (id: string, key: CleIdempotence) =>
  lit(client.POST('/api/v1/budget/advances/{avance_id}/cancellations', { params: { path: { avance_id: id }, header: { 'Idempotency-Key': key } } }))

/** La réponse vaut pour la version de l'opération que la question donne : rangée entre-temps, l'API rend `412`. */
export const patchDoublePayment = (question: Pick<DoublePayment, 'operation_id' | 'operation_version'>, answer: 'paid_twice' | 'mistaken', key: CleIdempotence) =>
  lit(
    client.PATCH('/api/v1/budget/operations/{id}', {
      params: { path: { id: question.operation_id }, header: { 'If-Match': `"v${question.operation_version}"`, 'Idempotency-Key': key } },
      body: { double_payment: answer },
    }),
  )
