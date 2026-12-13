import { http, HttpResponse } from 'msw'
import type { SetupServer } from 'msw/node'
import type { CostCandidate, SessionCost } from '../api/ressources/cooking-cost'
import { API, problem, type Write } from './cooking'

// Le coût par la banque simulé comme l'API le tient : chaque session a ses achats proposés, les plus récents d'abord. Une opération
// n'est rattachée qu'à une session : proposée à plusieurs, « Oui » sans `session_id` rend `409 session_a_preciser` avec leurs jours ;
// rattachée, elle sort des propositions de toutes, et la rattacher ailleurs rend `409 operation_deja_rattachee`. « Non » ne la retire
// que de la session de l'URL.

/** Un achat « Courses » de la banque. */
export const purchase = (rank: number, amountCents: number, day: string): CostCandidate => ({
  operation_id: `00000000-0000-4000-9000-${String(rank).padStart(12, '0')}`,
  day,
  merchant_code: 'supermarche_du_port',
  amount_cents: amountCents,
})

interface FakeCostOptions {
  /** Les achats proposés à chaque session, les plus récents d'abord. */
  candidates: Record<string, readonly CostCandidate[]>
  /** Le jour de chaque session, que dit le `409 session_a_preciser`. */
  days?: Record<string, string>
  /** Les courses par part d'une session après un rattachement ; 6,18 € sinon. */
  costs?: Record<string, Omit<SessionCost, 'speakable'>>
}

export function fakeCost(server: SetupServer, { candidates, days = {}, costs = {} }: FakeCostOptions) {
  const offered = new Map(Object.entries(candidates).map(([session, items]) => [session, [...items]]))
  const linked = new Map<string, string>()
  const writes: Write[] = []
  const reads: string[] = []
  let failNext: number | null = null

  const offeredTo = (operation: string) =>
    [...offered].filter(([, items]) => items.some((item) => item.operation_id === operation)).map(([id]) => id)
  const withdraw = (session: string, operation: string) =>
    offered.set(
      session,
      (offered.get(session) ?? []).filter((item) => item.operation_id !== operation),
    )

  server.use(
    http.get(`${API}/cooking-sessions/:id/cost-candidates`, ({ params }) => {
      const id = String(params.id)
      reads.push(id)
      return HttpResponse.json({ items: offered.get(id) ?? [], speakable: false })
    }),
    http.post(`${API}/cooking-sessions/:id/cost-links`, async ({ request, params }) => {
      const id = String(params.id)
      const body = (await request.json()) as { operation_id: string; session_id?: string }
      writes.push({ method: 'POST', path: `cost-links/${id}`, key: request.headers.get('Idempotency-Key'), body })
      if (failNext !== null) {
        const status = failNext
        failNext = null
        return problem(status, 'erreur_interne')
      }
      const chosen = body.session_id ?? id
      const owner = linked.get(body.operation_id)
      if (owner !== undefined) return owner === chosen ? linkedTo(chosen) : problem(409, 'operation_deja_rattachee')
      const running = offeredTo(body.operation_id)
      if (!running.includes(id)) return problem(404, 'operation_introuvable')
      if (body.session_id === undefined && running.length > 1) {
        return problem(409, 'session_a_preciser', { sessions: running.map((session) => ({ id: session, day: days[session] })) })
      }
      linked.set(body.operation_id, chosen)
      for (const session of running) withdraw(session, body.operation_id)
      return linkedTo(chosen)
    }),
    http.post(`${API}/cooking-sessions/:id/cost-links/refusals`, async ({ request, params }) => {
      const id = String(params.id)
      const body = (await request.json()) as { operation_id: string }
      writes.push({ method: 'POST', path: `refusals/${id}`, key: request.headers.get('Idempotency-Key'), body })
      withdraw(id, body.operation_id)
      return new HttpResponse(null, { status: 204 })
    }),
  )

  function linkedTo(session: string) {
    const cost = costs[session] ?? { cents_per_part: 618, approximate: false }
    return HttpResponse.json({ session_id: session, cost: { ...cost, speakable: false } })
  }

  return {
    writes,
    reads,
    /** L'autre téléphone a répondu « Oui » pour cette session entre-temps. */
    linkElsewhere: (operation: string, session: string) => {
      linked.set(operation, session)
      for (const each of offeredTo(operation)) withdraw(each, operation)
    },
    /** La prochaine écriture échoue avec ce statut. */
    failNext: (status: number) => {
      failNext = status
    },
  }
}
