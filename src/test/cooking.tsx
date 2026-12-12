import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import type { SetupServer } from 'msw/node'
import { StrictMode } from 'react'
import type { CookingBubble, CookingSession, CookingState, OpenSession } from '../api/ressources/cooking'
import { creeRouteur } from '../router'
import { MotionProvider } from '../ui/MotionProvider'

// Le monde Cuisiner simulé comme l'API le tient : des sessions du foyer, leur version, et chaque écriture notée telle qu'elle part.

export const API = 'http://localhost:3000/api/v1'
export const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }

export const sessionId = (rank: number) => `00000000-0000-4000-8000-${String(rank).padStart(12, '0')}`

export const problem = (status: number, code: string, extra: object = {}) =>
  HttpResponse.json({ code, title: 'Refus', status, detail: '', ...extra }, { status, headers: { 'Content-Type': 'application/problem+json' } })

export function session(rank: number, overrides: Partial<CookingSession> = {}): CookingSession {
  return {
    id: sessionId(rank),
    state: 'menu',
    recipes: [],
    target_servings: 10,
    retained_servings: 4,
    day: null,
    created_on: '2026-11-13',
    version: 3,
    ...overrides,
  }
}

const isOpen = (candidate: CookingSession) => !['stored', 'stopped', 'cancelled'].includes(candidate.state)

const openOf = (full: CookingSession): OpenSession => ({
  id: full.id,
  state: full.state as OpenSession['state'],
  recipes: full.recipes.map(({ recipe_id, image_id }) => ({ recipe_id, image_id })),
  target_servings: full.target_servings,
  retained_servings: full.retained_servings,
  day: full.day,
  created_on: full.created_on,
  current_step: null,
  ask_still_current: false,
})

export interface Write {
  method: 'POST' | 'PATCH' | 'PUT'
  path: string
  key: string | null
  ifMatch?: string | null
  body?: unknown
}

/**
 * Les sessions du foyer ; une autre (`stranger`) est d'un autre foyer : `404`, comme l'API. Annuler une session avant la cuisine la
 * passe à « annulée » ; changer son jour avance sa version, et une version périmée rend `412`. Une session se lit avec son `ETag` et
 * `Cache-Control: no-store`, comme l'API la rend : sans lui, happy-dom servirait de son cache la réponse d'un test précédent.
 */
export function fakeCooking(
  server: SetupServer,
  start: CookingSession[],
  { bubble = { situation: 'nothing' }, stranger }: { bubble?: CookingBubble; stranger?: string } = {},
) {
  const sessions = new Map(start.map((each) => [each.id, each]))
  const writes: Write[] = []
  const reads: string[] = []
  const stateOf = (): CookingState => ({ bubble, ringing: [], sessions: [...sessions.values()].filter(isOpen).map(openOf) })
  const known = (id: string) => (id === stranger ? undefined : sessions.get(id))

  server.use(
    http.get(`${API}/cooking/state`, () => {
      reads.push('state')
      return HttpResponse.json(stateOf())
    }),
    http.get(`${API}/cooking-sessions/:id`, ({ params }) => {
      reads.push(String(params.id))
      const found = known(String(params.id))
      return found === undefined ? problem(404, 'introuvable') : HttpResponse.json(found, { headers: { ETag: `"v${found.version}"`, 'Cache-Control': 'no-store' } })
    }),
    http.post(`${API}/cooking-sessions/:id/cancellations`, ({ request, params }) => {
      const found = known(String(params.id))
      writes.push({ method: 'POST', path: `cancellations/${String(params.id)}`, key: request.headers.get('Idempotency-Key') })
      if (found === undefined) return problem(404, 'introuvable')
      if (!['menu', 'shopping', 'ready', 'cancelled'].includes(found.state)) return problem(409, 'session_etat_incompatible')
      const cancelled = { ...found, state: 'cancelled' as const, version: found.version + 1 }
      sessions.set(found.id, cancelled)
      return HttpResponse.json(cancelled)
    }),
    http.patch(`${API}/cooking-sessions/:id`, async ({ request, params }) => {
      const found = known(String(params.id))
      const body = (await request.json()) as { day: string | null }
      const ifMatch = request.headers.get('If-Match')
      writes.push({ method: 'PATCH', path: String(params.id), key: request.headers.get('Idempotency-Key'), ifMatch, body })
      if (found === undefined) return problem(404, 'introuvable')
      if (ifMatch !== `"v${found.version}"`) return problem(412, 'precondition_echouee')
      const changed = { ...found, day: body.day, version: found.version + 1 }
      sessions.set(found.id, changed)
      return HttpResponse.json(changed)
    }),
  )

  return {
    writes,
    reads,
    /** Ce que l'autre téléphone a fait entre-temps. */
    change: (id: string, overrides: Partial<CookingSession>) => {
      const found = sessions.get(id)
      if (found === undefined) throw new Error(`session inconnue : ${id}`)
      sessions.set(id, { ...found, ...overrides, version: found.version + 1 })
    },
  }
}

/** Le VRAI arbre de routes et le vrai client, à cette adresse : seule l'API est simulée. Le mouvement est réduit, sauf demande. */
export function mount(at = '/cuisiner', { reducedMotion = true }: { reducedMotion?: boolean } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [at] }) })
  const rendu = render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider reduit={reducedMotion}>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  return { routeur, queryClient, user: userEvent.setup(), ...rendu }
}
