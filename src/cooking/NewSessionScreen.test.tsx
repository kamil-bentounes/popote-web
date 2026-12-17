import { onlineManager } from '@tanstack/react-query'
import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { verifieAxe } from '../test/axe'
import { API, fakeCooking, mount, problem, SAM, session, sessionId } from '../test/cooking'
import { fakeMenuProposals, menuItem, proposal } from '../test/menu-proposal'

// « Combien de parts ? » (§ 6.1) sur le VRAI arbre de routes : seule l'API est simulée.
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  onlineManager.setOnline(true)
  server.use(http.get(`${API}/me`, () => HttpResponse.json(SAM)))
})
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const openedId = (write?: { body?: unknown }) => (write?.body as { id?: string } | undefined)?.id
const pill = (name: string) => screen.getByRole('button', { name })
const choose = () => screen.getByRole('button', { name: 'Je choisis' })
const other = () => screen.getByRole('textbox', { name: 'Combien de parts, de 1 à 40\u202f?' })

describe('combien de parts (/cuisiner/nouvelle)', () => {
  it('demande les parts, 10 d’avance, et dit ce que Popote propose', async () => {
    fakeCooking(server, [])
    const { container } = mount('/cuisiner/nouvelle')

    expect(await screen.findByText('On cuisine quoi ?')).toBeVisible()
    await waitFor(() => expect(document.title).toBe('Nouvelle session · Popote'))
    expect(screen.getByRole('group', { name: 'Combien de parts\u202f?' })).toBeVisible()
    for (const count of ['6', '8', '12', '14', 'Autre']) expect(pill(count)).toHaveAttribute('aria-pressed', 'false')
    expect(pill('10')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('10 parts.').parentElement).toHaveTextContent('10 parts. Je te propose un menu, ou tu choisis ?')
    expect(screen.getByRole('button', { name: 'Propose-moi' })).toBeEnabled()
    await verifieAxe(container)
  })

  it('venue de « C’est parti » chez Popote, 16 parts dans « Autre » d’avance ; la session s’ouvre pour le jour dit', async () => {
    const api = fakeCooking(server, [])
    const { user } = mount('/cuisiner/nouvelle?jour=2026-11-15&parts=16')

    expect(await screen.findByText('16 parts.')).toBeVisible()
    expect(pill('Autre')).toHaveAttribute('aria-pressed', 'true')
    expect(other()).toHaveValue('16')
    await user.click(choose())

    await screen.findByText('0 / 16 parts')
    expect(api.writes[0]?.body).toMatchObject({ target_servings: 16, day: '2026-11-15' })
  })

  it('des parts que les pastilles ont : la pastille d’avance ; sans jour, la session n’en porte pas', async () => {
    const api = fakeCooking(server, [])
    const { user } = mount('/cuisiner/nouvelle?parts=8')

    expect(await screen.findByText('8 parts.')).toBeVisible()
    expect(pill('8')).toHaveAttribute('aria-pressed', 'true')
    await user.click(choose())

    await screen.findByText('0 / 8 parts')
    expect(api.writes[0]?.body).toMatchObject({ target_servings: 8, day: null })
  })

  it('un jour ou des parts que l’adresse porte mal sont ignorés', async () => {
    const api = fakeCooking(server, [])
    const { user } = mount('/cuisiner/nouvelle?jour=dimanche&parts=41')

    expect(await screen.findByText('10 parts.')).toBeVisible()
    await user.click(choose())

    await screen.findByText('0 / 10 parts')
    expect(api.writes[0]?.body).toMatchObject({ target_servings: 10, day: null })
  })

  it('un jour passé entre-temps se dit ; l’appui suivant ouvre la session sans jour', async () => {
    const api = fakeCooking(server, [])
    server.use(http.post(`${API}/cooking-sessions`, () => problem(422, 'jour_passe'), { once: true }))
    const { user } = mount('/cuisiner/nouvelle?jour=2026-11-15&parts=8')

    await user.click(await screen.findByRole('button', { name: 'Je choisis' }))
    expect(await screen.findByText('Ce jour est déjà passé : touche encore, je l’ouvre sans jour.')).toBeVisible()

    await user.click(choose())
    await screen.findByText('0 / 8 parts')
    expect(api.writes).toHaveLength(1)
    expect(api.writes[0]?.body).toMatchObject({ target_servings: 8, day: null })
  })

  it('« Je choisis » ouvre la session aux parts choisies et mène à son menu, sans garder l’écran des parts', async () => {
    const api = fakeCooking(server, [])
    const { user, routeur } = mount('/cuisiner/nouvelle')

    await user.click(await screen.findByRole('button', { name: '12' }))
    expect(screen.getByText('12 parts.')).toBeVisible()
    await user.click(choose())

    expect(await screen.findByText('0 / 12 parts')).toBeVisible()
    const [write] = api.writes
    expect(write).toMatchObject({ method: 'POST', path: 'cooking-sessions', body: { target_servings: 12, reuse: true } })
    expect(write?.key).toMatch(/^"[0-9a-f-]{36}"$/)
    const id = openedId(write)
    expect(id).toMatch(UUID)
    expect(routeur.state.location.pathname).toBe(`/cuisiner/session/${id}/menu`)
    expect(routeur.history.length).toBe(1)
  })

  it('« Propose-moi » ouvre la session aux parts choisies et mène au menu que Popote propose', async () => {
    const api = fakeCooking(server, [])
    fakeMenuProposals(server, api, { ranking: [proposal(0, [menuItem(1, 4)])] })
    const { user, routeur } = mount('/cuisiner/nouvelle')

    await user.click(await screen.findByRole('button', { name: '8' }))
    await user.click(screen.getByRole('button', { name: 'Propose-moi' }))

    expect(await screen.findByRole('list', { name: 'Le menu proposé' })).toBeVisible()
    const [opened, proposed] = api.writes
    expect(opened).toMatchObject({ path: 'cooking-sessions', body: { target_servings: 8, reuse: true } })
    expect(proposed).toMatchObject({ path: `menu-proposals/${openedId(opened)}`, body: { mode: 'propose' } })
    expect(routeur.state.location.pathname).toBe(`/cuisiner/session/${openedId(opened)}/menu`)
    expect(routeur.state.location.search).toEqual({ propose: true })
    expect(routeur.history.length).toBe(1)
  })

  it('un menu ouvert entre-temps, après « Propose-moi » : « Je le reprends » mène à sa proposition', async () => {
    fakeCooking(server, [session(1)])
    const { user } = mount('/cuisiner/nouvelle')

    await user.click(await screen.findByRole('button', { name: 'Propose-moi' }))

    expect(await screen.findByRole('link', { name: 'Je le reprends' })).toHaveAttribute(
      'href',
      `/cuisiner/session/${sessionId(1)}/menu?propose=true`,
    )
  })

  it.each([
    ['1', 1],
    ['40', 40],
  ])('« Autre » accepte %s parts', async (typed, target) => {
    const api = fakeCooking(server, [])
    const { user } = mount('/cuisiner/nouvelle')

    await user.click(await screen.findByRole('button', { name: 'Autre' }))
    await user.type(other(), typed)
    await user.click(choose())

    await screen.findByText(`0 / ${typed} ${target === 1 ? 'part' : 'parts'}`)
    expect(api.writes[0]?.body).toMatchObject({ target_servings: target })
  })

  it.each(['0', '41', '2,5', ''])('« Autre » refuse « %s » sans rien envoyer', async (typed) => {
    const api = fakeCooking(server, [])
    const { user } = mount('/cuisiner/nouvelle')

    await user.click(await screen.findByRole('button', { name: 'Autre' }))
    if (typed !== '') await user.type(other(), typed)
    await user.click(choose())

    expect(await screen.findByRole('alert')).toHaveTextContent('Un nombre entier de parts, de 1 à 40.')
    expect(other()).toHaveAttribute('aria-invalid', 'true')
    expect(api.writes).toEqual([])
  })

  it('au clavier, Entrée sur « Autre » ouvre le champ et y met le focus ; Entrée dans le champ dit les parts', async () => {
    const api = fakeCooking(server, [])
    const { user } = mount('/cuisiner/nouvelle')
    ;(await screen.findByRole('button', { name: 'Autre' })).focus()

    await user.keyboard('{Enter}')
    expect(other()).toHaveFocus()
    await user.keyboard('12{Enter}')

    expect(await screen.findByText('12 parts.')).toBeInTheDocument()
    expect(other()).toHaveFocus()
    expect(api.writes).toEqual([])
  })

  it.each(['0', '61', '3,5'])('au clavier, Entrée dans « Autre » sur « %s » dit l’erreur sans rien envoyer', async (typed) => {
    const api = fakeCooking(server, [])
    const { user } = mount('/cuisiner/nouvelle')
    await user.click(await screen.findByRole('button', { name: 'Autre' }))

    await user.keyboard(`${typed}{Enter}`)

    expect(await screen.findByRole('alert')).toHaveTextContent('Un nombre entier de parts, de 1 à 40.')
    expect(other()).toHaveAttribute('aria-invalid', 'true')
    expect(api.writes).toEqual([])
  })

  it('un double appui sur « Je choisis » n’ouvre qu’une session', async () => {
    const api = fakeCooking(server, [])
    const { user } = mount('/cuisiner/nouvelle')

    await user.dblClick(await screen.findByRole('button', { name: 'Je choisis' }))

    await screen.findByText('0 / 10 parts')
    expect(api.writes).toHaveLength(1)
  })

  it('un menu ouvert entre-temps est proposé : « Je le reprends » y mène, « J’en ouvre un autre » ouvre la session quand même', async () => {
    const api = fakeCooking(server, [session(1)])
    const { user, routeur } = mount('/cuisiner/nouvelle')

    await user.click(await screen.findByRole('button', { name: 'Je choisis' }))
    expect(await screen.findByText('Un menu est déjà en cours.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Je le reprends' })).toHaveAttribute('href', `/cuisiner/session/${sessionId(1)}/menu`)

    await user.click(screen.getByRole('button', { name: 'J’en ouvre un autre' }))
    await screen.findByText('0 / 10 parts')
    const [first, second] = api.writes
    expect(second?.body).toEqual({ ...(first?.body as object), reuse: false })
    expect(second?.key).not.toBe(first?.key)
    expect(routeur.state.location.pathname).toBe(`/cuisiner/session/${openedId(first)}/menu`)
  })

  it.each(['Propose-moi', 'Je choisis'])('un menu ouvert entre-temps, au clavier : « %s » remplacé, le focus va à « Je le reprends »', async (name) => {
    fakeCooking(server, [session(1)])
    const { user } = mount('/cuisiner/nouvelle')

    ;(await screen.findByRole('button', { name })).focus()
    await user.keyboard('{Enter}')

    expect(await screen.findByRole('link', { name: 'Je le reprends' })).toHaveFocus()
  })

  it('venue de « J’en ouvre un autre » à l’entrée du monde, elle ouvre la session sans reposer la question', async () => {
    const api = fakeCooking(server, [session(1)])
    const { user } = mount('/cuisiner/nouvelle?another=true')

    await user.click(await screen.findByRole('button', { name: 'Je choisis' }))

    await screen.findByText('0 / 10 parts')
    expect(api.writes[0]?.body).toMatchObject({ reuse: false })
  })

  it('une panne se dit, et « Je choisis » renvoie la même session avec une autre clé', async () => {
    const api = fakeCooking(server, [])
    const failed: { key: string | null; id: string }[] = []
    server.use(
      http.post(
        `${API}/cooking-sessions`,
        async ({ request }) => {
          failed.push({ key: request.headers.get('Idempotency-Key'), id: ((await request.json()) as { id: string }).id })
          return problem(500, 'erreur_interne')
        },
        { once: true },
      ),
    )
    const { user } = mount('/cuisiner/nouvelle')

    await user.click(await screen.findByRole('button', { name: 'Je choisis' }))
    expect(await screen.findByText('Popote a un souci de son côté.')).toBeVisible()

    await user.click(choose())
    await screen.findByText('0 / 10 parts')
    expect(api.writes).toHaveLength(1)
    expect(api.writes[0]?.key).not.toBe(failed[0]?.key)
    expect(api.writes[0]?.body).toMatchObject({ id: failed[0]?.id })
  })
})
