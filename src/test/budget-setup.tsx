import { QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { SetupServer } from 'msw/node'
import { StrictMode } from 'react'
import type { BankConnection } from '../api/ressources/budget-bank'
import type { Charge, ChargeChange, ChargeSaid, Setup, ShareOptions, ShareRule } from '../api/ressources/budget-setup'
import { creeQueryClient } from '../api/query-client'
import { creeRouteur } from '../router'
import { MotionProvider } from '../ui/MotionProvider'
import { catalog, euros, setupDraft, withMonthly } from './budget'

// « Poser le budget » sur le VRAI arbre de routes, le vrai client et les vrais réglages des écritures : seul le réseau est simulé,
// par un faux brouillon qui tient ses versions comme l'API (`If-Match`, `409 plan_perime` avec le brouillon à jour, `412` d'une charge).
export const API = 'http://localhost:3000/api/v1'
export const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }

export type Sent = { method: string; path: string; ifMatch: string | null; key: string | null; body: unknown }

export const problem = (status: number, code: string, extra: object = {}) =>
  HttpResponse.json({ type: `https://notre-popote.fr/problemes/${code}`, title: code, status, detail: code, instance: 'r1', code, ...extra }, { status, headers: { 'Content-Type': 'application/problem+json' } })

// Les compteurs, comme `budget_totaux()` : par mois, ceux à deux d'un côté, ceux de chaque place de l'autre. Le front ne les calcule pas.
export function totals(draft: Setup): Setup['totals'] {
  const monthly = (charges: Charge[]) => euros(charges.reduce((sum, charge) => sum + charge.monthly.amount_cents, 0))
  return {
    shared: monthly(draft.charges.filter((charge) => charge.scope === 'shared')),
    seats: draft.places.map((place) => ({ seat_id: place.id, own: monthly(draft.charges.filter((charge) => charge.owner_seat_id === place.id)) })),
  }
}

// Les parts, comme `budget_options_de_partage()` : à l'euro supérieur, l'effort en pour cent arrondi, rien sans revenu. Le front ne
// les calcule pas : les tests comparent l'écran à ce que rend ce faux.
export function shareOptions(draft: Setup, customBps: number | null): ShareOptions {
  const total = draft.totals.shared.amount_cents
  const seats = draft.places.toSorted((first, second) => first.slot - second.slot).map((place) => ({ place, income: place.income?.amount_cents ?? 0 }))
  const earned = seats.reduce((sum, seat) => sum + seat.income, 0)
  // Chaque part en fraction entière (numérateur, dénominateur) : aucun arrondi de virgule flottante avant l'euro supérieur.
  const rule = (name: ShareRule, fractions: (readonly [number, number])[] | null) => {
    const parts = (fractions ?? []).map(([numerator, denominator], index) => {
      const { place, income } = seats[index]!
      const share = Math.ceil((total * numerator) / (denominator * 100)) * 100
      return { seat_id: place.id, slot: place.slot, share: euros(share), effort_percent: income > 0 ? Math.floor((share * 200 + income) / (income * 2)) : null }
    })
    return { rule: name, available: fractions !== null, sum: fractions ? euros(parts.reduce((sum, part) => sum + part.share.amount_cents, 0)) : null, parts }
  }
  const rules = [rule('income', earned > 0 ? seats.map(({ income }) => [income, earned] as const) : null), rule('half', [[1, 2], [1, 2]])]
  if (customBps !== null) rules.push(rule('custom', [[customBps, 10_000], [10_000 - customBps, 10_000]]))
  return { total: euros(total), custom_bps: customBps, rules }
}

// L'identité d'une charge (§ 5, « À deux en même temps ») : à qui, sa pastille, et son nom (comparé sans casse ni espaces autour).
const sameIdentity = (charge: Charge, said: ChargeSaid) =>
  charge.scope === said.scope && charge.owner_seat_id === (said.owner_seat_id ?? null) && charge.code === (said.code ?? null) && charge.label.trim().toLowerCase() === said.label.trim().toLowerCase()

