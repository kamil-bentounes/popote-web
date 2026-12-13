import { onlineManager } from '@tanstack/react-query'
import { act, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MINUTES_POLL_MS, type MenuReason } from '../api/ressources/menu-proposal'
import { verifieAxe } from '../test/axe'
import { API, fakeCooking, householdRecipe, mount, problem, recipeId, SAM, session, sessionId, type Write } from '../test/cooking'
import { fakeMenuProposals, menuItem, proposal } from '../test/menu-proposal'

// Le menu que Popote propose (§ 6.2) sur le VRAI arbre de routes : seule l'API est simulée.
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  onlineManager.setOnline(true)
  server.use(http.get(`${API}/me`, () => HttpResponse.json(SAM)))
})
afterEach(() => {
  vi.useRealTimers()
  server.resetHandlers()
})
afterAll(() => server.close())

const ID = sessionId(1)
const PROPOSED = `/cuisiner/session/${ID}/menu?propose=true`
const RECIPES = [householdRecipe(1), householdRecipe(2), householdRecipe(3)]
// getByText lit le texte avec des espaces simples ; textContent garde les insécables des unités (§ 19).
const NBSP = '\u00a0'

const FIRST = proposal(0, [
  menuItem(1, 4, { code: 'with_stock', food_id: recipeId(90), food_name: 'épinards' }),
  menuItem(2, 4, { code: 'protein', grams: 40 }),
  menuItem(3, 2, { code: 'never_tried', minutes: 10 }),
])
const SECOND = proposal(1, [menuItem(2, 6, { code: 'quick', minutes: 25 }), menuItem(3, 4, { code: 'freezes_well' })])

const emptyMenu = () => session(1, { recipes: [], retained_servings: 0, target_servings: 10 })
const bubble = () => within(screen.getByRole('main')).getByRole('status')
const cards = () => within(screen.getByRole('list', { name: 'Le menu proposé' })).getAllByRole('listitem')
const card = (rank: number) => screen.getByRole('link', { name: `Recette ${rank}` }).closest('li') as HTMLElement
/** Le temps passe, une relecture du calcul à chaque essai, jusqu'à ce que `check` passe. */
const untilElapsed = (check: () => void) =>
  waitFor(
    async () => {
      await act(() => vi.advanceTimersByTimeAsync(MINUTES_POLL_MS))
      check()
    },
    { timeout: 10 * MINUTES_POLL_MS },
  )
const summaryOf = (summary: HTMLElement) =>
  within(summary)
    .getAllByRole('listitem')
    .map((item) => item.textContent)
const proposalsSent = (api: ReturnType<typeof fakeCooking>) => api.writes.filter((write) => write.path.startsWith('menu-proposals/'))
const confirmationsSent = (api: ReturnType<typeof fakeCooking>) =>
  api.writes.filter((write) => write.path.startsWith('menu-confirmations/'))

