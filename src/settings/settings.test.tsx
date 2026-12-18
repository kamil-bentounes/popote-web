import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { creeRouteur } from '../router'
import { etats } from '../textes/etats'
import { navigation } from '../textes/navigation'
import { settings as textes } from '../textes/settings'
import { verifieAxe } from '../test/axe'
import { MotionProvider } from '../ui/MotionProvider'

// Le routeur réel, l'arbre de routes réel et le client réel : seul le réseau est simulé.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const API = 'http://localhost:3000/api/v1'
const PROBLEME = { 'Content-Type': 'application/problem+json' }
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Sam et Léa' } }
const SAM_SANS_FOYER = { ...SAM, household: null }
const MOI = { id: 'p1', first_name: 'Sam', role: 'owner', is_me: true, color_slot: 1 }
const LEA = { id: 'p2', first_name: 'Léa', role: 'member', is_me: false, color_slot: 2 }
const FOYER = { id: 'f1', name: 'Sam et Léa', custom_name: null, name_version: 1, seats: 2, members: [MOI, LEA] }

// L'état des réglages (R1, popote-api `feat/etat-des-reglages`) : la ligne de chaque carte et ses points.
const CARTES = {
  goals: { state: 'set', energy_kcal: 2400, protein_g: 160, pending: null },
  notifications: { state: 'this_device', devices_activated: 1 },
  kitchen: { state: 'set', appliances: ['four', 'plaques'], supplement: { name: 'skyr' } },
  household: { state: 'two' },
  popote: null,
  help: { open_reports: 0, fixed_unseen: 0 },
}
const ETAT = {
  person: { first_name: 'Sam', color_slot: 1 },
  household: { members: [{ first_name: 'Sam', color_slot: 1, is_me: true }, { first_name: 'Léa', color_slot: 2, is_me: false }], custom_name: null, seats_free: 0 },
  cards: CARTES,
  dots: { to_set: [], green: [] },
}
const ETAT_SANS_FOYER = { ...ETAT, household: null, cards: { ...CARTES, goals: null, kitchen: null, household: null } }

const LIMITE = {
  available: true,
  mode: 'normal',
  cause: null,
  back_at: null,
  remaining_day_pct: 80,
  remaining_month_pct: 90,
  day_back_at: null,
  month_back_at: null,
  warn_below_pct: 20,
}

/** L'API des réglages ; le relevé garde chaque lecture du foyer, pour dire ce que l'écran n'a PAS demandé. */
function api({ moi = SAM as object, foyer = (() => HttpResponse.json(FOYER)) as () => Response, etat = ETAT as object, popote = 'normal' } = {}) {
  const lus: string[] = []
  serveur.use(
    http.get(`${API}/assistant/limite`, () => HttpResponse.json(popote === 'rest' ? { ...LIMITE, available: false, mode: 'rest', cause: 'day' } : LIMITE)),
    http.get(`${API}/me`, () => HttpResponse.json(moi)),
    http.get(`${API}/me/settings`, () => HttpResponse.json(etat)),
    http.get(`${API}/household`, ({ request }) => {
      lus.push(new URL(request.url).pathname)
      return foyer()
    }),
    // « La cuisine » lit la cuisine, les repas de la personne et les produits du foyer.
    http.get(`${API}/household/kitchen`, () => HttpResponse.json({ version: 0, configured: false, appliances: [], supplement: null })),
    http.get(`${API}/me/placement-settings`, () => HttpResponse.json({ fill_meals: null })),
    http.get(`${API}/foods`, () => HttpResponse.json({ items: [], next_cursor: null })),
    // « Popote et moi » lit les préférences de la personne.
    http.get(`${API}/me/preferences`, () => HttpResponse.json({ person: { speak_replies: false }, device: { hands_free: false } })),
    // « Mes données » lit ce que Popote garde, « À propos » ses nouveautés.
    http.get(`${API}/me/data-retention`, () => HttpResponse.json({ items: [] })),
    http.get(`${API}/about`, () => HttpResponse.json({ api_version: 'abc123', news: [] })),
  )
  return lus
}
const OBJECTIFS = {
  bounds: { energy_kcal: { min: 1200, max: 4000, step: 50 }, protein_g: { min: 40, max: 250, step: 5 } },
  current: null,
  pending: null,
  latest: null,
  per_meal: null,
  first_time: true,
  effective_from_next: '2026-11-20',
  version: 'v1',
}
const foyerLu = (foyer: object) => () => HttpResponse.json(foyer)

