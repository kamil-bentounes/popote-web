import { http, HttpResponse } from 'msw'
import type { SetupServer } from 'msw/node'
import type { CurrentProposal, Proposal } from '../api/ressources/budget-proposals'
import type { Setup } from '../api/ressources/budget-setup'
import { budgetState, charge, euros, LEA_SEAT, partnerSeat, SAM_SEAT, seat } from './budget'
import { API, problem, type Sent } from './budget-setup'

// Le foyer de Sam (2 600 €) et Léa (1 400 €), budget posé à la version 7 : trois charges à deux, 1 070 € par mois, et une à Sam.
export function posedSetup(overrides: Partial<Setup> = {}): Setup {
  const accepted = { income_confirmed: true, share_accepted: true }
  return {
    state: 'posed',
    plan_version: 7,
    step: null,
    theme: null,
    share_rule: 'income',
    places: [seat({ income: euros(260_000), ...accepted }), partnerSeat({ income: euros(140_000), linked: true, ...accepted })],
    charges: [
      charge({ label: 'Loyer', code: 'rent', amount: euros(95_000) }),
      charge({ id: '00000000-0000-4000-8000-0000000000e2', label: 'Électricité', code: 'electricity', amount: euros(6_000) }),
      charge({ id: '00000000-0000-4000-8000-0000000000e3', label: 'Copropriété', code: 'condo', amount: euros(18_000), period: 'quarter', due_month: 1 }),
      charge({ id: '00000000-0000-4000-8000-0000000000e4', label: 'Forfait mobile', code: 'mobile_plan', theme: 5, scope: 'seat', owner_seat_id: SAM_SEAT, amount: euros(2_000) }),
    ],
    forgotten: [],
    totals: { shared: euros(107_000), seats: [{ seat_id: SAM_SEAT, own: euros(2_000) }, { seat_id: LEA_SEAT, own: euros(0) }] },
    ...overrides,
  }
}

export const PROPOSAL = '00000000-0000-4000-8000-0000000000d1'

// Les virements que rend l'API selon les revenus, à l'euro supérieur : 696 € et 375 € aujourd'hui ; 714 € et 357 € si Sam gagne 2 800 €.
const transfers = (sam: number, lea: number) => [
  { seat_id: SAM_SEAT, amount: euros(sam) },
  { seat_id: LEA_SEAT, amount: euros(lea) },
]

export function proposal(overrides: Partial<Proposal> = {}): Proposal {
  return {
    id: PROPOSAL,
    kind: 'plan',
    state: 'open',
    author_seat_id: SAM_SEAT,
    author_name: 'Sam',
    i_am_author: true,
    changes: [{ type: 'income', seat_id: SAM_SEAT, before_cents: 260_000, after_cents: 280_000 }],
    created_at: '2026-11-13T09:00:00Z',
    answered_at: null,
    effective_month: '2026-12-01',
    current_transfers: transfers(69_600, 37_500),
    new_transfers: transfers(71_400, 35_700),
    ...overrides,
  }
}

/**
 * Les réglages d'un budget posé, côté API : le plan garde ce qu'on lui écrit et tient sa version (`If-Match`, `409 plan_perime`) ;
 * un revenu changé ouvre une proposition pour l'autre si elle a déjà dit « D'accord » (sinon, accord d'office), une seule à la fois
 * (`409 proposition_en_cours`) ; la retirer rend le dernier budget accepté. `effectiveMonth` : le premier virement pas encore préparé,
 * que l'API choisit.
 */
export function fakeSettings(serveur: SetupServer, { setup = posedSetup(), current = { proposal: null, last_answered: null } as CurrentProposal, effectiveMonth = '2026-12-01' } = {}) {
  const api = { setup: structuredClone(setup), current: structuredClone(current), sent: [] as Sent[] }
  // Le dernier budget accepté par les deux : le plan, sans les revenus que change la proposition ouverte.
  let accepted = setup.places.map((place) => {
    const change = current.proposal?.changes.find((other) => other.type === 'income' && other.seat_id === place.id)
    return typeof change?.before_cents === 'number' ? { ...place, income: euros(change.before_cents) } : place
  })
  const note = async (request: Request) => {
    const text = await request.clone().text()
    api.sent.push({
      method: request.method,
      path: new URL(request.url).pathname.replace('/api/v1', ''),
      ifMatch: request.headers.get('If-Match'),
      key: request.headers.get('Idempotency-Key'),
      body: text === '' ? null : JSON.parse(text),
    })
  }
  serveur.use(
    http.get(`${API}/budget/setup`, () => HttpResponse.json(api.setup)),
    http.get(`${API}/budget/proposals/current`, () => HttpResponse.json(api.current)),
    http.get(`${API}/me/budget`, () => HttpResponse.json(budgetState())),
    http.put(`${API}/budget/seats/:seatId/income`, async ({ request, params }) => {
      await note(request)
      if (request.headers.get('If-Match') !== `"v${api.setup.plan_version}"`) return problem(409, 'plan_perime', { draft: api.setup })
      if (api.current.proposal) return problem(409, 'proposition_en_cours')
      const { amount } = (await request.json()) as { amount: { amount_cents: number } }
      const before = api.setup.places.find((place) => place.id === params.seatId)?.income?.amount_cents ?? 0
      const plan_version = api.setup.plan_version + 1
      const places = api.setup.places.map((place) => (place.id === params.seatId ? { ...place, income: euros(amount.amount_cents) } : place))
      api.setup = { ...api.setup, plan_version, places }
      const asked = api.setup.places.some((place) => !place.is_me && place.linked && place.share_accepted)
      if (asked) {
        const changes = [{ type: 'income' as const, seat_id: String(params.seatId), before_cents: before, after_cents: amount.amount_cents }]
        api.current = { proposal: proposal({ changes, effective_month: effectiveMonth }), last_answered: api.current.last_answered }
      } else accepted = places
      return HttpResponse.json({ seat_id: params.seatId, income: euros(amount.amount_cents), plan_version, proposal_id: asked ? PROPOSAL : null, auto_accepted: !asked })
    }),
    http.post(`${API}/budget/proposals/:id/withdrawals`, async ({ request, params }) => {
      await note(request)
      const { proposal: open, last_answered } = api.current
      if (open === null || open.id !== params.id) {
        return last_answered !== null && last_answered.id === params.id && last_answered.state === 'withdrawn' ? HttpResponse.json({ state: 'withdrawn' }) : problem(404, 'proposition_introuvable')
      }
      if (!open.i_am_author) return problem(403, 'seul_l_auteur_retire')
      api.setup = { ...api.setup, plan_version: api.setup.plan_version + 1, places: accepted }
      api.current = { proposal: null, last_answered: { ...open, state: 'withdrawn', answered_at: '2026-11-13T10:00:00Z', new_transfers: [] } }
      return HttpResponse.json({ state: 'withdrawn' }, { status: 201 })
    }),
  )
  return {
    get setup() {
      return api.setup
    },
    get current() {
      return api.current
    },
    set current(current: CurrentProposal) {
      api.current = current
    },
    sent: api.sent,
  }
}
