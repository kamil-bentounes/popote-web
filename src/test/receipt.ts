import { http, HttpResponse } from 'msw'
import type { SetupServer } from 'msw/node'
import type { ReceiptDraft, ReceiptDraftLine, ReceiptLine } from '../api/ressources/receipts'
import { API, problem, type Write } from './cooking'

// Le ticket simulé comme l'API le tient : la lecture rend un brouillon à la version 1 ; corrigé à la version vue (`If-Match`), il
// remplace toutes ses lignes et les rapproche à nouveau (`recognized` : le libellé d'un aliment connu, et la ligne de la liste qui
// l'attend) ; enregistré une fois, il rend le même ticket ensuite. Chaque lecture et chaque écriture est notée telle qu'elle part.

export const DRAFT_ID = '00000000-0000-4000-a000-000000000001'
const RECEIPT_ID = '00000000-0000-4000-a000-000000000002'

/** Une ligne lue : reconnue quand elle porte un aliment. */
export const receiptLine = (label: string, priceCents: number | null, overrides: Partial<ReceiptDraftLine> = {}): ReceiptDraftLine => ({
  label,
  quantity: null,
  unit: null,
  price_cents: priceCents,
  food_id: null,
  line_key: null,
  needs_check: false,
  confidence: 0.9,
  ...overrides,
})

export const receiptDraft = (lines: readonly ReceiptDraftLine[], overrides: Partial<ReceiptDraft> = {}): ReceiptDraft => ({
  id: DRAFT_ID,
  version: 1,
  expires_at: '2026-11-22T10:00:00Z',
  receipt_id: null,
  store: 'Supermarché du Centre',
  total_cents: 6_180,
  needs_check: false,
  lines: [...lines],
  ...overrides,
})

interface FakeReceiptOptions {
  /** Ce que rend chaque lecture, dans l'ordre ; la dernière se répète. Un `Response` est rendu tel quel (un refus). */
  readings: readonly (ReceiptDraft | (() => Response))[]
  /** Ce que le rapprochement reconnaît, par libellé : l'aliment et la ligne de la liste. */
  recognized?: Record<string, Pick<ReceiptDraftLine, 'food_id' | 'line_key'>>
}

export function fakeReceipt(server: SetupServer, { readings, recognized = {} }: FakeReceiptOptions) {
  let draft: ReceiptDraft | null = null
  const photos: { type: string; content: string }[] = []
  const writes: Write[] = []
  let failNext: (() => Response) | null = null

  const answer = (status: number) => HttpResponse.json(draft, { status, headers: { ETag: `"v${draft!.version}"` } })
  const matched = (line: ReceiptLine): ReceiptDraftLine => ({
    ...line,
    food_id: recognized[line.label]?.food_id ?? null,
    line_key: recognized[line.label]?.line_key ?? null,
    needs_check: false,
    confidence: 1,
  })

  server.use(
    http.post(`${API}/receipt-readings`, async ({ request }) => {
      const form = await request.formData()
      for (const part of form.getAll('photo')) {
        if (part instanceof Blob) photos.push({ type: part.type, content: await part.text() })
      }
      const reading = readings[Math.min(photos.length, readings.length) - 1]!
      if (typeof reading === 'function') return reading()
      draft = structuredClone(reading)
      return answer(201)
    }),
    http.get(`${API}/receipt-drafts/:id`, ({ params }) =>
      draft === null || params.id !== draft.id ? problem(404, 'brouillon_introuvable') : answer(200),
    ),
    http.patch(`${API}/receipt-drafts/:id`, async ({ request, params }) => {
      const body = (await request.json()) as { lines: ReceiptLine[] }
      writes.push({
        method: 'PATCH',
        path: `receipt-drafts/${String(params.id)}`,
        key: request.headers.get('Idempotency-Key'),
        ifMatch: request.headers.get('If-Match'),
        body,
      })
      if (failNext !== null) {
        const fail = failNext
        failNext = null
        return fail()
      }
      if (draft === null || params.id !== draft.id) return problem(404, 'brouillon_introuvable')
      if (draft.receipt_id !== null) return problem(409, 'ticket_deja_enregistre', { receipt_id: draft.receipt_id })
      if (request.headers.get('If-Match') !== `"v${draft.version}"`) return problem(412, 'precondition_echouee')
      draft = { ...draft, version: draft.version + 1, lines: body.lines.map(matched) }
      return answer(200)
    }),
    http.post(`${API}/receipts`, async ({ request }) => {
      const body = (await request.json()) as { draft_id: string; version: number }
      writes.push({ method: 'POST', path: 'receipts', key: request.headers.get('Idempotency-Key'), body })
      if (failNext !== null) {
        const fail = failNext
        failNext = null
        return fail()
      }
      if (draft === null || body.draft_id !== draft.id) return problem(404, 'brouillon_introuvable')
      if (draft.receipt_id !== null) return HttpResponse.json({ receipt_id: draft.receipt_id }, { status: 200 })
      if (body.version !== draft.version) return problem(412, 'precondition_echouee')
      draft = { ...draft, receipt_id: RECEIPT_ID }
      return HttpResponse.json({ receipt_id: RECEIPT_ID }, { status: 201 })
    }),
  )

  return {
    photos,
    writes,
    /** L'autre téléphone de la personne corrige ou enregistre le brouillon : la version vue est périmée. */
    changeElsewhere: (change: Partial<Pick<ReceiptDraft, 'lines' | 'receipt_id'>>) => {
      draft = { ...draft!, ...change, version: draft!.version + 1 }
    },
    /** Le brouillon échoit (sept jours) : il n'existe plus. */
    expire: () => {
      draft = null
    },
    /** La prochaine écriture rend ce refus. */
    failNextWrite: (fail: () => Response) => {
      failNext = fail
    },
  }
}
