import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { creeRouteur } from '../router'
import { MotionProvider } from '../ui/MotionProvider'

// L'accueil sur le VRAI arbre de routes et le vrai client : seul le réseau est simulé, par le serveur msw du fichier de test.

export const API = 'http://localhost:3000/api/v1'

export function mountHome({ address = '/', reduced }: { address?: string; reduced?: boolean } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [address] }) })
  const rendu = render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider reduit={reduced}>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  return { routeur, queryClient, ...rendu }
}

export const plain = (text: string | null) => (text ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()

// La racine a ses propres régions `status` (réseau, annonces) : la bulle est celle qui est dans `.bulle`.
export const bubble = () => {
  const region = screen.queryAllByRole('status').find((candidate) => candidate.closest('.bulle') !== null)
  if (region === undefined) throw new Error('la bulle n’est pas encore là')
  return region
}
export const bubbleText = () => plain(bubble().textContent)

export const row = () => {
  const element = document.querySelector<HTMLElement>('[data-meal-row]')
  if (element === null) throw new Error('la ligne du repas n’est pas encore là')
  return element
}
export const rowText = () => plain(row().textContent)

/** La marmite de Popote, à côté de sa bulle (celle de la barre est plus bas). */
export const potState = () => document.querySelector('[data-home-pot]')?.getAttribute('data-etat')
