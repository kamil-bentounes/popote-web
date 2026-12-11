import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { creeRouteur } from '../router'
import { verifieAxe } from '../test/axe'
import { MotionProvider } from '../ui/MotionProvider'

// Les pages d'attente sur le vrai arbre de routes : seule `/me` répond, aucune autre lecture n'est attendue.
const API = 'http://localhost:3000/api/v1'
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function mount(path: string) {
  server.use(http.get(`${API}/me`, () => HttpResponse.json(SAM)))
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [path] }) })
  const rendu = render(
    <QueryClientProvider client={queryClient}>
      <MotionProvider reduit>
        <RouterProvider router={router} />
      </MotionProvider>
    </QueryClientProvider>,
  )
  return { router, ...rendu }
}

describe('les pages d’attente des mondes et des objectifs (plan, « Bientôt »)', () => {
  it.each([
    ['/semaine', 'Semaine · Popote'],
    ['/frigo', 'Frigo · Popote'],
    ['/cuisiner', 'Cuisiner · Popote'],
    ['/reglages/objectifs', 'Mes objectifs · Popote'],
  ])('« %s » est une page « Bientôt » à son titre, jamais une erreur, avec le retour à l’accueil', async (path, title) => {
    const { container, router } = mount(path)
    expect(await screen.findByRole('heading', { level: 1, name: 'Bientôt' })).toBeInTheDocument()
    await waitFor(() => expect(document.title).toBe(title))
    expect(router.state.location.pathname).toBe(path)
    expect(screen.getByRole('link', { name: 'Retour à l’accueil' }).getAttribute('href')).toBe('/')
    expect(await verifieAxe(container)).toEqual([])
  })
})
