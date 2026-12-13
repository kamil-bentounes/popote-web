import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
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

// La racine a ses propres régions `status` (réseau, annonces) : la bulle est celle qui est dans `.bulle`.
export const bubbleText = () => plain(screen.getAllByRole('status').find((region) => region.closest('.bulle') !== null)?.textContent ?? null)
