import { onlineManager } from '@tanstack/react-query'
import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { SessionRecipe } from '../api/ressources/cooking'
import { verifieAxe } from '../test/axe'
import { API, fakeCooking, householdRecipe, mount, problem, recipeId, SAM, session, sessionId, type Write } from '../test/cooking'

// Le menu « Je choisis » (§ 6.3, § 4.3) sur le VRAI arbre de routes : seule l'API est simulée.
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  onlineManager.setOnline(true)
  server.use(http.get(`${API}/me`, () => HttpResponse.json(SAM)))
})
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const ID = sessionId(1)
const MENU = `/cuisiner/session/${ID}/menu`
// Recette 1 s'écrit pour 4 parts, la 2 pour 2, la 3 ne le dit pas, la 4 est « Plus jamais », la 5 s'écrit pour 24.
const RECIPES = [householdRecipe(1), householdRecipe(2, 2), householdRecipe(3, null), householdRecipe(4, 4, true), householdRecipe(5, 24)]

const retained = (rank: number, servings: number, recipeServings: number | null = 4): SessionRecipe => ({
  recipe_id: recipeId(rank),
  title: `Recette ${rank}`,
  image_id: null,
  servings,
  recipe_servings: recipeServings,
})
const menuOf = (...recipes: SessionRecipe[]) =>
  session(1, { recipes, retained_servings: recipes.reduce((sum, each) => sum + each.servings, 0), target_servings: 10 })

// La bulle de Popote, non l'annonce du changement d'écran (hors du contenu).
const bubble = () => within(screen.getByRole('main')).getByRole('status')
const tile = (rank: number) => screen.getByRole('link', { name: `Recette ${rank}` }).closest('article') as HTMLElement
const add = (rank: number) => screen.getByRole('button', { name: `Ajouter «\u00a0Recette ${rank}\u00a0» au menu` })
const onMenu = () => screen.getByRole('list', { name: 'Au menu' })
const toShopping = () => screen.getByRole('button', { name: 'On passe aux courses' })
const confirmations = (api: ReturnType<typeof fakeCooking>) => api.writes.filter((write) => write.path.startsWith('menu-confirmations/'))

