import { queryOptions, useQuery } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

/*
 * Les dépenses à la main et les avances (B9) : la liste du mois, confirmer, annuler, répéter une avance et répondre à « Payée deux
 * fois ? ». Elles s'écrivent par la validation d'un bloc de Popote (`validateBlock`, `assistant.ts`). Chaque montant vient de l'API :
 * l'écran n'additionne ni ne retranche rien.
 */

/** Une avance ou une dépense à la main du mois (« Les dernières opérations »), que son payeur ou celui qui l'a dite peut annuler. */
export type AdvanceEntry = components['schemas']['AvanceDuMois']

/** Une avance que l'autre a dite pour moi, à confirmer (B1, `pending_for_me.advances_to_confirm`) : rien ne change avant ma réponse. */
export type AdvanceToConfirm = components['schemas']['AvanceAConfirmer']

/** « Payée deux fois ? » (B1, `double_payments`, D28) : la charge avancée qui passe aussi sur le compte joint. */
export type DoublePayment = components['schemas']['DoublePaiement']

/** Les avances et dépenses à la main du mois en cours : l'API choisit le mois. */
export const advancesOptions = queryOptions({
  queryKey: ['budget', 'advances'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/budget/advances', { signal })),
})

// Une panne de cette lecture ne prend pas l'écran : les lignes ne se montrent pas.
export const useAdvances = () => useQuery(advancesOptions)

/**
 * Les avances répétées du foyer, la dernière de chaque série, de quelque mois qu'elle soit (ligne « Avances » des réglages). Sous
 * `['budget', 'advances']` : ce qui relit les avances du mois relit aussi celles-ci.
 */
export const recurringAdvancesOptions = queryOptions({
  queryKey: ['budget', 'advances', 'recurring'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/budget/advances', { params: { query: { recurring: true } }, signal })),
})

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
