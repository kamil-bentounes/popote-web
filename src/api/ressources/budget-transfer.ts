import { lit, litVide } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'

// Le virement du mois et l'accord de l'autre (spec du monde Budget, § 7 et § 12.1). Chaque écriture porte sa clé d'idempotence,
// tirée par l'appelant et gardée d'un essai à l'autre : rejouer ne refait rien.

// La version lue au premier essai de chaque clé : rejouer une clé rejoue la même demande, même si le budget a changé depuis
// (l'API répond alors `409 plan_perime`, et l'écran tire une clé neuve, qui relit la version).
const acceptedVersions = new Map<CleIdempotence, number>()

/** « D'accord » sur le budget posé par l'autre : la version vient du récapitulatif, relu au premier essai. */
export async function acceptPlan(key: CleIdempotence): Promise<void> {
  let plan_version = acceptedVersions.get(key)
  if (plan_version === undefined) {
    plan_version = (await lit(client.GET('/api/v1/budget/setup'))).plan_version
    acceptedVersions.set(key, plan_version)
  }
  await lit(client.POST('/api/v1/budget/acceptances', { params: { header: { 'Idempotency-Key': key } }, body: { plan_version } }))
}

/** « D'accord » ou « Non » à une proposition de l'autre. */
export const answerProposal = (proposalId: string, answer: 'accept' | 'refuse', key: CleIdempotence) =>
  lit(client.POST('/api/v1/budget/proposals/{proposition_id}/answers', { params: { path: { proposition_id: proposalId }, header: { 'Idempotency-Key': key } }, body: { answer } }))

/** Le virement tel que la personne l'a lu : une écriture porte sa version (`409 virement_perime` s'il a changé depuis). */
export type ReadTransfer = { id: string; version: number }

/** « C'est fait » sur son virement. */
export const declareTransfer = (transfer: ReadTransfer, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/budget/transfers/{virement_id}/declarations', {
      params: { path: { virement_id: transfer.id }, header: { 'Idempotency-Key': key } },
      body: { transfer_version: transfer.version },
    }),
  )

/** « Pas encore fait », qui défait aussi une coche automatique. */
export const retractTransfer = (transfer: ReadTransfer, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/budget/transfers/{virement_id}/retractions', {
      params: { path: { virement_id: transfer.id }, header: { 'Idempotency-Key': key } },
      body: { transfer_version: transfer.version },
    }),
  )

/** « Lui rappeler », un par jour, sans montant (`429 rappel_deja_envoye`). */
export const remindTransfer = (transferId: string, key: CleIdempotence) =>
  lit(client.POST('/api/v1/budget/transfers/{virement_id}/reminders', { params: { path: { virement_id: transferId }, header: { 'Idempotency-Key': key } } }))

// Route absente du contrat, typée à la main d'après la spec : le chemin passe par le client (mêmes en-têtes, mêmes événements), seul
// le type manque.
type MissingRoute = (
  path: string,
  init: { params: { header: { 'Idempotency-Key': CleIdempotence } }; body: unknown },
) => Promise<{ data?: undefined; error?: unknown; response: Response }>
const postMissing = (client as unknown as { POST: MissingRoute }).POST

/**
 * Route absente du contrat : la réponse à « C'est le tien ? ». Le plan de l'API la pose sur l'opération
 * (`POST /budget/operations/{id}/transfer-attributions`, `{seat_id | null}`), mais B1 ne donne ni l'opération ni les places :
 * elle est simulée sur le virement de la personne, qui dit si le crédit est le sien.
 */
export const claimTransfer = (transferId: string, mine: boolean, key: CleIdempotence) =>
  litVide(postMissing(`/api/v1/budget/transfers/${encodeURIComponent(transferId)}/claims`, { params: { header: { 'Idempotency-Key': key } }, body: { mine } }))
