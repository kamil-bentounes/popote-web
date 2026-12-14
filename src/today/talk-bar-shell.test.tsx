import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { creeRouteur } from '../router'
import { budgetState } from '../test/budget'
import { shoppingList } from '../test/shopping'
import { todayState } from '../test/today'
import { stubWidth } from '../test/viewport'
import { etats } from '../textes/etats'
import { today as texts } from '../textes/today'
import { MotionProvider } from '../ui/MotionProvider'

// La barre dans la vraie coque connectée et le vrai arbre de routes : seul le réseau est simulé.
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  vi.unstubAllGlobals()
})
afterAll(() => server.close())

const API = 'http://localhost:3000/api/v1'
const ME = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const PROBLEM = { 'Content-Type': 'application/problem+json' }

const budgetDown = () => HttpResponse.json({ title: 'x' }, { status: 503, headers: PROBLEM })

function mount(path: string, { me = ME as object, budget = () => HttpResponse.json(budgetState()) } = {}) {
  server.use(
    http.get(`${API}/me`, () => HttpResponse.json(me)),
    http.get(`${API}/me/budget`, () => budget()),
    http.get(`${API}/me/today`, () => HttpResponse.json(todayState())),
    http.get(`${API}/shopping-list`, () => HttpResponse.json(shoppingList({}), { headers: { 'Cache-Control': 'no-store' } })),
  )
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [path] }) })
  render(
    <QueryClientProvider client={queryClient}>
      <MotionProvider reduit>
        <RouterProvider router={router} />
      </MotionProvider>
    </QueryClientProvider>,
  )
}

const talkBar = () => screen.queryByRole('button', { name: texts.talkBar.prompt })

describe('la barre « Parle-moi » dans la coque connectée (plan, H1)', () => {
  it.each([
    ['/', texts.heading],
    ['/budget', 'Budget'],
    ['/courses', 'Les courses'],
  ])('est sur « %s », après le contenu dans l’ordre du clavier', async (path, heading) => {
    mount(path)
    await screen.findByRole('heading', { level: 1, name: heading })
    const bar = talkBar()
    expect(bar).toBeInTheDocument()
    expect(screen.getByRole('main')).toContainElement(bar)
    const focusables = [...screen.getByRole('main').querySelectorAll('a[href], button')]
    expect(focusables.slice(-2)).toEqual([bar, screen.getByRole('button', { name: texts.talkBar.microphone })])
  })

  it('n’est pas sur « /bienvenue »', async () => {
    mount('/bienvenue')
    await screen.findByRole('heading', { level: 1 })
    expect(talkBar()).toBeNull()
  })

  it('n’est pas là sans foyer (« /sans-foyer »)', async () => {
    mount('/sans-foyer', { me: { ...ME, household: null } })
    await screen.findByRole('heading', { level: 1 })
    expect(talkBar()).toBeNull()
  })

  it('n’est pas sur un écran d’erreur', async () => {
    mount('/budget', { budget: budgetDown })
    await screen.findByRole('button', { name: etats.reessayer })
    expect(talkBar()).toBeNull()
  })

  it('revient quand « Réessayer » rend l’écran', async () => {
    const user = userEvent.setup()
    let budget = budgetDown
    mount('/budget', { budget: () => budget() })
    await screen.findByRole('button', { name: etats.reessayer })
    expect(talkBar()).toBeNull()
    budget = () => HttpResponse.json(budgetState())
    await user.click(screen.getByRole('button', { name: etats.reessayer }))
    await screen.findByRole('button', { name: texts.talkBar.prompt })
  })
})

describe('la colonne de Popote dans la coque connectée, sur PC (plan, H8)', () => {
  const column = () => screen.queryByRole('region', { name: texts.popote.column.name })

  it.each([
    ['/', texts.heading],
    ['/budget', 'Budget'],
  ])('est sur « %s » à la place de la barre, après le contenu dans l’ordre du clavier', async (path, heading) => {
    server.use(
      http.get(`${API}/threads`, () => HttpResponse.json({ items: [], next_cursor: null })),
      http.get(`${API}/assistant/limite`, () => HttpResponse.json({ available: true, mode: 'normal', cause: null, back_at: null, remaining_day_pct: null, remaining_month_pct: null, day_back_at: null, month_back_at: null, warn_below_pct: null })),
    )
    stubWidth(1440)
    mount(path)
    await screen.findByRole('heading', { level: 1, name: heading })
    expect(talkBar()).toBeNull()
    const popote = column()!
    expect(screen.getByRole('main')).toContainElement(popote)
    const focusables = [...screen.getByRole('main').querySelectorAll('a[href], button, input')]
    expect(focusables.findIndex((element) => popote.contains(element))).toBe(focusables.length - [...popote.querySelectorAll('a[href], button, input')].length)
  })

  it('n’est pas sur « /bienvenue »', async () => {
    stubWidth(1440)
    mount('/bienvenue')
    await screen.findByRole('heading', { level: 1 })
    expect(column()).toBeNull()
  })
})

