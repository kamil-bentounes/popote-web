import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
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

/** L'API des réglages ; le relevé garde chaque lecture du foyer, pour dire ce que l'écran n'a PAS demandé. */
function api({ moi = SAM as object, foyer = (() => HttpResponse.json(FOYER)) as () => Response } = {}) {
  const lus: string[] = []
  serveur.use(
    http.get(`${API}/me`, () => HttpResponse.json(moi)),
    // La carte « Aide et bugs » lit « Mes signalements » : son point vert.
    http.get(`${API}/me/bug-reports`, () => HttpResponse.json({ items: [], next_cursor: null })),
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
    expect(screen.getByText(textes.household('Sam et Léa'))).toBeInTheDocument()
    expect(screen.getAllByRole('img', { name: 'Sam' })).toHaveLength(2)
    expect(screen.getByRole('img', { name: 'Léa' })).toBeInTheDocument()
    expect(screen.getByText(textes.bubble.strong).closest('.bulle')).toHaveTextContent(`${textes.bubble.strong} ${textes.bubble.after}`)

    expect(cartes().map((carte) => [carte.textContent, carte.getAttribute('href')])).toEqual([
      [textes.cards.goals, '/reglages/objectifs'],
      [textes.cards.notifications, '/reglages/notifications'],
      [textes.cards.kitchen, '/reglages/cuisine'],
      [textes.cards.household, '/reglages/foyer'],
      [textes.cards.popote, '/reglages/popote'],
      [textes.cards.help, '/reglages/aide'],
    ])
    expect(lignes().map((ligne) => [ligne.textContent, ligne.getAttribute('href')])).toEqual([
      [textes.lines.account, '/compte'],
      [textes.lines.data, '/reglages/donnees'],
      [textes.lines.about, '/reglages/a-propos'],
    ])
    await verifieAxe(container)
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

describe('/reglages sans foyer (spec § 3)', () => {
  it('reste ouverte : la personne sans ligne de foyer ; seules les cartes « Notifications » et « Aide et bugs », et les trois lignes', async () => {
    const lus = api({ moi: SAM_SANS_FOYER })
    const { routeur, container } = monte()
    await titre()
    expect(routeur.state.location.pathname).toBe('/reglages')
    expect(screen.queryByText(textes.household(''), { exact: false })).toBeNull()
    expect(cartes().map((carte) => carte.getAttribute('href'))).toEqual(['/reglages/notifications', '/reglages/aide'])
    expect(lignes()).toHaveLength(3)
    // Le foyer n'est pas demandé : il répondrait `403 aucun_foyer`, qui mène à `/sans-foyer`.
    expect(lus).toEqual([])
    await verifieAxe(container)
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
