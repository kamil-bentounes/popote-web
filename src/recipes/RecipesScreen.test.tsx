import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { RecipeItem } from '../api/ressources/recipes'
import { creeRouteur } from '../router'
import { verifieAxe } from '../test/axe'
import { MotionProvider } from '../ui/MotionProvider'

// La liste des recettes sur le VRAI arbre de routes et le vrai client : seule l'API est simulée, par une fausse API qui pagine par
// curseur comme la vraie et note chaque lecture.
const API = 'http://localhost:3000/api/v1'
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }

// Popote répond ; `resting()` la met au repos (P9).
const AVAILABLE = { available: true, mode: 'normal', cause: null, back_at: null, remaining_day_pct: null, remaining_month_pct: null, day_back_at: null, month_back_at: null, warn_below_pct: null }
const resting = () => serveur.use(http.get(`${API}/assistant/limite`, () => HttpResponse.json({ ...AVAILABLE, available: false, mode: 'rest' })))

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  onlineManager.setOnline(true)
  serveur.use(
    http.get(`${API}/me`, () => HttpResponse.json(SAM)),
    http.get(`${API}/assistant/limite`, () => HttpResponse.json(AVAILABLE)),
  )
})
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const recipe = (rank: number, overrides: Partial<RecipeItem> = {}): RecipeItem => ({
  id: `00000000-0000-4000-8000-${String(rank).padStart(12, '0')}`,
  title: `Recette ${rank}`,
  image_id: null,
  active_min: 15,
  kcal: 480,
  protein_g: 36,
  freezable: null,
  missing_count: null,
  provenance: 'catalogue',
  ...overrides,
})

const CATALOGUE = Array.from({ length: 23 }, (_, index) => recipe(index + 1))

interface Read {
  q: string | null
  filters: string[]
  cursor: string | null
}

/** Dix recettes par page ; le curseur est le rang de la dernière rendue, comme l'API rend la position de la dernière vue. */
function fakeApi(recipes: readonly RecipeItem[] = CATALOGUE) {
  const reads: Read[] = []
  serveur.use(
    http.get(`${API}/recipes`, ({ request }) => {
      const url = new URL(request.url)
      const read = { q: url.searchParams.get('q'), filters: url.searchParams.getAll('filters'), cursor: url.searchParams.get('cursor') }
      reads.push(read)
      const start = read.cursor === null ? 0 : Number(read.cursor)
      const items = recipes.slice(start, start + 10)
      return HttpResponse.json({ items, next_cursor: start + 10 < recipes.length ? String(start + 10) : null })
    }),
  )
  return reads
}

/** La lecture suivante de la liste tombe sur une API indisponible ; celles d'après repassent par `fakeApi`. */
const nextReadFails = () =>
  serveur.use(
    http.get(
      `${API}/recipes`,
      () =>
        HttpResponse.json(
          { type: 'https://notre-popote.fr/problemes/service_indisponible', title: 'x', status: 503, code: 'service_indisponible' },
          { status: 503, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      { once: true },
    ),
  )

function mount(address = '/recettes') {
  // La fraîcheur de l'appli (30 s) : la lecture lancée par la route sert l'écran sans être refaite.
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [address] }) })
  const rendu = render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  return { routeur, user: userEvent.setup(), ...rendu }
}

const list = () => screen.getByRole('list', { name: 'Les recettes' })
const tiles = () => within(list()).getAllByRole('listitem')
const filter = (name: string) => screen.getByRole('button', { name })
const said = () => document.querySelector('p.bulle[role="status"]')

async function opens(address?: string) {
  const mounted = mount(address)
  await waitFor(() => expect(tiles()).toHaveLength(10))
  return mounted
}

