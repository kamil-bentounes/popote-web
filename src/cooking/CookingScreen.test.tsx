import { onlineManager } from '@tanstack/react-query'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CookingBubble } from '../api/ressources/cooking'
import { verifieAxe } from '../test/axe'
import { expectBackCloses } from '../test/back'
import { API, fakeCooking, householdRecipe, mount, problem, recipeId, SAM, session, sessionId } from '../test/cooking'
import { bubbleText } from '../test/home'

// L'entrée du monde Cuisiner sur le VRAI arbre de routes et le vrai client : seule l'API est simulée.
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

async function opens() {
  const mounted = mount()
  await waitFor(() => expect(bubbleText()).not.toBe('Je regarde où on en est…'))
  return mounted
}

const SUNDAY = session(1, { day: '2026-11-15', state: 'shopping', target_servings: 10 })
const TONIGHT = session(2, { created_on: '2026-11-13', state: 'cooking', target_servings: 2, retained_servings: 2 })
const cards = () => within(screen.getByRole('list', { name: 'Les sessions ouvertes' })).getAllByRole('listitem')
const more = (name: string) => screen.getByRole('button', { name: `Plus d’actions pour la ${name}` })
const dialog = (name: string) => screen.findByRole('dialog', { name })

describe('l’entrée du monde Cuisiner (/cuisiner)', () => {
  // Chaque ligne du tableau de la bulle (§ 5) : sa phrase, et son bouton mène à la chose à faire.
  it.each<[CookingBubble, string, string, string]>([
    [{ situation: 'cooking', session_id: sessionId(1), done: 7, total: 31 }, 'On est en cuisine. 7 étapes sur 31.', 'Reprendre', `/cuisiner/session/${sessionId(1)}`],
    [{ situation: 'to_store', session_id: sessionId(1), portions: 10 }, 'C’est cuit ! 10 barquettes à ranger.', 'Ranger', `/cuisiner/session/${sessionId(1)}`],
    [{ situation: 'paused', session_id: sessionId(1), since: '2026-11-15T10:40:00Z' }, 'En pause depuis 11 h 40. On reprend ?', 'Reprendre', `/cuisiner/session/${sessionId(1)}`],
    [{ situation: 'paused', session_id: sessionId(1), since: '2026-11-12T08:00:00Z' }, 'En pause depuis hier. On reprend, ou on arrête ?', 'Reprendre', `/cuisiner/session/${sessionId(1)}`],
    [{ situation: 'ready', session_id: sessionId(1) }, 'Tout est là. On cuisine quand tu veux.', 'C’est parti', `/cuisiner/session/${sessionId(1)}`],
    [{ situation: 'shopping', session_id: sessionId(1), to_buy: 12 }, '12 articles à prendre.', 'Voir la liste', '/courses'],
    [{ situation: 'menu', session_id: sessionId(1), servings: 4, target: 10 }, 'Il manque 6 parts au menu.', 'Finir le menu', `/cuisiner/session/${sessionId(1)}`],
  ])('la bulle « %j » et son bouton', async (bubble, text, action, href) => {
    fakeCooking(server, [], { bubble })
    await opens()
    expect(bubbleText()).toBe(text)
    expect(screen.getByRole('link', { name: action }).getAttribute('href')).toBe(href)
  })

  it('un minuteur sonne : la bulle dit le geste de la cuisine, sur la recette et son appareil, et « Voir » ouvre sa session', async () => {
    const fondant = { recipe_id: recipeId(1), image_id: null, recipe_servings: 6, servings: 6, title: 'Fondant au chocolat' }
    fakeCooking(server, [session(1, { state: 'cooking', recipes: [fondant] })], {
      bubble: { situation: 'ringing', session_id: sessionId(1) },
      ringing: [
        {
          id: sessionId(31),
          session_id: sessionId(1),
          step_id: 's4',
          label_code: null,
          appliance: 'micro_ondes',
          recipe_ids: [recipeId(1)],
          ends_at: '2026-11-13T08:58:00Z',
        },
      ],
    })
    await opens()
    expect(bubbleText()).toBe('Dring ! Sors « Fondant au chocolat » du micro-ondes.')
    expect(screen.getByRole('link', { name: 'Voir' }).getAttribute('href')).toBe(`/cuisiner/session/${sessionId(1)}`)
  })

  it('rien en cours : « On cuisine quoi ? », aucune carte, et un seul « Nouvelle session », qui l’ouvre', async () => {
    fakeCooking(server, [])
    const { user, routeur } = await opens()
    expect(bubbleText()).toBe('On cuisine quoi ?')
    expect(screen.queryByRole('list', { name: 'Les sessions ouvertes' })).not.toBeInTheDocument()
    const [newSession, ...again] = screen.getAllByRole('button', { name: 'Nouvelle session' })
    expect(again).toEqual([])
    await user.click(newSession!)
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/cuisiner/nouvelle'))
  })

  it('deux sessions ouvertes : une carte chacune, son nom, son étape, ses parts ; le « … » avant la cuisine seulement', async () => {
    fakeCooking(server, [
      { ...SUNDAY, retained_servings: 10, recipes: [{ recipe_id: sessionId(9), image_id: null, recipe_servings: 4, servings: 4, title: 'Chili' }] },
      TONIGHT,
    ])
    await opens()
    const [sunday, tonight] = cards()
    expect(within(sunday!).getByRole('link', { name: 'Session de dimanche' }).getAttribute('href')).toBe(`/cuisiner/session/${sessionId(1)}`)
    expect(sunday).toHaveTextContent('Courses')
    expect(sunday).toHaveTextContent('10 parts')
    expect(sunday!.querySelectorAll('[data-recipe-initial]')).toHaveLength(1)
    expect(sunday!.querySelector('[data-recipe-initial]')).toHaveTextContent('C')
    expect(within(tonight!).getByRole('link', { name: 'Session du 13 nov.' })).toBeInTheDocument()
    expect(tonight).toHaveTextContent('En cuisine')
    expect(tonight).toHaveTextContent('2 parts')
    expect(more('session de dimanche')).toBeInTheDocument()
    expect(within(tonight!).queryByRole('button')).not.toBeInTheDocument()
  })

  it('une session validée sous sa cible : la carte dit les parts qui seront cuisinées, « 3 parts sur 6 »', async () => {
    fakeCooking(server, [session(1, { state: 'ready', target_servings: 6, retained_servings: 3 }), session(2, { state: 'ready', target_servings: 1, retained_servings: 0 })])
    await opens()
    const [short, empty] = cards()
    expect(short).toHaveTextContent('3 parts sur 6')
    expect(short).not.toHaveTextContent('6 parts')
    expect(empty).toHaveTextContent('0 part sur 1')
  })

  it('un menu au-dessus de sa cible (§ 6.3, sans alerte) : la carte dit les parts qui seront cuisinées, « 9 parts »', async () => {
    fakeCooking(server, [session(1, { state: 'ready', target_servings: 1, retained_servings: 9 })])
    await opens()
    const [generous] = cards()
    expect(generous).toHaveTextContent('9 parts')
    expect(generous).not.toHaveTextContent('1 part')
  })

  it('deux sessions nées le même jour, sans jour prévu : l’heure où chacune est née les sépare, à l’œil comme au lecteur d’écran', async () => {
    fakeCooking(server, [
      session(1, { state: 'shopping', created_at: '2026-11-13T10:40:00Z' }),
      session(2, { created_at: '2026-11-13T13:05:00Z' }),
    ])
    await opens()
    const [shopping, menu] = cards()
    expect(within(shopping!).getByRole('link', { name: 'Session du 13 nov., 11\u00a0h\u00a040' })).toBeInTheDocument()
    expect(within(menu!).getByRole('link', { name: 'Session du 13 nov., 14\u00a0h\u00a005' })).toBeInTheDocument()
    expect(more('session du 13 nov., 11\u00a0h\u00a040')).toBeInTheDocument()
    expect(more('session du 13 nov., 14\u00a0h\u00a005')).toBeInTheDocument()
  })

  it('avant la réponse : Popote le dit, « Nouvelle session » est là, et les cartes ne sont que des formes vides', async () => {
    server.use(http.get(`${API}/cooking/state`, () => new Promise<never>(() => {})))
    const { container } = mount()
    await waitFor(() => expect(bubbleText()).toBe('Je regarde où on en est…'))
    expect(screen.getByRole('button', { name: 'Nouvelle session' })).toBeEnabled()
    expect(container.querySelectorAll('.squelette').length).toBeGreaterThan(0)
    expect(container.querySelector('.squelette')!.closest('[aria-hidden="true"]')).not.toBeNull()
  })

  it('un état qui ne se lit pas : l’écran d’erreur, et « Réessayer » relit', async () => {
    server.use(http.get(`${API}/cooking/state`, () => problem(503, 'indisponible')))
    const { user } = mount()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    fakeCooking(server, [])
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(bubbleText()).toBe('On cuisine quoi ?'))
  })

  describe('« Nouvelle session » (§ 5)', () => {
    it('un menu en cours : Popote demande s’il le reprend ou en ouvre un autre', async () => {
      fakeCooking(server, [session(1, { state: 'menu' })], { bubble: { situation: 'menu', session_id: sessionId(1), servings: 4, target: 10 } })
      const { user, routeur } = await opens()
      await user.click(screen.getByRole('button', { name: 'Nouvelle session' }))
      const question = await dialog('Un menu est déjà en cours.')
      expect(question).toHaveTextContent('Je le reprends, ou j’en ouvre un autre ?')
      expect(within(question).getByRole('link', { name: 'Je le reprends' }).getAttribute('href')).toBe(`/cuisiner/session/${sessionId(1)}/menu`)
      await user.click(within(question).getByRole('link', { name: 'J’en ouvre un autre' }))
      await waitFor(() => expect(routeur.state.location.pathname).toBe('/cuisiner/nouvelle'))
      expect(routeur.state.location.search).toEqual({ another: true })
    })

    it('sans menu en cours : elle ouvre une nouvelle session, sans question', async () => {
      fakeCooking(server, [SUNDAY], { bubble: { situation: 'shopping', session_id: sessionId(1), to_buy: 3 } })
      const { user, routeur } = await opens()
      await user.click(screen.getByRole('button', { name: 'Nouvelle session' }))
      await waitFor(() => expect(routeur.state.location.pathname).toBe('/cuisiner/nouvelle'))
    })
  })

  describe('annuler une session (§ 4.2, § 5)', () => {
    it('demande confirmation, part une fois avec sa clé, et la carte s’en va ; le focus reste sur l’écran', async () => {
      const api = fakeCooking(server, [SUNDAY, session(3, { state: 'ready', created_on: '2026-11-10' })], {
        bubble: { situation: 'ready', session_id: sessionId(3) },
      })
      const { user } = await opens()
      await user.click(more('session de dimanche'))
      const actions = await dialog('Session de dimanche')
      await user.click(within(actions).getByRole('button', { name: 'Annuler la session' }))
      const confirm = await dialog('Annuler la session\u202f?')
      expect(confirm).toHaveTextContent('Ce que tu as déjà acheté reste au placard.')
      const yes = within(confirm).getByRole('button', { name: 'Oui, l’annuler' })
      await user.dblClick(yes)
      await waitFor(() => expect(cards()).toHaveLength(1))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(api.writes).toHaveLength(1)
      expect(api.writes[0]).toMatchObject({ method: 'POST', path: `cancellations/${sessionId(1)}` })
      expect(api.writes[0]!.key).toMatch(/^"[0-9a-f-]{36}"$/)
      await waitFor(() => expect(screen.getByRole('button', { name: 'Nouvelle session' })).toHaveFocus())
    })

    it('« La garder » ne touche à rien', async () => {
      const api = fakeCooking(server, [SUNDAY])
      const { user } = await opens()
      await user.click(more('session de dimanche'))
      await user.click(within(await dialog('Session de dimanche')).getByRole('button', { name: 'Annuler la session' }))
      await user.click(within(await dialog('Annuler la session\u202f?')).getByRole('button', { name: 'La garder' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(api.writes).toEqual([])
      expect(cards()).toHaveLength(1)
    })

    it('la cuisine a commencé entre-temps : Popote le dit, et la carte suit', async () => {
      const api = fakeCooking(server, [SUNDAY])
      const { user } = await opens()
      api.change(sessionId(1), { state: 'cooking' })
      await user.click(more('session de dimanche'))
      await user.click(within(await dialog('Session de dimanche')).getByRole('button', { name: 'Annuler la session' }))
      const confirm = await dialog('Annuler la session\u202f?')
      await user.click(within(confirm).getByRole('button', { name: 'Oui, l’annuler' }))
      await waitFor(() => expect(confirm).toHaveTextContent('La cuisine a commencé : elle ne s’annule plus.'))
      expect(within(confirm).queryByRole('button', { name: 'Oui, l’annuler' })).not.toBeInTheDocument()
      await waitFor(() => expect(cards()[0]).toHaveTextContent('En cuisine'))
    })
    it('une panne passagère : la même annulation repart avec la même clé, et la carte s’en va', async () => {
      const api = fakeCooking(server, [SUNDAY])
      server.use(
        http.post(`${API}/cooking-sessions/:id/cancellations`, ({ request }) => {
          api.writes.push({ method: 'POST', path: 'panne', key: request.headers.get('Idempotency-Key') })
          return problem(503, 'service_indisponible')
        }, { once: true }),
      )
      const { user } = await opens()
      await user.click(more('session de dimanche'))
      await user.click(within(await dialog('Session de dimanche')).getByRole('button', { name: 'Annuler la session' }))
      await user.click(within(await dialog('Annuler la session\u202f?')).getByRole('button', { name: 'Oui, l’annuler' }))
      await waitFor(() => expect(screen.queryByRole('list', { name: 'Les sessions ouvertes' })).not.toBeInTheDocument(), { timeout: 3000 })
      expect(api.writes).toHaveLength(2)
      expect(api.writes[1]!.key).toBe(api.writes[0]!.key)
    })

    it('une panne : Popote le dit, la feuille reste ouverte, et « Oui, l’annuler » repart avec une nouvelle clé', async () => {
      const api = fakeCooking(server, [SUNDAY])
      server.use(
        http.post(`${API}/cooking-sessions/:id/cancellations`, ({ request }) => {
          api.writes.push({ method: 'POST', path: 'panne', key: request.headers.get('Idempotency-Key') })
          return problem(500, 'erreur_interne')
        }, { once: true }),
      )
      const { user } = await opens()
      await user.click(more('session de dimanche'))
      await user.click(within(await dialog('Session de dimanche')).getByRole('button', { name: 'Annuler la session' }))
      const confirm = await dialog('Annuler la session\u202f?')
      await user.click(within(confirm).getByRole('button', { name: 'Oui, l’annuler' }))
      await waitFor(() => expect(confirm).toHaveTextContent('Popote a un souci de son côté.'))
      expect(cards()).toHaveLength(1)
      await user.click(within(confirm).getByRole('button', { name: 'Oui, l’annuler' }))
      await waitFor(() => expect(screen.queryByRole('list', { name: 'Les sessions ouvertes' })).not.toBeInTheDocument())
      expect(api.writes).toHaveLength(2)
      expect(api.writes[1]!.key).not.toBe(api.writes[0]!.key)
    })

    it('une session qui n’est plus du foyer (404) quitte l’écran comme annulée', async () => {
      fakeCooking(server, [SUNDAY])
      server.use(http.post(`${API}/cooking-sessions/:id/cancellations`, () => problem(404, 'introuvable')))
      const { user } = await opens()
      await user.click(more('session de dimanche'))
      await user.click(within(await dialog('Session de dimanche')).getByRole('button', { name: 'Annuler la session' }))
      await user.click(within(await dialog('Annuler la session\u202f?')).getByRole('button', { name: 'Oui, l’annuler' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    })
  })

  describe('« C’est pour quand ? » (§ 4.2)', () => {
    async function opensDay() {
      const mounted = await opens()
      await mounted.user.click(more('session du 13 nov.'))
      await mounted.user.click(within(await dialog('Session du 13 nov.')).getByRole('button', { name: 'C’est pour quand\u202f?' }))
      const sheet = await dialog('C’est pour quand\u202f?')
      const field = within(sheet).getByLabelText('Le jour')
      return { ...mounted, sheet, field }
    }

    /** Le jour tapé part dès que la session est lue : sa version va avec. */
    async function saves(sheet: HTMLElement, field: HTMLElement, day: string, user: ReturnType<typeof mount>['user']) {
      fireEvent.change(field, { target: { value: day } })
      const save = within(sheet).getByRole('button', { name: 'C’est noté' })
      await waitFor(() => expect(save).toBeEnabled())
      await user.click(save)
    }

    it('pose le jour à la version lue, avec sa clé : la carte prend le nom du jour', async () => {
      const api = fakeCooking(server, [session(1)])
      const { user, sheet, field } = await opensDay()
      expect(field).toHaveFocus()
      await saves(sheet, field, '2026-11-15', user)
      await waitFor(() => expect(screen.getByRole('link', { name: 'Session de dimanche' })).toBeInTheDocument())
      expect(api.writes).toEqual([
        { method: 'PATCH', path: sessionId(1), key: expect.stringMatching(/^"[0-9a-f-]{36}"$/), ifMatch: '"v3"', body: { day: '2026-11-15' } },
      ])
    })

    it('« Sans jour » retire le jour posé', async () => {
      const api = fakeCooking(server, [session(1, { day: '2026-11-15' })])
      const mounted = await opens()
      await mounted.user.click(more('session de dimanche'))
      await mounted.user.click(within(await dialog('Session de dimanche')).getByRole('button', { name: 'C’est pour quand\u202f?' }))
      const sheet = await dialog('C’est pour quand\u202f?')
      await mounted.user.click(await within(sheet).findByRole('button', { name: 'Sans jour' }))
      await waitFor(() => expect(screen.getByRole('link', { name: 'Session du 13 nov.' })).toBeInTheDocument())
      expect(api.writes[0]).toMatchObject({ ifMatch: '"v3"', body: { day: null } })
    })

    it('un jour passé : Popote le dit, et la feuille reste ouverte', async () => {
      fakeCooking(server, [session(1)])
      server.use(http.patch(`${API}/cooking-sessions/:id`, () => problem(422, 'jour_passe')))
      const { user, sheet, field } = await opensDay()
      await saves(sheet, field, '2026-11-01', user)
      await waitFor(() => expect(sheet).toHaveTextContent('Ce jour est déjà passé.'))
      expect(sheet).toBeVisible()
    })

    it('une panne : Popote le dit, et le jour tapé reste pour redemander', async () => {
      fakeCooking(server, [session(1)])
      server.use(http.patch(`${API}/cooking-sessions/:id`, () => problem(500, 'erreur_interne')))
      const { user, sheet, field } = await opensDay()
      await saves(sheet, field, '2026-11-15', user)
      await waitFor(() => expect(sheet).toHaveTextContent('Popote a un souci de son côté.'))
      expect(field).toHaveValue('2026-11-15')
      expect(within(sheet).getByRole('button', { name: 'C’est noté' })).toBeEnabled()
    })

    it('la session a changé entre-temps : Popote le dit, et le champ montre le jour posé par l’autre', async () => {
      const api = fakeCooking(server, [session(1)])
      const { user, sheet, field } = await opensDay()
      await waitFor(() => expect(api.reads).toContain(sessionId(1)))
      api.change(sessionId(1), { day: '2026-11-22' })
      await saves(sheet, field, '2026-11-15', user)
      await waitFor(() => expect(sheet).toHaveTextContent('Elle a changé entre-temps : voici ce qui est posé.'))
      await waitFor(() => expect(field).toHaveValue('2026-11-22'))
      expect(api.writes[0]).toMatchObject({ ifMatch: '"v3"' })
    })
  })

  describe('le retour arrière du navigateur, une feuille ouverte', () => {
    it('ferme le « … » d’une carte et laisse sur l’entrée de Cuisiner', async () => {
      fakeCooking(server, [SUNDAY])
      const { user, routeur } = await opens()
      await expectBackCloses(routeur, async () => {
        await user.click(more('session de dimanche'))
        return dialog('Session de dimanche')
      })
      expect(more('session de dimanche')).toBeInTheDocument()
    })

    it('ferme « Un menu est déjà en cours. » et laisse sur l’entrée de Cuisiner', async () => {
      fakeCooking(server, [session(1, { state: 'menu' })], { bubble: { situation: 'menu', session_id: sessionId(1), servings: 4, target: 10 } })
      const { user, routeur } = await opens()
      await expectBackCloses(routeur, async () => {
        await user.click(screen.getByRole('button', { name: 'Nouvelle session' }))
        return dialog('Un menu est déjà en cours.')
      })
      expect(screen.getByRole('button', { name: 'Nouvelle session' })).toBeInTheDocument()
    })
  })

  describe('« Mes recettes » (§ 5)', () => {
    const myRecipes = () => screen.getByRole('region', { name: 'Mes recettes' })

    it('les dernières recettes ajoutées ou cuisinées en vignettes, dans l’ordre de l’API ; chacune ouvre sa fiche', async () => {
      fakeCooking(server, [], { recent: [householdRecipe(2).item, householdRecipe(1).item] })
      await opens()
      const tiles = within(await within(myRecipes()).findByRole('list', { name: 'Les dernières recettes' })).getAllByRole('heading', {
        level: 3,
      })
      expect(tiles.map((tile) => tile.textContent)).toEqual(['Recette 2', 'Recette 1'])
      expect(within(myRecipes()).getByRole('link', { name: 'Recette 1' }).getAttribute('href')).toBe(`/recettes/${recipeId(1)}`)
    })

    it.each([
      ['aucune recette encore', () => HttpResponse.json({ items: [] })],
      ['une lecture en panne', () => problem(503, 'indisponible')],
    ])('%s : pas de vignette, et toujours toutes les recettes et l’ajout', async (_case, reply) => {
      fakeCooking(server, [])
      let read = false
      server.use(
        http.get(`${API}/recipes/recent`, () => {
          read = true
          return reply()
        }),
      )
      await opens()
      await waitFor(() => expect(read).toBe(true))
      await waitFor(() => expect(within(myRecipes()).queryByRole('list')).toBeNull())
      expect(within(myRecipes()).getByRole('link', { name: 'Toutes les recettes' }).getAttribute('href')).toBe('/recettes')
      expect(within(myRecipes()).getByRole('link', { name: 'Ajouter une recette' }).getAttribute('href')).toBe('/recettes/ajouter')
      expect(screen.getByRole('heading', { level: 1, name: 'Cuisiner' })).toBeDefined()
    })
  })

  it('passe axe, avec des sessions, des recettes récentes et le « … » ouvert', async () => {
    fakeCooking(server, [SUNDAY, TONIGHT], {
      bubble: { situation: 'cooking', session_id: sessionId(2), done: 3, total: 9 },
      recent: [householdRecipe(1).item],
    })
    const { container, user } = await opens()
    await screen.findByRole('list', { name: 'Les dernières recettes' })
    expect(await verifieAxe(container)).toEqual([])
    await user.click(more('session de dimanche'))
    expect(await verifieAxe(await dialog('Session de dimanche'))).toEqual([])
  })
})
