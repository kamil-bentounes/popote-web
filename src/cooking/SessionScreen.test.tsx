import { onlineManager } from '@tanstack/react-query'
import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionState } from '../api/ressources/cooking'
import { verifieAxe } from '../test/axe'
import { API, fakeCooking, mount, problem, SAM, session, sessionId } from '../test/cooking'
import { fakePlan } from '../test/plan'

// Une session et ses étapes (§ 3) sur le VRAI arbre de routes : seule l'API est simulée.
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  // Le vendredi 13 novembre 2026 : le nom d'une session dépend du jour où on la lit.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-13T09:00:00Z') })
  onlineManager.setOnline(true)
  server.use(http.get(`${API}/me`, () => HttpResponse.json(SAM)))
})
afterEach(() => {
  server.resetHandlers()
  vi.useRealTimers()
})
afterAll(() => server.close())

const ID = sessionId(1)
const at = (page: string) => `/cuisiner/session/${ID}${page}`
const stages = () => within(screen.getByRole('navigation', { name: 'Les étapes de la session' })).getAllByRole('listitem')
const planStep = () => screen.findByRole('button', { name: 'Préparer le plan' })

describe('une session (/cuisiner/session/:id)', () => {
  // Une adresse à une étape qui n'est pas la sienne mène à l'étape en cours ; le menu se reprend jusqu'à « C'est parti ! ».
  it.each<[SessionState, string, string]>([
    ['menu', '', at('/menu')],
    ['menu', '/plan', at('/menu')],
    ['shopping', '/plan', '/courses'],
    ['shopping', '/menu', at('/menu')],
    ['ready', '/cuisine', at('/plan')],
    ['ready', '/menu', at('/menu')],
    ['cooking', '/menu', at('/cuisine')],
    ['paused', '/plan', at('/cuisine')],
    ['to_store', '/cuisine', at('/ranger')],
    ['stored', '/ranger', '/cuisiner'],
    ['stopped', '/cuisine', '/cuisiner'],
    ['cancelled', '/menu', '/cuisiner'],
  ])('une session « %s » demandée à « %s » mène à %s, sans garder l’adresse quittée', async (state, page, expected) => {
    fakeCooking(server, [session(1, { state })])
    fakePlan(server)
    const { routeur } = mount(at(page))
    await waitFor(() => expect(routeur.state.location.pathname).toBe(expected))
    expect(routeur.history.length).toBe(1)
  })

  it('montre son nom, le retour à Cuisiner et l’étape en cours ; une étape faite se touche avant la cuisine', async () => {
    fakeCooking(server, [session(1, { state: 'shopping', day: '2026-11-15' })])
    mount(at('/menu'))
    await screen.findByText('4 / 10 parts')
    expect(screen.getByRole('heading', { level: 1, name: 'Session de dimanche' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Retour à Cuisiner' }).getAttribute('href')).toBe('/cuisiner')
    const [menu, shopping, cooking, storing] = stages()
    expect(within(menu!).getByRole('link', { name: 'Menu (faite)' }).getAttribute('href')).toBe(at('/menu'))
    expect(within(shopping!).getByText('Courses')).toHaveAttribute('aria-current', 'step')
    expect(cooking).toHaveTextContent('Cuisine (à venir)')
    expect(storing).toHaveTextContent('Rangement (à venir)')
    expect(within(cooking!).queryByRole('link')).not.toBeInTheDocument()
  })

  it('prête, les courses faites se touchent encore ; en cuisine, les étapes faites ne se touchent plus', async () => {
    const api = fakeCooking(server, [session(1, { state: 'ready' })])
    fakePlan(server)
    const { routeur, queryClient } = mount(at('/plan'))
    await planStep()
    expect(within(stages()[1]!).getByRole('link', { name: 'Courses (faite)' }).getAttribute('href')).toBe('/courses')
    expect(within(stages()[2]!).getByText('Cuisine')).toHaveAttribute('aria-current', 'step')

    api.change(ID, { state: 'cooking' })
    await queryClient.invalidateQueries()
    await waitFor(() => expect(routeur.state.location.pathname).toBe(at('/cuisine')))
    const [menu, shopping] = stages()
    expect(menu).toHaveTextContent('Menu (faite)')
    expect(shopping).toHaveTextContent('Courses (faite)')
    expect(within(screen.getByRole('navigation', { name: 'Les étapes de la session' })).queryByRole('link')).not.toBeInTheDocument()
  })

  it('annulée sur l’autre téléphone, elle ramène à l’entrée du monde', async () => {
    const api = fakeCooking(server, [session(1, { state: 'menu' })])
    const { routeur, queryClient } = mount(at('/menu'))
    await screen.findByText('4 / 10 parts')
    api.change(ID, { state: 'cancelled' })
    await queryClient.invalidateQueries()
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/cuisiner'))
  })

  it('rouverte après que l’autre téléphone l’a lancée, elle se relit et mène à la cuisine, pas à une étape gardée', async () => {
    const api = fakeCooking(server, [session(1, { state: 'shopping' })])
    const { routeur } = mount(at('/menu'))
    await screen.findByText('4 / 10 parts')
    await routeur.navigate({ to: '/cuisiner' })
    api.change(ID, { state: 'cooking' })

    await routeur.navigate({ to: '/cuisiner/session/$id', params: { id: ID } })

    await waitFor(() => expect(routeur.state.location.pathname).toBe(at('/cuisine')))
  })

  it('rouverte sans réseau, elle s’ouvre à l’étape de la session gardée', async () => {
    fakeCooking(server, [session(1, { state: 'shopping' })])
    const { routeur } = mount(at('/menu'))
    await screen.findByText('4 / 10 parts')
    await routeur.navigate({ to: '/cuisiner' })
    onlineManager.setOnline(false)

    await routeur.navigate({ to: '/cuisiner/session/$id/menu', params: { id: ID } })

    expect(await screen.findByText('4 / 10 parts')).toBeInTheDocument()
    expect(routeur.state.location.pathname).toBe(at('/menu'))
  })

  // Un lien gardé, un second onglet, une session d'un autre foyer : pas une panne, une page simple et le retour à Cuisiner.
  it.each(['', '/menu', '/plan', '/cuisine', '/ranger'])('une session inconnue demandée à « %s » n’existe plus, sans écran d’erreur', async (page) => {
    fakeCooking(server, [session(1)], { stranger: ID })
    fakePlan(server)
    mount(at(page))
    expect(await screen.findByRole('heading', { level: 1, name: 'Session introuvable' })).toBeInTheDocument()
    expect(screen.getByText('Cette session n’existe plus.')).toBeInTheDocument()
    await waitFor(() => expect(document.title).toBe('Session introuvable · Popote'))
    expect(screen.getByRole('link', { name: 'Retour à Cuisiner' }).getAttribute('href')).toBe('/cuisiner')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Signaler' })).not.toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Les étapes de la session' })).not.toBeInTheDocument()
  })

  it('une autre panne de la session garde l’écran d’erreur', async () => {
    fakeCooking(server, [session(1)])
    server.use(http.get(`${API}/cooking-sessions/:id`, () => problem(500, 'erreur_interne')))
    mount(at('/menu'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Quelque chose s’est mal passé')
    expect(screen.queryByText('Cette session n’existe plus.')).not.toBeInTheDocument()
  })

  it('une adresse qui ne nomme pas une session est introuvable, sans rien demander à l’API', async () => {
    const api = fakeCooking(server, [])
    mount('/cuisiner/session/pas-une-session/menu')
    expect(await screen.findByText('Page introuvable')).toBeInTheDocument()
    expect(api.reads).toEqual([])
  })

  it('passe axe', async () => {
    fakeCooking(server, [session(1, { state: 'ready' })])
    fakePlan(server)
    const { container } = mount(at('/plan'))
    await planStep()
    expect(await verifieAxe(container)).toEqual([])
  })
})
