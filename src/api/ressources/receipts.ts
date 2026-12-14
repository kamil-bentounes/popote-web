import { queryOptions } from '@tanstack/react-query'
import { lit } from '../appel'
import { client, creeClient } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

// « Scanner le ticket pour apprendre les prix » (spec du monde Cuisiner, § 13) : une photo lue en brouillon, corrigé, puis enregistré.

type Schemas = components['schemas']
export type ReceiptDraft = Schemas['ReceiptDraft']
export type ReceiptDraftLine = Schemas['DraftLine']
/** Une ligne telle qu'on la renvoie : l'API recalcule l'aliment, la ligne de la liste et le doute. */
export type ReceiptLine = Schemas['ReceiptLine']

// La lecture attend un modèle de vision en une seule requête, comme celle d'une recette.
const readingClient = creeClient({ delaiMs: 95_000 })

/**
 * Lit la photo d'un ticket, déjà réduite sur l'appareil. La même photo relue dans les sept jours rend le même brouillon, sans reprendre
 * un usage du mois : la redonner après une coupure est sans danger. Le contrat type la partie binaire en chaîne : `body` n'est là que
 * pour lui, le formulaire part tel quel et le navigateur pose sa frontière.
 */
export const readReceipt = (photo: Blob) =>
  lit(
    readingClient.POST('/api/v1/receipt-readings', {
      body: { photo: '' },
      bodySerializer: () => {
        const form = new FormData()
        form.append('photo', photo, 'ticket.jpg')
        return form
      },
    }),
  )

/** Le brouillon d'un ticket lu : il n'est qu'à la personne, et ne change que par ses écritures, que l'écran pose dans le cache. */
export const receiptDraftOptions = (id: string) =>
  queryOptions({
    queryKey: ['cuisiner', 'ticket', id],
    queryFn: ({ signal }) => lit(client.GET('/api/v1/receipt-drafts/{id}', { params: { path: { id } }, signal })),
    staleTime: Infinity,
  })

const ifMatch = (version: number) => `"v${version}"`

/** Remplace toutes les lignes du brouillon lu à `version` ; l'API les nettoie et les rapproche à nouveau. */
export const changeReceiptLines = (id: string, version: number, lines: readonly ReceiptLine[], key: CleIdempotence) =>
  lit(
    client.PATCH('/api/v1/receipt-drafts/{id}', {
      params: { path: { id }, header: { 'If-Match': ifMatch(version), 'Idempotency-Key': key } },
      body: { lines: [...lines] },
    }),
  )

/** « Enregistrer » : le ticket relu à `version` apprend ses prix au foyer, une seule fois par brouillon. */
export const saveReceipt = (draftId: string, version: number, key: CleIdempotence) =>
  lit(client.POST('/api/v1/receipts', { params: { header: { 'Idempotency-Key': key } }, body: { draft_id: draftId, version } }))