function monte(adresse = '/reglages') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [adresse] }) })
  const rendu = render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  return { routeur, ...rendu }
}

const titre = () => screen.findByRole('heading', { name: textes.title, level: 1 })
const sujets = () => screen.getByRole('navigation', { name: textes.title })
// Deux listes dans la navigation : les six cartes, puis les trois lignes (§ 4).
const cartes = () => within(within(sujets()).getAllByRole('list')[0]!).getAllByRole('link')
const lignes = () => within(within(sujets()).getAllByRole('list')[1]!).getAllByRole('link')

describe('/reglages : les réglages et leurs cartes', () => {
  it('montre la personne, son foyer et ses deux avatars, la bulle, les six cartes dans l’ordre du § 4 et les trois lignes', async () => {
    api()
    const { container } = monte()
    await titre()
    await waitFor(() => expect(document.title).toBe(navigation.titreReglages))
    expect(screen.getByText('Sam', { selector: 'p' })).toBeInTheDocument()
    expect(screen.getByText('Sam et Léa', { selector: 'span' })).toBeInTheDocument()
    expect(screen.getAllByRole('img', { name: 'Sam' })).toHaveLength(2)
    expect(screen.getByRole('img', { name: 'Léa' })).toBeInTheDocument()
    expect(screen.getByText(textes.bubble.strong).closest('.bulle')).toHaveTextContent(`${textes.bubble.strong} ${textes.bubble.after}`)
    // Le retour mène à l'accueil sans passer par son ancienne adresse, qui ne fait que rediriger.
    expect(screen.getByRole('link', { name: textes.back })).toHaveAttribute('href', '/')

    // Chaque carte dit son état en une ligne (R1) ; « Popote et moi » n'en a pas tant que l'API ne compte rien.
    await waitFor(() => expect(cartes()[0]).toHaveTextContent('2 400 kcal · 160 g'))
    expect(cartes().map((carte) => [carte.textContent, carte.getAttribute('href')])).toEqual([
      [`${textes.cards.goals} 2\u202f400\u00a0kcal · 160\u00a0g`, '/reglages/objectifs'],
      [`${textes.cards.notifications} Sur cet appareil`, '/reglages/notifications'],
      [`${textes.cards.kitchen} Four, plaques · skyr`, '/reglages/cuisine'],
      [`${textes.cards.household} Vous êtes deux`, '/reglages/foyer'],
      [textes.cards.popote, '/reglages/popote'],
      [`${textes.cards.help} Tout va bien`, '/reglages/aide'],
    ])
    expect(lignes().map((ligne) => [ligne.textContent, ligne.getAttribute('href')])).toEqual([
      [textes.lines.account, '/compte'],
      [textes.lines.data, '/reglages/donnees'],
      [textes.lines.about, '/reglages/a-propos'],
    ])
    await verifieAxe(container)
  })

  it('Popote se repose : la bulle dit seulement « Tout se règle ici. », sans inviter à le lui dire', async () => {
    api({ popote: 'rest' })
    monte()
    await titre()
    const bulle = screen.getByText(textes.bubble.strong).closest('.bulle')!
    await waitFor(() => expect(bulle).not.toHaveTextContent(textes.bubble.after))
    expect(bulle.textContent?.trim()).toBe(textes.bubble.strong)
  })

  it('montre le nom choisi dans « Notre foyer » et la couleur de chacun, la sienne jusque dans le grand avatar (R6)', async () => {
    // `name` garde le dernier nom choisi même effacé : seul `custom_name` se montre.
    api({ foyer: foyerLu({ ...FOYER, name: 'Ancien nom', custom_name: 'Les Popotes', members: [{ ...MOI, color_slot: 3 }, { ...LEA, color_slot: 6 }] }) })
    monte()
    await titre()
    expect(screen.getByText('Les Popotes')).toBeInTheDocument()
    expect(screen.queryByText('Ancien nom', { exact: false })).toBeNull()
    for (const avatar of screen.getAllByRole('img', { name: 'Sam' })) expect(avatar).toHaveClass('avatar--ciel')
    expect(screen.getByRole('img', { name: 'Léa' })).toHaveClass('avatar--lilas')
  })

  it('affiche le nom du foyer et les prénoms comme du texte, jamais comme du HTML', async () => {
    api({ foyer: foyerLu({ ...FOYER, custom_name: '<b>Chez nous</b>', members: [MOI, { ...LEA, first_name: '<i>Léa</i>' }] }) })
    const { container } = monte()
    await titre()
    expect(screen.getByText('<b>Chez nous</b>')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: '<i>Léa</i>' })).toBeInTheDocument()
    expect(container.querySelector('#contenu b, #contenu i')).toBeNull()
  })

  it('un foyer d’une personne : un seul avatar à côté de son nom', async () => {
    api({ foyer: foyerLu({ ...FOYER, members: [MOI] }) })
    monte()
    await titre()
    expect(screen.getAllByRole('img', { name: 'Sam' })).toHaveLength(2)
    expect(screen.queryByRole('img', { name: 'Léa' })).toBeNull()
  })

  it('le foyer illisible : l’écran d’erreur de la route, jamais un en-tête ou des cartes inventés', async () => {
    api({ foyer: () => HttpResponse.json({ title: 'x' }, { status: 503, headers: PROBLEME }) })
    monte()
    expect(await screen.findByRole('heading', { name: etats.erreurTitre })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: textes.title })).toBeNull()
  })

  it('au clavier : l’évitement, le retour, puis les six cartes, puis les trois lignes, dans l’ordre', async () => {
    api()
    const user = userEvent.setup()
    monte()
    await titre()
    const attendus = [screen.getByRole('link', { name: navigation.allerAuContenu }), screen.getByRole('link', { name: textes.back }), ...cartes(), ...lignes()]
    for (const attendu of attendus) {
      await user.tab()
      expect(attendu).toHaveFocus()
    }
  })
})