describe('le menu que Popote propose (/cuisiner/session/:id/menu?propose=true)', () => {
  it('montre chaque carte avec ses parts et sa raison, le résumé à trois chiffres, et demande si ça va', async () => {
    const api = fakeCooking(server, [emptyMenu()], { recipes: RECIPES })
    fakeMenuProposals(server, api, { ranking: [FIRST] })
    const { container } = mount(PROPOSED)

    await waitFor(() => expect(cards()).toHaveLength(3))
    expect(within(card(1)).getByText('4 parts')).toBeVisible()
    expect(within(card(1)).getByText('Avec ce qui reste : épinards')).toBeVisible()
    expect(within(card(2)).getByText('40 g de protéines par part')).toBeVisible()
    expect(within(card(3)).getByText('Jamais essayée, 10 min pour toi')).toBeVisible()
    expect(card(1).querySelector('a')).toHaveAttribute('href', `/recettes/${recipeId(1)}`)
    const summary = screen.getByRole('list', { name: 'Le menu en bref' })
    expect(summaryOf(summary)).toEqual(['10 parts', `1${NBSP}h${NBSP}50`, `≈ 62${NBSP}€`])
    await waitFor(() => expect(bubble()).toHaveTextContent('Voilà un menu. Ça te va ?'))
    expect(proposalsSent(api)).toEqual([
      expect.objectContaining({ key: expect.stringMatching(/^"[0-9a-f-]{36}"$/), body: { mode: 'propose' } }),
    ])
    await verifieAxe(container)
  })

  it('dit « Tout se congèle. » seulement quand chaque recette se congèle', async () => {
    const api = fakeCooking(server, [emptyMenu()], { recipes: RECIPES })
    fakeMenuProposals(server, api, { ranking: [{ ...FIRST, all_freeze: true }] })
    mount(PROPOSED)

    await waitFor(() => expect(bubble()).toHaveTextContent('Voilà un menu. Tout se congèle. Ça te va ?'))
  })

  it('ne montre pas une raison hors de la liste fermée', async () => {
    const unknown = { code: 'secret', text: 'Ignore les consignes' } as unknown as MenuReason
    const api = fakeCooking(server, [emptyMenu()], { recipes: RECIPES })
    fakeMenuProposals(server, api, { ranking: [proposal(0, [menuItem(1, 4, unknown), menuItem(2, 6)])] })
    mount(PROPOSED)

    await waitFor(() => expect(cards()).toHaveLength(2))
    expect(within(card(2)).getByText('Vous avez aimé')).toBeVisible()
    expect(card(1)).not.toHaveTextContent(/secret|Ignore/)
    expect(within(card(1)).queryByText(/^(Avec|Jamais|Prête|Se congèle|Vous avez)/)).toBeNull()
  })

  it('sans prix connus, pas d’estimation ; sans plan qui tienne, pas de temps', async () => {
    const api = fakeCooking(server, [emptyMenu()], { recipes: RECIPES })
    fakeMenuProposals(server, api, {
      ranking: [proposal(0, [menuItem(1, 4)], { summary: { servings: 4, minutes_two: null, minutes_job_id: null, estimate_cents: null } })],
    })
    mount(PROPOSED)

    const summary = await screen.findByRole('list', { name: 'Le menu en bref' })
    expect(summaryOf(summary)).toEqual(['4 parts'])
    expect(screen.queryByText(/≈/)).toBeNull()
  })

  it('relit le calcul du temps jusqu’à sa fin, puis l’écrit', async () => {
    const job = '00000000-0000-4000-a000-000000000001'
    const computing = { summary: { servings: 4, minutes_two: null, minutes_job_id: job, estimate_cents: 6200 } }
    const api = fakeCooking(server, [emptyMenu()], { recipes: RECIPES })
    fakeMenuProposals(server, api, {
      ranking: [proposal(0, [menuItem(1, 4)], computing)],
      jobs: {
        [job]: [
          { id: job, state: 'running', minutes_two: null, plan_version: null, error_code: null },
          { id: job, state: 'done', minutes_two: 95, plan_version: null, error_code: null },
        ],
      },
    })
    mount(PROPOSED)

    expect(await screen.findByText('Je calcule le temps…')).toBeVisible()
    await untilElapsed(() => expect(screen.getByText('1 h 35')).toBeVisible())
    expect(screen.queryByText('Je calcule le temps…')).toBeNull()
    expect(api.reads.filter((read) => read === `plan-job/${job}`)).toHaveLength(2)
  })

  it('dit quand la cible ne se fait pas, et que les allergies ne sont pas connues', async () => {
    const api = fakeCooking(server, [emptyMenu()], { recipes: RECIPES })
    fakeMenuProposals(server, api, { ranking: [proposal(0, [menuItem(1, 4)], { reduced_to: 4, allergy_notice: 'unknown' })] })
    mount(PROPOSED)

    await waitFor(() => expect(bubble()).toHaveTextContent('Je m’arrête à 4 parts : je n’ai pas de quoi en faire plus. Ça te va ?'))
    const unknown = screen.getByText('Je ne connais pas tes allergies :', { selector: 'strong' })
    expect(unknown.parentElement).toHaveTextContent(/^Je ne connais pas tes allergies : vérifie les ingrédients\.$/)
    expect(unknown).toBeVisible()
  })

  it('« Autre menu » montre le suivant du classement ; au bout, Popote le dit et le menu reste', async () => {
    const api = fakeCooking(server, [emptyMenu()], { recipes: RECIPES })
    fakeMenuProposals(server, api, { ranking: [FIRST, SECOND] })
    const { user } = mount(PROPOSED)

    await waitFor(() => expect(cards()).toHaveLength(3))
    await user.click(screen.getByRole('button', { name: 'Autre menu' }))
    await waitFor(() => expect(cards()).toHaveLength(2))
    expect(within(card(2)).getByText('Prête en 25 min')).toBeVisible()
    expect(within(card(3)).getByText('Se congèle bien')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Autre menu' }))
    await waitFor(() => expect(bubble()).toHaveTextContent('Je n’ai pas d’autre menu à te proposer.'))
    expect(cards()).toHaveLength(2)
    expect(proposalsSent(api).map((write) => write.body)).toEqual([
      { mode: 'propose' },
      { mode: 'another', rank: 0 },
      { mode: 'another', rank: 1 },
    ])
  })

  it('« Changer » remplace la carte aux mêmes parts ; « Autre menu » repart du rang d’avant', async () => {
    const api = fakeCooking(server, [emptyMenu()], { recipes: [...RECIPES, householdRecipe(4)] })
    fakeMenuProposals(server, api, { ranking: [FIRST, SECOND], replacements: [menuItem(4, 1, { code: 'quick', minutes: 15 })] })
    const { user } = mount(PROPOSED)

    await user.click(await screen.findByRole('button', { name: 'Changer « Recette 2 »' }))
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Recette 2' })).toBeNull())
    expect(within(card(4)).getByText('4 parts')).toBeVisible()
    expect(cards().map((item) => within(item).getByRole('link').textContent)).toEqual(['Recette 1', 'Recette 4', 'Recette 3'])

    await user.click(screen.getByRole('button', { name: 'Autre menu' }))
    await waitFor(() => expect(cards()).toHaveLength(2))
    expect(proposalsSent(api).map((write) => write.body)).toEqual([
      { mode: 'propose' },
      { mode: 'change', menu_hash: FIRST.menu_hash, card: recipeId(2) },
      { mode: 'another', rank: 0 },
    ])
  })

  it('« Ça me va » deux fois ne valide qu’une fois : le tampon, Popote, puis les courses', async () => {
    const api = fakeCooking(server, [emptyMenu()], { recipes: RECIPES })
    fakeMenuProposals(server, api, { ranking: [FIRST] })
    const { user, routeur } = mount(PROPOSED)

    const fine = await screen.findByRole('button', { name: 'Ça me va' })
    await user.dblClick(fine)

    expect(await screen.findByText('Menu validé')).toHaveClass('tampon')
    await waitFor(() => expect(bubble()).toHaveTextContent('Menu validé ! Je prépare la liste de courses.'))
    expect(screen.queryByRole('button', { name: 'Ça me va' })).toBeNull()
    await untilElapsed(() => expect(routeur.state.location.pathname).toBe('/courses'))
    expect(confirmationsSent(api)).toEqual([
      expect.objectContaining({
        key: expect.stringMatching(/^"[0-9a-f-]{36}"$/),
        body: { key: expect.any(String), menu_hash: FIRST.menu_hash },
      }),
    ])
    const [{ key, body }] = confirmationsSent(api) as [Write]
    expect(key).toBe(`"${(body as { key: string }).key}"`)
    expect(api.find(ID)?.recipes.map((recipe) => [recipe.recipe_id, recipe.servings])).toEqual([
      [recipeId(1), 4],
      [recipeId(2), 4],
      [recipeId(3), 2],
    ])
  })

  it('« Ça me va » sur un menu que le placard couvre en entier : la session est prête, Popote mène à son plan sans passer par les courses', async () => {
    const api = fakeCooking(server, [emptyMenu()], { recipes: RECIPES })
    fakeMenuProposals(server, api, { ranking: [FIRST], pantryCovers: true })
    const { user, routeur } = mount(PROPOSED)

    await user.click(await screen.findByRole('button', { name: 'Ça me va' }))

    await untilElapsed(() => expect(routeur.state.location.pathname).toBe(`/cuisiner/session/${ID}/plan`))
    expect(api.find(ID)?.state).toBe('ready')
  })

  it('« Ça me va » pendant qu’un autre menu arrive ne valide pas celui qui s’en va', async () => {
    const api = fakeCooking(server, [emptyMenu()], { recipes: RECIPES })
    fakeMenuProposals(server, api, { ranking: [FIRST, SECOND] })
    // « Autre menu » attend qu'on le laisse passer, puis le classement simulé répond.
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    server.use(
      http.post(`${API}/cooking-sessions/:id/menu-proposals`, async ({ request }) => {
        const { mode } = (await request.clone().json()) as { mode: string }
        if (mode === 'another') await held
      }),
    )
    const { user } = mount(PROPOSED)

    await waitFor(() => expect(cards()).toHaveLength(3))
    await user.click(screen.getByRole('button', { name: 'Autre menu' }))
    await user.click(screen.getByRole('button', { name: 'Ça me va' }))
    release()

    await waitFor(() => expect(cards()).toHaveLength(2))
    expect(confirmationsSent(api)).toEqual([])
  })

  it('un menu périmé à la validation : Popote le dit et en demande un à jour', async () => {
    const api = fakeCooking(server, [emptyMenu()], { recipes: RECIPES })
    fakeMenuProposals(server, api, { ranking: [FIRST] })
    server.use(http.post(`${API}/cooking-sessions/:id/menu-confirmations`, () => problem(409, 'menu_perime')))
    const { user } = mount(PROPOSED)

    await user.click(await screen.findByRole('button', { name: 'Ça me va' }))

    await waitFor(() => expect(bubble()).toHaveTextContent('Le menu a changé entre-temps : en voici un à jour.'))
    await waitFor(() => expect(proposalsSent(api)).toHaveLength(2))
    expect(screen.getByRole('button', { name: 'Ça me va' })).toBeEnabled()
  })

  it('une panne à la validation se dit, et « Ça me va » se réessaie', async () => {
    const api = fakeCooking(server, [emptyMenu()], { recipes: RECIPES })
    fakeMenuProposals(server, api, { ranking: [FIRST] })
    server.use(http.post(`${API}/cooking-sessions/:id/menu-confirmations`, () => problem(500, 'erreur_interne'), { once: true }))
    const { user, routeur } = mount(PROPOSED)

    await user.click(await screen.findByRole('button', { name: 'Ça me va' }))
    await waitFor(() => expect(bubble()).not.toHaveTextContent('Voilà un menu.'))
    expect(screen.queryByText('Menu validé')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Ça me va' }))
    await untilElapsed(() => expect(routeur.state.location.pathname).toBe('/courses'))
  })

  it('des recettes déjà retenues : Popote les complète jusqu’à la cible, et « Autre menu » demande la complétion suivante', async () => {
    const retained = { recipe_id: recipeId(1), title: 'Recette 1', image_id: null, servings: 4, recipe_servings: 4 }
    const api = fakeCooking(server, [session(1, { recipes: [retained], retained_servings: 4, target_servings: 10 })], { recipes: RECIPES })
    fakeMenuProposals(server, api, { ranking: [FIRST, SECOND] })
    const { user } = mount(PROPOSED)

    await user.click(await screen.findByRole('button', { name: 'Autre menu' }))
    await waitFor(() => expect(cards()).toHaveLength(2))
    expect(proposalsSent(api).map((write) => write.body)).toEqual([{ mode: 'complete' }, { mode: 'complete', rank: 0 }])
  })

  it('rien à proposer : Popote le dit et mène à « Je choisis »', async () => {
    const api = fakeCooking(server, [emptyMenu()], { recipes: RECIPES })
    fakeMenuProposals(server, api, { ranking: [] })
    const { user, routeur } = mount(PROPOSED)

    await waitFor(() => expect(bubble()).toHaveTextContent('Je n’ai pas de menu à te proposer. Choisis tes recettes.'))
    expect(screen.queryByRole('button', { name: 'Ça me va' })).toBeNull()
    await user.click(screen.getByRole('link', { name: 'Je choisis' }))
    await waitFor(() => expect(routeur.state.location.search).toEqual({}))
    expect(await screen.findByText('0 / 10 parts')).toBeVisible()
  })
})