describe('le menu « Je choisis » (/cuisiner/session/:id/menu)', () => {
  it('compte les parts, dit ce qui manque, marque les recettes retenues', async () => {
    fakeCooking(server, [menuOf(retained(1, 4))], { recipes: RECIPES })
    const { container } = mount(MENU)

    expect(await screen.findByText('4 / 10 parts')).toBeVisible()
    await waitFor(() => expect(bubble()).toHaveTextContent('Choisis ce qui te fait envie. Il manque 6 parts.'))
    expect(await within(tile(1)).findByText('Retenue · 4 parts')).toBeVisible()
    expect(within(tile(1)).queryByRole('button')).toBeNull()
    expect(add(2)).toBeEnabled()
    expect(within(onMenu()).getByText('Recette 1')).toBeVisible()
    expect(toShopping()).toBeEnabled()
    await verifieAxe(container)
  })

  it.each([
    [10, '10 / 10 parts', '10 sur 10 ! On passe aux courses ?'],
    [12, '12 / 10 parts', '12 parts. On passe aux courses ?'],
  ])('à %s parts retenues, le compteur dit « %s » et Popote « %s »', async (servings, counter, said) => {
    fakeCooking(server, [menuOf(retained(1, servings))], { recipes: RECIPES })
    mount(MENU)

    expect(await screen.findByText(counter)).toBeVisible()
    await waitFor(() => expect(bubble()).toHaveTextContent(said))
  })

  it.each([
    ['sans recette retenue', 'Propose-moi', []],
    ['sous la cible', 'J’en propose', [retained(1, 4)]],
  ])('%s, « %s » mène à la proposition de Popote', async (_, name, recipes) => {
    fakeCooking(server, [menuOf(...recipes)], { recipes: RECIPES })
    mount(MENU)

    expect(await screen.findByRole('link', { name })).toHaveAttribute('href', `${MENU}?propose=true`)
  })

  it('à la cible, Popote ne propose plus rien', async () => {
    fakeCooking(server, [menuOf(retained(1, 10))], { recipes: RECIPES })
    mount(MENU)

    await screen.findByText('10 / 10 parts')
    expect(screen.queryByRole('link', { name: /propose/i })).toBeNull()
  })

  it('validé (aux courses), le menu ne se propose plus : l’adresse de la proposition montre le menu tel qu’il est', async () => {
    const api = fakeCooking(server, [session(1, { state: 'shopping', recipes: [retained(1, 4)], retained_servings: 4, target_servings: 10 })], {
      recipes: RECIPES,
    })
    mount(`${MENU}?propose=true`)

    expect(await screen.findByText('4 / 10 parts')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Ça me va' })).toBeNull()
    expect(screen.queryByRole('link', { name: /propose/i })).toBeNull()
    expect(api.writes).toEqual([])
  })

  it.each([
    [2, 2],
    [5, 20],
  ])('« + » retient la recette %s aux parts qu’elle écrit, 20 au plus (%s)', async (rank, servings) => {
    const api = fakeCooking(server, [menuOf()], { recipes: RECIPES })
    const { user } = mount(MENU)

    await user.click(await screen.findByRole('button', { name: `Ajouter «\u00a0Recette ${rank}\u00a0» au menu` }))

    expect(await within(tile(rank)).findByText(`Retenue · ${servings} parts`)).toBeVisible()
    expect(screen.getByText(`${servings} / 10 parts`)).toBeVisible()
    expect(api.writes).toEqual([
      { method: 'POST', path: `recipes/${ID}`, key: expect.stringMatching(/^"[0-9a-f-]{36}"$/), body: { recipe_id: recipeId(rank), servings } },
    ])
  })

  it('un double appui sur « + » ne retient qu’une fois', async () => {
    const api = fakeCooking(server, [menuOf()], { recipes: RECIPES })
    const { user } = mount(MENU)

    await user.dblClick(await screen.findByRole('button', { name: 'Ajouter «\u00a0Recette 1\u00a0» au menu' }))

    await within(tile(1)).findByText('Retenue · 4 parts')
    expect(api.writes).toHaveLength(1)
  })

  it('une recette qui n’écrit pas ses parts n’est pas retenue : Popote demande pour combien elle est écrite', async () => {
    const api = fakeCooking(server, [menuOf()], { recipes: RECIPES })
    const { user } = mount(MENU)

    await user.click(await screen.findByRole('button', { name: 'Ajouter «\u00a0Recette 3\u00a0» au menu' }))

    await waitFor(() => expect(bubble()).toHaveTextContent('Pour combien de parts est-elle écrite ?'))
    expect(api.writes).toEqual([])
  })

  it.each([
    ['« Plus jamais »', [], 4, 'Tu l’as marquée « Plus jamais » : elle reste hors du menu.'],
    ['la 9ᵉ recette', [6, 7, 8, 9, 10, 11, 12, 13].map((rank) => retained(rank, 1)), 1, '8 recettes au plus dans une session.'],
  ])('l’API refuse %s : Popote le dit, et rien ne change', async (_case, recipes, rank, said) => {
    fakeCooking(server, [menuOf(...recipes)], { recipes: RECIPES })
    const { user } = mount(MENU)

    await user.click(await screen.findByRole('button', { name: `Ajouter «\u00a0Recette ${rank}\u00a0» au menu` }))

    await waitFor(() => expect(bubble()).toHaveTextContent(said))
    expect(add(rank)).toBeEnabled()
  })

  it('− et + changent les parts d’une recette retenue à la version lue ; − à une part la retire du menu', async () => {
    const api = fakeCooking(server, [menuOf(retained(1, 1))], { recipes: RECIPES })
    const { user } = mount(MENU)

    await user.click(await screen.findByRole('button', { name: 'Une part de plus pour «\u00a0Recette 1\u00a0»' }))
    expect(await screen.findByText('2 / 10 parts')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Une part de moins pour «\u00a0Recette 1\u00a0»' }))
    await screen.findByText('1 / 10 parts')
    await user.click(screen.getByRole('button', { name: 'Une part de moins pour «\u00a0Recette 1\u00a0»' }))

    expect(await screen.findByText('0 / 10 parts')).toBeVisible()
    expect(screen.queryByRole('list', { name: 'Au menu' })).toBeNull()
    expect(add(1)).toBeEnabled()
    expect(api.writes.map(({ method, ifMatch, body }) => ({ method, ifMatch, body }))).toEqual([
      { method: 'PATCH', ifMatch: '"v3"', body: { servings: 2 } },
      { method: 'PATCH', ifMatch: '"v4"', body: { servings: 1 } },
      { method: 'DELETE', ifMatch: '"v5"', body: undefined },
    ])
  })

  it('« Une part de moins » qui retire une recette pose le focus sur la ligne suivante, sinon la précédente, sinon le compteur', async () => {
    fakeCooking(server, [menuOf(retained(1, 1), retained(2, 1), retained(5, 1))], { recipes: RECIPES })
    const { user } = mount(MENU)
    const fewer = (rank: number) => screen.getByRole('button', { name: `Une part de moins pour «\u00a0Recette ${rank}\u00a0»` })

    await user.click(await screen.findByRole('button', { name: 'Une part de moins pour «\u00a0Recette 2\u00a0»' }))
    await screen.findByText('2 / 10 parts')
    expect(fewer(5)).toHaveFocus()

    await user.keyboard('{Enter}')
    await screen.findByText('1 / 10 parts')
    expect(fewer(1)).toHaveFocus()

    await user.keyboard('{Enter}')
    expect(await screen.findByText('0 / 10 parts')).toHaveFocus()
  })

  it('« + » devenu « Retenue » pose le focus sur la pastille ; un focus posé ailleurs entre-temps n’est pas déplacé', async () => {
    fakeCooking(server, [menuOf()], { recipes: RECIPES })
    const { user } = mount(MENU)

    await user.click(await screen.findByRole('button', { name: 'Ajouter «\u00a0Recette 1\u00a0» au menu' }))
    expect(await within(tile(1)).findByText('Retenue · 4 parts')).toHaveFocus()

    await user.click(add(2))
    toShopping().focus()
    await within(tile(2)).findByText('Retenue · 2 parts')
    expect(toShopping()).toHaveFocus()
  })

  it('à 20 parts, « + » ne va pas plus loin ; au-delà de 3 fois la recette, Popote prévient', async () => {
    fakeCooking(server, [menuOf(retained(1, 20), retained(2, 6, 2))], { recipes: RECIPES })
    mount(MENU)

    expect(await screen.findByRole('button', { name: 'Une part de plus pour «\u00a0Recette 1\u00a0»' })).toBeDisabled()
    const rows = within(onMenu()).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('C’est plus de 3 fois la recette. Il faudra plusieurs plats.')
    expect(rows[1]).not.toHaveTextContent('plus de 3 fois')
  })

  it('« + » jusqu’à 20 parts : il se retire, le focus va au « − » de la ligne, qui dit pourquoi', async () => {
    fakeCooking(server, [menuOf(retained(1, 19))], { recipes: RECIPES })
    const { user } = mount(MENU)
    const fewer = () => screen.getByRole('button', { name: 'Une part de moins pour «\u00a0Recette 1\u00a0»' })

    await user.click(await screen.findByRole('button', { name: 'Une part de plus pour «\u00a0Recette 1\u00a0»' }))

    await waitFor(() => expect(fewer()).toHaveFocus())
    expect(within(onMenu()).getByText('20 parts au plus par recette.')).toBeVisible()
    expect(fewer()).toHaveAccessibleDescription('20 parts au plus par recette.')
  })

  it('un menu changé sur l’autre téléphone : Popote le dit et montre ce qui est posé', async () => {
    const api = fakeCooking(server, [menuOf(retained(1, 4))], { recipes: RECIPES })
    const { user } = mount(MENU)

    await screen.findByText('4 / 10 parts')
    api.change(ID, { recipes: [retained(1, 6)], retained_servings: 6 })
    await user.click(screen.getByRole('button', { name: 'Une part de plus pour «\u00a0Recette 1\u00a0»' }))

    await waitFor(() => expect(bubble()).toHaveTextContent('Le menu a changé entre-temps : voici ce qui est posé.'))
    expect(await screen.findByText('6 / 10 parts')).toBeVisible()
  })

  it('la cuisine commencée entre-temps : le menu ne change plus, et l’écran mène à la cuisine', async () => {
    const api = fakeCooking(server, [menuOf(retained(1, 4))], { recipes: RECIPES })
    server.use(http.post(`${API}/cooking-sessions/:id/recipes`, () => problem(409, 'session_etat_incompatible', { state: 'cooking' }), { once: true }))
    const { user, routeur } = mount(MENU)

    const add2 = await screen.findByRole('button', { name: 'Ajouter «\u00a0Recette 2\u00a0» au menu' })
    api.change(ID, { state: 'cooking' })
    await user.click(add2)

    await waitFor(() => expect(routeur.state.location.pathname).toBe(`/cuisiner/session/${ID}/cuisine`))
  })

  it('à la cible, « On passe aux courses » valide une fois le menu retenu, à la version lue, puis mène aux courses', async () => {
    const api = fakeCooking(server, [menuOf(retained(1, 10))], { recipes: RECIPES })
    const { user, routeur } = mount(MENU)

    await screen.findByText('10 / 10 parts')
    await user.dblClick(toShopping())

    await waitFor(() => expect(routeur.state.location.pathname).toBe('/courses'))
    expect(confirmations(api)).toEqual([
      { method: 'POST', path: `menu-confirmations/${ID}`, key: expect.stringMatching(/^"[0-9a-f-]{36}"$/), ifMatch: '"v3"', body: { key: expect.any(String) } },
    ])
    const [{ key, body }] = confirmations(api) as [Write]
    expect(key).toBe(`"${(body as { key: string }).key}"`)
    expect(api.find(ID)?.state).toBe('shopping')
  })

  it('sous la cible, Popote demande d’abord ; une recette de plus, il recompte et redemande ; redit, le menu part tel quel', async () => {
    const api = fakeCooking(server, [menuOf(retained(1, 4))], { recipes: RECIPES })
    const { user, routeur } = mount(MENU)

    await screen.findByText('4 / 10 parts')
    await user.click(toShopping())
    await waitFor(() => expect(bubble()).toHaveTextContent('Il manque 6 parts. J’en propose, ou on y va comme ça ?'))
    expect(screen.getByRole('link', { name: 'J’en propose' })).toBeVisible()
    expect(confirmations(api)).toEqual([])

    await user.click(await screen.findByRole('button', { name: 'Ajouter «\u00a0Recette 2\u00a0» au menu' }))
    await waitFor(() => expect(bubble()).toHaveTextContent('Choisis ce qui te fait envie. Il manque 4 parts.'))
    await user.click(toShopping())
    await waitFor(() => expect(bubble()).toHaveTextContent('Il manque 4 parts. J’en propose, ou on y va comme ça ?'))
    expect(confirmations(api)).toEqual([])
    await user.click(toShopping())

    await waitFor(() => expect(routeur.state.location.pathname).toBe('/courses'))
    expect(confirmations(api)).toHaveLength(1)
    expect(api.find(ID)).toMatchObject({ state: 'shopping', retained_servings: 6 })
  })

  it('sans recette retenue, il n’y a rien à valider', async () => {
    fakeCooking(server, [menuOf()], { recipes: RECIPES })
    mount(MENU)

    await screen.findByText('0 / 10 parts')
    expect(toShopping()).toBeDisabled()
  })

  it('le menu rouvert une fois validé : « On passe aux courses » y retourne sans redemander, sans rien réécrire', async () => {
    const api = fakeCooking(server, [session(1, { state: 'shopping', recipes: [retained(1, 4)], retained_servings: 4, target_servings: 10 })], {
      recipes: RECIPES,
    })
    const { user, routeur } = mount(MENU)

    await screen.findByText('4 / 10 parts')
    await user.click(toShopping())

    await waitFor(() => expect(routeur.state.location.pathname).toBe('/courses'))
    expect(api.find(ID)?.version).toBe(3)
  })

  it('rien à acheter : la session validée est prête, l’écran mène à son plan', async () => {
    const api = fakeCooking(server, [menuOf(retained(1, 10))], { recipes: RECIPES })
    server.use(
      http.post(
        `${API}/cooking-sessions/:id/menu-confirmations`,
        () => {
          const { state, version } = api.change(ID, { state: 'ready' })
          return HttpResponse.json({ id: ID, state, version })
        },
        { once: true },
      ),
    )
    const { user, routeur } = mount(MENU)

    await screen.findByText('10 / 10 parts')
    await user.click(toShopping())

    await waitFor(() => expect(routeur.state.location.pathname).toBe(`/cuisiner/session/${ID}/plan`))
  })

  // Changé, la version lue est périmée (`412`) ; vidé, l'API le dit d'abord (`409 menu_vide`) : dans les deux cas le menu se relit.
  it.each([
    ['changé', [retained(1, 8)], '8 / 10 parts'],
    ['vidé', [], '0 / 10 parts'],
  ])('un menu %s sur l’autre téléphone avant « On passe aux courses » : Popote le dit et montre ce qui est posé', async (_, left, counter) => {
    const api = fakeCooking(server, [menuOf(retained(1, 10))], { recipes: RECIPES })
    if (left.length === 0) server.use(http.post(`${API}/cooking-sessions/:id/menu-confirmations`, () => problem(409, 'menu_vide'), { once: true }))
    const { user, routeur } = mount(MENU)

    await screen.findByText('10 / 10 parts')
    api.change(ID, { recipes: left, retained_servings: left.reduce((sum, each) => sum + each.servings, 0) })
    await user.click(toShopping())

    await waitFor(() => expect(bubble()).toHaveTextContent('Le menu a changé entre-temps : voici ce qui est posé.'))
    expect(await screen.findByText(counter)).toBeVisible()
    expect(routeur.state.location.pathname).toBe(MENU)
    expect(api.find(ID)?.state).toBe('menu')
  })

  it('un foyer sans aucune recette : la bulle le dit, sans parler de filtre', async () => {
    fakeCooking(server, [menuOf()], { recipes: [] })
    mount(MENU)

    await waitFor(() => expect(bubble()).toHaveTextContent('Pas encore de recette. Ajoute la première, ou demande-moi d’en inventer une.'))
  })

  it('une recherche sans résultat se dit dans la bulle', async () => {
    fakeCooking(server, [menuOf()], { recipes: [] })
    mount(`${MENU}?q=zzz`)

    await waitFor(() => expect(bubble()).toHaveTextContent('Rien ne correspond. Cherche autrement, ou demande-moi d’inventer.'))
  })
})