describe('/reglages : la ligne d’état et les points des cartes (§ 4, R1)', () => {
  const carte = (nom: string) => cartes().find((lien) => lien.textContent?.startsWith(nom))!
  const point = (lien: HTMLElement) => lien.querySelector('.carte-reglage-point')

  it('une carte « À régler » porte un point jaune ; « Aide et bugs » dit les deux choses et porte un point vert tant qu’un bug réparé n’est pas vu', async () => {
    api({
      etat: {
        ...ETAT,
        cards: {
          ...CARTES,
          goals: { state: 'to_set', energy_kcal: null, protein_g: null, pending: null },
          kitchen: { state: 'to_set', appliances: [], supplement: null },
          help: { open_reports: 1, fixed_unseen: 1 },
        },
        dots: { to_set: ['goals', 'kitchen'], green: ['help'] },
      },
    })
    const { container } = monte()
    await titre()
    await waitFor(() => expect(carte(textes.cards.help)).toHaveTextContent('1 signalement en cours ; 1 bug réparé'))
    expect(carte(textes.cards.goals)).toHaveTextContent(`${textes.cards.goals} À régler`)
    expect(carte(textes.cards.kitchen)).toHaveTextContent(`${textes.cards.kitchen} À régler`)
    expect(point(carte(textes.cards.goals))).toHaveClass('carte-reglage-point--jaune')
    expect(point(carte(textes.cards.kitchen))).toHaveClass('carte-reglage-point--jaune')
    expect(point(carte(textes.cards.help))).toHaveClass('carte-reglage-point--vert')
    for (const nom of [textes.cards.notifications, textes.cards.household, textes.cards.popote]) expect(point(carte(nom))).toBeNull()
    await verifieAxe(container)
  })

  it('un changement d’objectifs en attente se dit « dès demain », jamais avec les seules valeurs', async () => {
    api({ etat: { ...ETAT, cards: { ...CARTES, goals: { state: 'set', energy_kcal: 2200, protein_g: 160, pending: { effective_from: '2026-11-21' } } } } })
    monte()
    await titre()
    await waitFor(() => expect(carte(textes.cards.goals)).toHaveTextContent(`${textes.cards.goals} 2 200 kcal · 160 g dès demain`))
  })

  it('le nom d’un complément se lit comme du texte, jamais comme du HTML', async () => {
    api({ etat: { ...ETAT, cards: { ...CARTES, kitchen: { state: 'set', appliances: ['four'], supplement: { name: '<b>Whey</b>' } } } } })
    const { container } = monte()
    await titre()
    await waitFor(() => expect(carte(textes.cards.kitchen)).toHaveTextContent('Four · <b>Whey</b>'))
    expect(container.querySelector('#contenu b')).toBeNull()
  })

  it('l’état illisible : les six cartes sans ligne ni point, jamais une ligne inventée ni l’écran d’erreur', async () => {
    let lectures = 0
    api()
    serveur.use(
      http.get(`${API}/me/settings`, () => {
        lectures += 1
        return HttpResponse.json({ title: 'x' }, { status: 500, headers: PROBLEME })
      }),
    )
    const { container } = monte()
    await titre()
    await waitFor(() => expect(lectures).toBeGreaterThan(0))
    expect(cartes().map((lien) => lien.textContent)).toEqual(Object.values(textes.cards))
    expect(container.querySelector('.carte-reglage-point, .carte-reglage-etat')).toBeNull()
    expect(screen.queryByRole('heading', { name: etats.erreurTitre })).toBeNull()
  })

  it('hors des réglages, l’état est oublié : au retour, la ligne d’avant ne se montre pas le temps de la relecture', async () => {
    api()
    serveur.use(
      http.get(`${API}/me/sessions`, () => HttpResponse.json({ items: [], next_cursor: null })),
      http.get(`${API}/me/passkeys`, () => HttpResponse.json({ items: [], next_cursor: null })),
    )
    const { routeur } = monte()
    await titre()
    await waitFor(() => expect(carte(textes.cards.goals)).toHaveTextContent('2 400 kcal · 160 g'))
    await act(() => routeur.navigate({ to: '/compte' }))
    await waitFor(() => expect(screen.queryByRole('link', { name: new RegExp(textes.cards.goals) })).not.toBeInTheDocument())

    let rend!: () => void
    const relue = new Promise<void>((resolve) => (rend = resolve))
    const enAttente = { ...ETAT, cards: { ...CARTES, goals: { state: 'set', energy_kcal: 2200, protein_g: 160, pending: { effective_from: '2026-11-21' } } } }
    serveur.use(
      http.get(`${API}/me/settings`, async () => {
        await relue
        return HttpResponse.json(enAttente)
      }),
    )
    await act(() => routeur.navigate({ to: '/reglages' }))
    await titre()
    expect(carte(textes.cards.goals).textContent).toBe(textes.cards.goals)
    rend()
    await waitFor(() => expect(carte(textes.cards.goals)).toHaveTextContent('2 200 kcal · 160 g dès demain'))
  })

  it('la colonne des sujets, à côté d’un sujet ouvert, dit aussi l’état ; une écriture réussie le relit', async () => {
    let etat: object = { ...ETAT, cards: { ...CARTES, goals: { state: 'to_set', energy_kcal: null, protein_g: null, pending: null } }, dots: { to_set: ['goals'], green: [] } }
    api()
    serveur.use(
      http.get(`${API}/me/goals`, () => HttpResponse.json(OBJECTIFS)),
      http.get(`${API}/me/settings`, () => HttpResponse.json(etat)),
      http.post(`${API}/me/goal-changes`, () => {
        etat = { ...ETAT, cards: { ...CARTES, goals: { state: 'set', energy_kcal: 2000, protein_g: 100, pending: null } } }
        return HttpResponse.json({ outcome: 'done', effective_from: '2026-11-20', patch: { cards: {}, server_now: '2026-11-20T08:00:00Z' } }, { status: 201 })
      }),
    )
    const user = userEvent.setup()
    monte('/reglages/objectifs')
    await screen.findByRole('heading', { name: textes.cards.goals, level: 1 })
    const objectifs = () => within(sujets()).getByRole('link', { current: 'page' })
    await waitFor(() => expect(objectifs()).toHaveTextContent(`${textes.cards.goals} À régler`))
    expect(objectifs().querySelector('.carte-reglage-point')).toHaveClass('carte-reglage-point--jaune')

    await user.click(screen.getByRole('button', { name: textes.goals.save }))
    await user.click(screen.getByRole('button', { name: textes.goals.confirm.yes }))
    await waitFor(() => expect(objectifs()).toHaveTextContent(`${textes.cards.goals} 2 000 kcal · 100 g`))
    expect(objectifs().querySelector('.carte-reglage-point')).toBeNull()
  })
})

