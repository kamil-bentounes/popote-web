import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { SetupServer } from 'msw/node'
import { StrictMode } from 'react'
import { creeRouteur } from '../router'
import { MotionProvider } from '../ui/MotionProvider'
import { SAM } from './week'

// L'écran Semaine (ou l'une de ses routes, `at`) sur le VRAI arbre de routes et le vrai client : seul le réseau est simulé, par le serveur de chaque fichier de tests.
// `router` dit où l'on est, et l'historique (revenir en arrière).

export const API = 'http://localhost:3000/api/v1'
export const ME = { id: SAM, email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }

// `staleTime` : celui de l'appli (30 s), pour vérifier qu'une écriture fait bien relire ce qu'elle touche.
export function mountWeek({ reducedMotion, at = '/semaine', staleTime = 0 }: { reducedMotion?: boolean; at?: string; staleTime?: number } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime } } })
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
  return { ...rendu, router: routeur }
}

export const plain = (text: string | null) => (text ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()

// La racine a ses propres régions `status` (réseau, annonces) : la bulle est celle qui est dans `.bulle`. Tant que la route n'est pas
// montée, il n'y a pas de bulle : la lecture échoue, et un `waitFor` qui l'attend réessaie au lieu de passer sur un texte vide.
export const bubbleText = () => {
  const bubble = screen.getAllByRole('status').find((region) => region.closest('.bulle') !== null)
  if (bubble === undefined) throw new Error('Aucune bulle à l’écran.')
  return plain(bubble.textContent)
}

type SentTurn = { text: string; target: unknown }

/** Popote, juste ce qu'il faut pour qu'un tour parte de la saisie d'un repas : un fil neuf, et les tours reçus, dans l'ordre. */
export function popoteApi(server: SetupServer) {
  const turns: SentTurn[] = []
  const THREAD_ID = '00000000-0000-4000-8000-0000000000f9'
  server.use(
    http.get(`${API}/assistant/limite`, () =>
      HttpResponse.json({ available: true, mode: 'normal', cause: null, back_at: null, remaining_day_pct: 80, remaining_month_pct: 90, day_back_at: null, month_back_at: null, warn_below_pct: 20 }),
    ),
    http.get(`${API}/threads`, () => HttpResponse.json({ items: [], next_cursor: null })),
    http.post(`${API}/threads`, () => HttpResponse.json({ id: THREAD_ID }, { status: 201 })),
    http.get(`${API}/threads/:id`, () => HttpResponse.json({ id: THREAD_ID, messages: [], pending_block: null, last_block: null, last_turn: null })),
    http.post(`${API}/threads/:id/messages`, async ({ request }) => {
      const body = (await request.json()) as SentTurn & { turn_id: string }
      turns.push({ text: body.text, target: body.target })
      return HttpResponse.json({ turn_id: body.turn_id, segments: [], action: null, mode: 'normal', back_at: null, reduced_reason: null, remaining_today: null, served_by: null })
    }),
  )
  return { turns }
}