/** Le brouillon du foyer côté API : il garde ce qu'on lui écrit, refuse une version périmée et note chaque écriture reçue. */
export function fakeDraft(serveur: SetupServer, initial: Setup = setupDraft()) {
  // Les oublis du brouillon de départ sont la liste fréquente : l'API n'y rend jamais une charge posée.
  const frequent = initial.forgotten
  const unsaid = (charges: Charge[]) => frequent.filter((forgotten) => !charges.some((charge) => charge.code === forgotten.code))
  const api = { draft: { ...structuredClone(initial), forgotten: unsaid(initial.charges), totals: totals(initial) }, sent: [] as Sent[], connections: [] as BankConnection[] }
  const note = async (request: Request) => {
    const url = new URL(request.url)
    const text = await request.clone().text()
    api.sent.push({ method: request.method, path: url.pathname.replace('/api/v1', ''), ifMatch: request.headers.get('If-Match'), key: request.headers.get('Idempotency-Key'), body: text === '' ? null : JSON.parse(text) })
  }
  // Comme l'API : une charge qui change fait avancer la version du brouillon (le récapitulatif affiché n'est plus à jour).
  const setCharges = (charges: Charge[]) => {
    api.draft = { ...api.draft, charges, forgotten: unsaid(charges), plan_version: api.draft.plan_version + 1 }
    api.draft.totals = totals(api.draft)
  }
  const stale = () => problem(409, 'plan_perime', { draft: api.draft })
  // Comme l'API : la charge rejouée (même identifiant) ou déjà dite (même identité, même montant) est celle qui existe ; un autre
  // montant, c'est `409 charge_existe`. Rend les charges qu'aurait le brouillon, sans les écrire.
  type Posed = { charge: Charge; outcome: 'created' | 'already_exists'; charges: Charge[] }
  const pose = (said: ChargeSaid): Posed | Response => {
    const { charges } = api.draft
    const replayed = charges.find((charge) => charge.id === said.id)
    if (replayed) return { charge: replayed, outcome: 'created', charges }
    const existing = charges.find((charge) => sameIdentity(charge, said))
    if (existing) {
      const same = existing.amount.amount_cents === said.amount.amount_cents && existing.period === said.period && existing.due_month === (said.due_month ?? null)
      return same ? { charge: existing, outcome: 'already_exists', charges } : problem(409, 'charge_existe', { outcome: 'exists_other_amount', existing })
    }
    const charge = withMonthly({ owner_seat_id: null, code: null, due_month: null, ...said, version: 1 })
    return { charge, outcome: 'created', charges: [...charges, charge] }
  }
  const answer = ({ charge, outcome }: Posed) =>
    HttpResponse.json({ ...charge, outcome, auto_accepted: false, proposal_id: null }, { status: outcome === 'created' ? 201 : 200 })
  serveur.use(
    http.get(`${API}/budget/setup`, () => HttpResponse.json(api.draft)),
    http.get(`${API}/budget/catalog`, () => HttpResponse.json(catalog())),
    http.get(`${API}/budget/bank-connections`, () => HttpResponse.json({ items: api.connections, next_cursor: null })),
    http.put(`${API}/budget/seats/:seatId/income`, async ({ request, params }) => {
      await note(request)
      if (request.headers.get('If-Match') !== `"v${api.draft.plan_version}"`) return stale()
      const { amount } = (await request.json()) as { amount: { amount_cents: number } }
      const plan_version = api.draft.plan_version + 1
      api.draft = { ...api.draft, plan_version, places: api.draft.places.map((place) => (place.id === params.seatId ? { ...place, income: euros(amount.amount_cents) } : place)) }
      return HttpResponse.json({ seat_id: params.seatId, income: euros(amount.amount_cents), plan_version, proposal_id: null, auto_accepted: false })
    }),
    http.patch(`${API}/budget/plan`, async ({ request }) => {
      await note(request)
      if (request.headers.get('If-Match') !== `"v${api.draft.plan_version}"`) return stale()
      // Comme l'API : l'étape et le thème ne changent aucun virement, la version du brouillon reste la même.
      const { step, theme } = (await request.json()) as Pick<Setup, 'step' | 'theme'>
      api.draft = { ...api.draft, step, theme }
      return HttpResponse.json({ plan_version: api.draft.plan_version, step, theme })
    }),
    http.get(`${API}/budget/share-options`, ({ request }) => {
      const custom = new URL(request.url).searchParams.get('custom_bps')
      return HttpResponse.json(shareOptions(api.draft, custom === null ? null : Number(custom)))
    }),
    http.put(`${API}/budget/share`, async ({ request }) => {
      await note(request)
      if (request.headers.get('If-Match') !== `"v${api.draft.plan_version}"`) return stale()
      const { rule } = (await request.json()) as { rule: ShareRule; custom_bps?: number }
      if (rule === 'income' && api.draft.places.every((place) => !place.income?.amount_cents)) return problem(422, 'regle_indisponible')
      api.draft = { ...api.draft, share_rule: rule, plan_version: api.draft.plan_version + 1 }
      return HttpResponse.json({ share_rule: rule, plan_version: api.draft.plan_version, auto_accepted: false, proposal_id: null })
    }),
    // Comme l'API : la version validée est celle du récapitulatif affiché ; rejouée sur un budget posé à cette version, rien ne change ;
    // posé à une autre, c'est `budget_deja_pose`.
    http.post(`${API}/budget/plan-validations`, async ({ request }) => {
      await note(request)
      const { plan_version } = (await request.json()) as { plan_version: number }
      const posed = { plan_version, state: 'posed', tracking_from: '2026-11-01', transfers_from: '2026-12-01' }
      if (api.draft.state === 'posed') return plan_version === api.draft.plan_version ? HttpResponse.json(posed) : problem(409, 'budget_deja_pose')
      if (plan_version !== api.draft.plan_version) return stale()
      if (api.draft.share_rule === null) return problem(422, 'budget_incomplet', { reasons: ['regle_manquante'] })
      api.draft = { ...api.draft, state: 'posed', places: api.draft.places.map((place) => (place.is_me ? { ...place, income_confirmed: true, share_accepted: true } : place)) }
      return HttpResponse.json(posed, { status: 201 })
    }),
    http.post(`${API}/budget/seats`, async ({ request }) => {
      await note(request)
      const { id, display_name } = (await request.json()) as { id: string; display_name: string }
      api.draft = { ...api.draft, places: [...api.draft.places, { id, slot: 2, display_name, is_me: false, linked: false, color_slot: null, income: null, income_confirmed: false, income_editable: true, share_accepted: false }] }
      return HttpResponse.json({ id, slot: 2, display_name, linked: false }, { status: 201 })
    }),
    http.post(`${API}/budget/charges`, async ({ request }) => {
      await note(request)
      const posed = pose((await request.json()) as ChargeSaid)
      if (posed instanceof Response) return posed
      if (posed.charges !== api.draft.charges) setCharges(posed.charges)
      return answer(posed)
    }),
    // Comme l'API : la neuve posée et l'ancienne retirée d'un bloc ; un refus de l'une ou de l'autre ne change rien.
    http.post(`${API}/budget/charges/:id/moves`, async ({ request, params }) => {
      await note(request)
      const said = (await request.json()) as ChargeSaid
      const current = api.draft.charges.find((charge) => charge.id === params.id)
      const replayed = api.draft.charges.find((charge) => charge.id === said.id)
      if (!current && replayed) return answer({ charge: replayed, outcome: 'created', charges: api.draft.charges })
      const posed = pose(said)
      if (posed instanceof Response) return posed
      if (posed.charge.id === params.id) return problem(422, 'deplacement_sur_elle_meme')
      if (!current) return problem(404, 'charge_introuvable')
      if (request.headers.get('If-Match') !== `"v${current.version}"`) return problem(412, 'charge_perimee', { current })
      setCharges(posed.charges.filter((charge) => charge.id !== current.id))
      return answer(posed)
    }),
    http.patch(`${API}/budget/charges/:id`, async ({ request, params }) => {
      await note(request)
      const current = api.draft.charges.find((charge) => charge.id === params.id)
      if (!current) return problem(404, 'charge_introuvable')
      if (request.headers.get('If-Match') !== `"v${current.version}"`) return problem(412, 'charge_perimee', { current })
      const change = (await request.json()) as ChargeChange
      const changed = withMonthly({ ...current, ...Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined)), version: current.version + 1 })
      setCharges(api.draft.charges.map((charge) => (charge.id === changed.id ? changed : charge)))
      return HttpResponse.json({ ...changed, auto_accepted: false, proposal_id: null })
    }),
    http.delete(`${API}/budget/charges/:id`, async ({ request, params }) => {
      await note(request)
      const current = api.draft.charges.find((charge) => charge.id === params.id)
      if (!current) return problem(404, 'charge_introuvable')
      if (request.headers.get('If-Match') !== `"v${current.version}"`) return problem(412, 'charge_perimee', { current })
      setCharges(api.draft.charges.filter((charge) => charge.id !== params.id))
      return new HttpResponse(null, { status: 204 })
    }),
  )
  return {
    get draft() {
      return api.draft
    },
    set draft(draft: Setup) {
      api.draft = { ...draft, totals: totals(draft) }
    },
    sent: api.sent,
    // Les accès à la banque du foyer : `GET /budget/bank-connections` rend cette liste, qu'un test remplit.
    connections: api.connections,
  }
}

export function mount({ reduced = false, at = '/budget/poser' } = {}) {
  // Les réglages de l'appli, sans les attentes entre deux reprises : un test n'attend pas trois secondes.
  const queryClient = creeQueryClient()
  const defaults = queryClient.getDefaultOptions()
  queryClient.setDefaultOptions({ queries: { ...defaults.queries, retry: false }, mutations: { ...defaults.mutations, retryDelay: 0 } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [at] }) })
  return render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider reduit={reduced}>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
}

export const plain = (text: string | null) => (text ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()
export const bubbleText = () => plain(screen.getAllByRole('status').find((region) => region.classList.contains('bulle'))?.textContent ?? null)