describe('/reglages sans foyer (spec § 3)', () => {
  it('reste ouverte : la personne sans ligne de foyer ; seules les cartes « Notifications » et « Aide et bugs », et les trois lignes', async () => {
    const lus = api({ moi: SAM_SANS_FOYER, etat: ETAT_SANS_FOYER })
    const { routeur, container } = monte()
    await titre()
    expect(routeur.state.location.pathname).toBe('/reglages')
    expect(screen.queryByText('Sam et Léa')).toBeNull()
    await waitFor(() => expect(cartes()[0]).toHaveTextContent('Sur cet appareil'))
    expect(cartes().map((carte) => [carte.textContent, carte.getAttribute('href')])).toEqual([
      [`${textes.cards.notifications} Sur cet appareil`, '/reglages/notifications'],
      [`${textes.cards.help} Tout va bien`, '/reglages/aide'],
    ])
    expect(lignes()).toHaveLength(3)
    // Le foyer n'est pas demandé : il répondrait `403 aucun_foyer`, qui mène à `/sans-foyer`.
    expect(lus).toEqual([])
    await verifieAxe(container)
  })

  it('la bulle n’invite pas à parler à Popote, injoignable sans foyer, et sa limite n’est pas lue', async () => {
    api({ moi: SAM_SANS_FOYER, etat: ETAT_SANS_FOYER })
    let limitesLues = 0
    serveur.use(
      http.get(`${API}/assistant/limite`, () => {
        limitesLues += 1
        return HttpResponse.json({ title: 'x', code: 'aucun_foyer' }, { status: 403, headers: { 'Content-Type': 'application/problem+json' } })
      }),
    )
    monte()
    await titre()
    await waitFor(() => expect(cartes()[0]).toHaveTextContent('Sur cet appareil'))
    expect(screen.getByText(textes.bubble.strong).closest('.bulle')?.textContent?.trim()).toBe(textes.bubble.strong)
    expect(limitesLues).toBe(0)
  })

  it.each(['/reglages/donnees', '/reglages/aide', '/reglages/a-propos'])('%s s’ouvre, sans renvoi vers « /sans-foyer » ni lecture du foyer', async (adresse) => {
    const lus = api({ moi: SAM_SANS_FOYER })
    const { routeur } = monte(adresse)
    await screen.findByRole('link', { name: textes.back })
    expect(routeur.state.location.pathname).toBe(adresse)
    expect(within(sujets()).getAllByRole('link').map((lien) => lien.getAttribute('href'))).not.toContain('/reglages/objectifs')
    expect(lus).toEqual([])
  })

  it.each(['/reglages/objectifs', '/reglages/cuisine', '/reglages/cuisine/retenu', '/reglages/foyer', '/reglages/popote'])('%s mène à « /sans-foyer »', async (adresse) => {
    api({ moi: SAM_SANS_FOYER })
    const { routeur } = monte(adresse)
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/sans-foyer'))
  })
})