describe('La liste des recettes (/recettes)', () => {
  it('montre dix vignettes : le titre, le temps pour toi et l’énergie d’une part ; rien de ce qu’on ne sait pas', async () => {
    const reads = fakeApi([
      recipe(1, { title: 'Curry de poulet', active_min: 70, kcal: 540 }),
      recipe(2, { active_min: null, kcal: null }),
      ...CATALOGUE.slice(2),
    ])
    await opens()
    expect(screen.getByRole('heading', { level: 1, name: 'Les recettes' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Retour à Cuisiner' }).getAttribute('href')).toBe('/cuisiner')
    const curry = tiles()[0]!
    expect(within(curry).getByRole('heading', { name: 'Curry de poulet' })).toBeInTheDocument()
    expect(within(curry).getByText('1 h 10 pour toi')).toBeInTheDocument()
    expect(within(curry).getByText('540 kcal')).toBeInTheDocument()
    expect(within(tiles()[1]!).queryByText(/pour toi|kcal/)).not.toBeInTheDocument()
    expect(reads).toEqual([{ q: null, filters: [], cursor: null }])
  })

  it('« Voir la suite » lit la page d’après par son curseur, l’ajoute sous la première, puis disparaît à la fin', async () => {
    const reads = fakeApi()
    const { user } = await opens()
    await user.click(screen.getByRole('button', { name: 'Voir la suite' }))
    await waitFor(() => expect(tiles()).toHaveLength(20))
    expect(reads.at(-1)).toEqual({ q: null, filters: [], cursor: '10' })
    expect(within(tiles()[10]!).getByRole('heading')).toHaveTextContent('Recette 11')
    await user.click(screen.getByRole('button', { name: 'Voir la suite' }))
    await waitFor(() => expect(tiles()).toHaveLength(23))
    expect(screen.queryByRole('button', { name: 'Voir la suite' })).not.toBeInTheDocument()
  })

  it('au clavier, « Voir la suite » porte le focus sur la première vignette ajoutée, même quand le bouton disparaît', async () => {
    fakeApi()
    const { user } = await opens()
    screen.getByRole('button', { name: 'Voir la suite' }).focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(within(tiles()[10]!).getByRole('link', { name: 'Recette 11' })).toHaveFocus())

    screen.getByRole('button', { name: 'Voir la suite' }).focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(within(tiles()[20]!).getByRole('link', { name: 'Recette 21' })).toHaveFocus())
    expect(screen.queryByRole('button', { name: 'Voir la suite' })).not.toBeInTheDocument()
  })

  it('une suite qui ne se lit pas ne vole pas le focus à la liste d’une autre recherche', async () => {
    fakeApi()
    const { user } = await opens()
    await user.click(screen.getByRole('button', { name: 'Voir la suite' }))
    await waitFor(() => expect(tiles()).toHaveLength(20))
    await user.click(filter('Rapide'))
    await waitFor(() => expect(tiles()).toHaveLength(10))
    nextReadFails()
    await user.click(screen.getByRole('button', { name: 'Voir la suite' }))
    await screen.findByText('Popote est momentanément indisponible.')

    // Sans filtre, la liste déjà lue revient en entier : vingt vignettes, mais ce n'est pas la suite attendue.
    await user.click(filter('Rapide'))
    await waitFor(() => expect(tiles()).toHaveLength(20))
    expect(filter('Rapide')).toHaveFocus()
  })

  it('deux filtres se cumulent, et changer un filtre ramène à la première page', async () => {
    const reads = fakeApi()
    const { user, routeur } = await opens()
    await user.click(screen.getByRole('button', { name: 'Voir la suite' }))
    await waitFor(() => expect(tiles()).toHaveLength(20))

    await user.click(filter('Protéiné'))
    await user.click(filter('Rapide'))
    await waitFor(() => expect(reads.at(-1)).toEqual({ q: null, filters: ['quick', 'protein'], cursor: null }))
    await waitFor(() => expect(tiles()).toHaveLength(10))
    expect(filter('Rapide')).toHaveAttribute('aria-pressed', 'true')
    expect(filter('Protéiné')).toHaveAttribute('aria-pressed', 'true')
    expect(filter('Se congèle')).toHaveAttribute('aria-pressed', 'false')
    expect(routeur.state.location.search).toEqual({ filters: ['quick', 'protein'] })

    await user.click(filter('Se congèle'))
    await waitFor(() => expect(reads.at(-1)).toEqual({ q: null, filters: ['quick', 'protein', 'freezable'], cursor: null }))
  })

  it('« Tout effacer » n’apparaît qu’avec un filtre posé, et les retire tous', async () => {
    fakeApi()
    const { user, routeur } = await opens()
    expect(screen.queryByRole('button', { name: 'Tout effacer' })).not.toBeInTheDocument()
    await user.click(filter('On aime'))
    await user.click(filter('Mes recettes'))
    await waitFor(() => expect(routeur.state.location.search).toEqual({ filters: ['liked', 'mine'] }))
    await user.click(screen.getByRole('button', { name: 'Tout effacer' }))
    await waitFor(() => expect(routeur.state.location.search).toEqual({}))
    expect(filter('On aime')).toHaveAttribute('aria-pressed', 'false')
    expect(filter('Mes recettes')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('button', { name: 'Tout effacer' })).not.toBeInTheDocument()
  })

  it('au clavier, « Tout effacer » rend le focus au premier filtre : le bouton disparaît sous lui', async () => {
    fakeApi()
    const { user, routeur } = await opens()
    await user.click(filter('On aime'))
    screen.getByRole('button', { name: 'Tout effacer' }).focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(routeur.state.location.search).toEqual({}))
    expect(filter('Rapide')).toHaveFocus()
  })

  it('hors ligne, une recherche dit qu’elle attend le réseau au lieu de montrer la liste d’avant, puis part à son retour', async () => {
    const reads = fakeApi()
    const { user } = await opens()
    act(() => onlineManager.setOnline(false))
    await user.type(screen.getByRole('searchbox', { name: 'Cherche une recette, un ingrédient' }), 'poulet')

    expect(await screen.findByText('Je lirai les recettes quand le réseau revient.')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Les recettes' })).not.toBeInTheDocument()
    act(() => onlineManager.setOnline(true))
    await waitFor(() => expect(reads.at(-1)).toEqual({ q: 'poulet', filters: [], cursor: null }))
    await waitFor(() => expect(tiles()).toHaveLength(10))
    expect(screen.queryByText('Je lirai les recettes quand le réseau revient.')).not.toBeInTheDocument()
  })

  it('la recherche part une fois la frappe finie, telle que tapée (sans accent), et ramène à la première page', async () => {
    const reads = fakeApi()
    const { user, routeur } = await opens()
    await user.click(screen.getByRole('button', { name: 'Voir la suite' }))
    await waitFor(() => expect(tiles()).toHaveLength(20))
    await user.type(screen.getByRole('searchbox', { name: 'Cherche une recette, un ingrédient' }), 'epinards ricotta')
    await waitFor(() => expect(reads.at(-1)).toEqual({ q: 'epinards ricotta', filters: [], cursor: null }))
    await waitFor(() => expect(tiles()).toHaveLength(10))
    // Une lecture pour la liste, une pour sa page suivante, une pour la recherche : aucune par lettre tapée.
    expect(reads).toHaveLength(3)
    expect(routeur.state.location.search).toEqual({ q: 'epinards ricotta' })
  })

  it('l’adresse rend la recherche et les filtres d’avant (le retour d’une fiche), sans ce qu’elle ne connaît pas', async () => {
    const reads = fakeApi()
    await opens(`/recettes?q=curry&filters=${encodeURIComponent(JSON.stringify(['liked', 'cheap']))}`)
    expect(reads).toEqual([{ q: 'curry', filters: ['liked'], cursor: null }])
    expect(screen.getByRole('searchbox', { name: 'Cherche une recette, un ingrédient' })).toHaveValue('curry')
    expect(filter('On aime')).toHaveAttribute('aria-pressed', 'true')
  })

  it('une adresse dont les paramètres n’ont pas la bonne forme ouvre la liste entière', async () => {
    const reads = fakeApi()
    const { routeur } = await opens('/recettes?q=42&filters=%22quick%22')
    expect(reads).toEqual([{ q: null, filters: [], cursor: null }])
    expect(screen.getByRole('searchbox', { name: 'Cherche une recette, un ingrédient' })).toHaveValue('')
    expect(routeur.state.location.search).toEqual({})
  })

  it('« Avec mon frigo » : chaque vignette dit ce qui manque', async () => {
    fakeApi([recipe(1, { missing_count: 2 }), recipe(2, { missing_count: 1 }), recipe(3, { missing_count: 0 }), ...CATALOGUE.slice(3, 10)])
    await opens('/recettes?filters=%5B%22with_fridge%22%5D')
    expect(within(tiles()[0]!).getByText('il manque 2 ingrédients')).toBeInTheDocument()
    expect(within(tiles()[1]!).getByText('il manque 1 ingrédient')).toBeInTheDocument()
    expect(within(tiles()[2]!).getByText('tout est là')).toBeInTheDocument()
  })

  it('rien ne correspond aux filtres : Popote le dit, dans sa bulle annoncée', async () => {
    fakeApi([])
    mount('/recettes?q=zzz&filters=%5B%22quick%22%5D')
    const strong = await screen.findByText('Rien ne correspond.')
    expect(strong.tagName).toBe('STRONG')
    const bubble = strong.parentElement!
    expect(bubble).toHaveRole('status')
    expect(bubble).toHaveTextContent('Rien ne correspond. Enlève un filtre, ou demande-moi d’inventer.')
    expect(screen.queryByRole('list', { name: 'Les recettes' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Inventer une recette' })).toHaveAttribute('href', '/recettes/inventer')
  })

  it('une recherche sans filtre qui ne trouve rien ne demande pas d’enlever un filtre', async () => {
    fakeApi([])
    mount('/recettes?q=zzz')
    const strong = await screen.findByText('Rien ne correspond.')
    expect(strong.parentElement).toHaveTextContent('Rien ne correspond. Cherche autrement, ou demande-moi d’inventer.')
    expect(screen.getByRole('link', { name: 'Inventer une recette' })).toHaveAttribute('href', '/recettes/inventer')
  })

  it('sans aucune recette : Popote invite à ajouter la première ou à l’inventer, et le bas de l’écran y mène', async () => {
    fakeApi([])
    const { container } = mount()
    const strong = await screen.findByText('Pas encore de recette.')
    expect(strong.parentElement).toHaveRole('status')
    expect(strong.parentElement).toHaveTextContent('Pas encore de recette. Ajoute la première, ou demande-moi d’en inventer une.')
    expect(screen.queryByText(/Enlève un filtre/)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ajouter une recette' })).toHaveAttribute('href', '/recettes/ajouter')
    expect(screen.getByRole('link', { name: 'Inventer une recette' })).toHaveAttribute('href', '/recettes/inventer')
    expect(await verifieAxe(container)).toEqual([])
  })

  it('Popote au repos : une liste vide ne propose plus d’inventer, ni dans la bulle ni en bas de l’écran', async () => {
    resting()
    fakeApi([])
    mount('/recettes?filters=%5B%22quick%22%5D')
    await waitFor(() => expect(said()).toHaveTextContent('Rien ne correspond. Enlève un filtre.'))
    expect(screen.queryByRole('link', { name: 'Inventer une recette' })).not.toBeInTheDocument()
  })

  it('Popote au repos, sans aucune recette : elle invite seulement à ajouter la première', async () => {
    resting()
    fakeApi([])
    mount()
    await waitFor(() => expect(said()).toHaveTextContent('Pas encore de recette. Ajoute la première.'))
    expect(screen.getByRole('link', { name: 'Ajouter une recette' })).toHaveAttribute('href', '/recettes/ajouter')
    expect(screen.queryByRole('link', { name: 'Inventer une recette' })).not.toBeInTheDocument()
  })

  it('« Inventer une recette » d’une liste vide : le retour revient à la liste, ses filtres et sa recherche compris', async () => {
    fakeApi([])
    const { user, routeur } = mount('/recettes?q=zzz&filters=%5B%22quick%22%5D')
    await user.click(await screen.findByRole('link', { name: 'Inventer une recette' }))
    await screen.findByRole('heading', { level: 1, name: 'Inventer une recette' })

    await user.click(screen.getByRole('link', { name: 'Retour aux recettes' }))

    await waitFor(() => expect(routeur.state.location.pathname).toBe('/recettes'))
    expect(routeur.state.location.search).toEqual({ q: 'zzz', filters: ['quick'] })
    expect(await screen.findByText('Rien ne correspond.')).toBeInTheDocument()
  })

  it('avec des recettes, le bas de l’écran ne propose ni d’ajouter ni d’inventer', async () => {
    fakeApi()
    await opens()
    expect(screen.queryByRole('link', { name: 'Ajouter une recette' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Inventer une recette' })).not.toBeInTheDocument()
  })

  it('la photo d’une recette vient du relais des images ; une photo qui ne charge pas laisse place au carré de couleur', async () => {
    const imageId = '00000000-0000-4000-8000-00000000aaaa'
    fakeApi([recipe(1, { title: 'Gratin de chou-fleur', image_id: imageId }), ...CATALOGUE.slice(1, 10)])
    const { container } = await opens()
    const photo = tiles()[0]!.querySelector('img')!
    expect(photo).toHaveAttribute('src', `/api/v1/images/${imageId}`)
    expect(photo).toHaveAttribute('alt', '')
    expect(tiles()[0]!.querySelector('[data-recipe-initial]')).toBeNull()
    fireEvent.error(photo)
    const square = tiles()[0]!.querySelector('[data-recipe-initial]')!
    expect(square).toHaveTextContent('G')
    expect(square).toHaveAttribute('aria-hidden', 'true')
    expect(tiles()[0]!.querySelector('img')).toBeNull()
    expect(await verifieAxe(container)).toEqual([])
  })

  it('une recette sans photo montre le carré à son initiale ; sans titre, « Sans titre » et un carré vide', async () => {
    fakeApi([recipe(1, { title: 'écrasé de patates' }), recipe(2, { title: null }), ...CATALOGUE.slice(2, 10)])
    await opens()
    expect(tiles()[0]!.querySelector('[data-recipe-initial]')).toHaveTextContent('É')
    expect(within(tiles()[1]!).getByRole('heading')).toHaveTextContent('Sans titre')
    expect(tiles()[1]!.querySelector('[data-recipe-initial]')).toHaveTextContent('')
  })

  it('l’initiale est la première lettre du titre, pas le guillemet ni le signe qui l’ouvre ; un titre sans lettre ni chiffre laisse le carré vide', async () => {
    fakeApi([recipe(1, { title: '« Prunetella » (tartinade aux pruneaux)' }), recipe(2, { title: '… ?' }), ...CATALOGUE.slice(2, 10)])
    await opens()
    expect(tiles()[0]!.querySelector('[data-recipe-initial]')).toHaveTextContent(/^P$/)
    expect(tiles()[1]!.querySelector('[data-recipe-initial]')).toHaveTextContent(/^$/)
  })

  it('un titre qui contient du HTML s’affiche tel quel, comme du texte', async () => {
    const title = '<img src=x onerror="alert(1)"><b>Gratin</b>'
    fakeApi([recipe(1, { title }), ...CATALOGUE.slice(1, 10)])
    await opens()
    expect(within(tiles()[0]!).getByRole('heading')).toHaveTextContent(title)
    expect(tiles()[0]!.querySelector('img, b')).toBeNull()
  })

  it('une page suivante qui ne se lit pas garde les dix premières, Popote le dit, et « Voir la suite » réessaie', async () => {
    const reads = fakeApi()
    const { user } = await opens()
    nextReadFails()
    await user.click(screen.getByRole('button', { name: 'Voir la suite' }))
    const bubble = await screen.findByText('Popote est momentanément indisponible.')
    expect(bubble).toHaveRole('status')
    expect(tiles()).toHaveLength(10)
    await user.click(screen.getByRole('button', { name: 'Voir la suite' }))
    await waitFor(() => expect(tiles()).toHaveLength(20))
    expect(bubble).toBeEmptyDOMElement()
    expect(reads.at(-1)?.cursor).toBe('10')
  })

  it('passe axe, filtres posés, et chaque filtre se règle au clavier', async () => {
    fakeApi()
    const { container, user } = await opens()
    filter('Rapide').focus()
    await user.keyboard('{Enter}')
    expect(filter('Rapide')).toHaveAttribute('aria-pressed', 'true')
    await user.tab()
    expect(filter('Protéiné')).toHaveFocus()
    await user.keyboard(' ')
    expect(filter('Protéiné')).toHaveAttribute('aria-pressed', 'true')
    expect(await verifieAxe(container)).toEqual([])
  })
})