describe('les sujets des réglages (§ 3)', () => {
  it.each([
    ['/reglages/objectifs', textes.cards.goals, navigation.titreObjectifs],
    ['/reglages/cuisine', textes.cards.kitchen, navigation.titreCuisine],
    ['/reglages/foyer', textes.cards.household, navigation.titreReglagesFoyer],
    ['/reglages/popote', textes.cards.popote, navigation.titrePopote],
    ['/reglages/aide', textes.cards.help, navigation.titreAide],
    ['/reglages/donnees', textes.lines.data, navigation.titreDonnees],
    ['/reglages/a-propos', textes.lines.about, navigation.titreAPropos],
  ])('%s : son titre, son retour aux réglages et la liste des sujets, le sien marqué', async (adresse, nom, titreDeLaPage) => {
    api()
    // Ce que lit « Mes objectifs » ; les autres sujets ne le demandent pas.
    serveur.use(http.get(`${API}/me/goals`, () => HttpResponse.json(OBJECTIFS)))
    const user = userEvent.setup()
    const { routeur, container } = monte(adresse)
    expect(await screen.findByRole('heading', { name: nom, level: 1 })).toBeInTheDocument()
    await waitFor(() => expect(document.title).toBe(titreDeLaPage))
    expect(within(sujets()).getByRole('link', { current: 'page' })).toHaveTextContent(nom)
    expect(screen.getByRole('link', { name: textes.back })).not.toHaveAttribute('aria-current')
    await verifieAxe(container)
    await user.click(screen.getByRole('link', { name: textes.back }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/reglages'))
  })

  it('« Notifications » garde son écran, avec le retour aux réglages et la liste des sujets', async () => {
    api()
    serveur.use(
      http.get(`${API}/push-config`, () => HttpResponse.json({ enabled: false, public_key: null })),
      http.get(`${API}/me/push-subscriptions`, () => HttpResponse.json({ items: [], next_cursor: null })),
      http.get(`${API}/me/push-settings`, () => HttpResponse.json({ items: [] })),
    )
    monte('/reglages/notifications')
    expect(await screen.findByRole('link', { name: textes.back })).toHaveAttribute('href', '/reglages')
    expect(within(sujets()).getByRole('link', { current: 'page' })).toHaveTextContent(textes.cards.notifications)
  })
})
