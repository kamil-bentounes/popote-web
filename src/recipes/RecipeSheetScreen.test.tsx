import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReadyDraft } from '../api/ressources/recipe-drafts'
import type { Preference, RecipeItem, RecipeSheet } from '../api/ressources/recipes'
import { creeRouteur } from '../router'
import { verifieAxe } from '../test/axe'
import { expectBackCloses } from '../test/back'
import { fakeCooking, householdRecipe, session, sessionId } from '../test/cooking'
import { plain } from '../test/plain'
import { MotionProvider } from '../ui/MotionProvider'

// La fiche d'une recette sur le VRAI arbre de routes et le vrai client : seule l'API est simulée, par une fausse API qui met la
// recette à l'échelle des parts demandées et note chaque lecture et chaque écriture.
const API = 'http://localhost:3000/api/v1'
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const ID = '00000000-0000-4000-8000-000000000001'

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  onlineManager.setOnline(true)
  serveur.use(http.get(`${API}/me`, () => HttpResponse.json(SAM)))
})
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const amount = (value: number, low = value, high = value) => ({ value, low, high })

const BASQUAISE: RecipeSheet = {
  id: ID,
  title: 'Cuisses de poulet à la basquaise',
  image_id: null,
  provenance: 'added',
  version: 3,
  servings: 4,
  recipe_servings: 4,
  servings_origin: 'written',
  freezable: true,
  preference: { kind: null, version: 0 },
  times: { for_you: 15, in_all: 70 },
  ingredients: [
    {
      rank: 1,
      text: '800 g de cuisses de poulet',
      name: 'cuisses de poulet',
      quantity: 800,
      unit: 'g',
      state: 'recognized',
      food: { id: 'a1', name: 'poulet, cuisse, crue', everyday_name: 'cuisse de poulet' },
    },
    { rank: 2, text: '3 poivrons rouges', name: 'poivrons rouges', quantity: 3, unit: null, state: 'recognized', food: { id: 'a2', name: 'poivron rouge, cru', everyday_name: 'poivron rouge' } },
    { rank: 3, text: 'sel, poivre', name: 'sel, poivre', quantity: null, unit: null, state: 'seasoning', food: null },
  ],
  steps: [
    {
      rank: 1,
      text: 'Coupe les poivrons et les oignons',
      nature: 'hands',
      minutes: 10,
      hands_minutes: null,
      time_origin: 'written',
      appliance_type: null,
      temperature_c: null,
      needs_check: false,
      learned_from: null,
    },
    {
      rank: 2,
      text: 'Fais dorer les cuisses',
      nature: 'watch',
      minutes: 5,
      hands_minutes: null,
      time_origin: 'written',
      appliance_type: 'plaques',
      temperature_c: null,
      needs_check: false,
      learned_from: null,
    },
    {
      rank: 3,
      text: 'Laisse mijoter au four',
      nature: 'alone',
      minutes: 45,
      hands_minutes: null,
      time_origin: 'estimated',
      appliance_type: 'four',
      temperature_c: 180,
      needs_check: false,
      learned_from: null,
    },
  ],
  values: {
    kcal: amount(480),
    protein_g: amount(36),
    fiber_g: amount(4.5),
    carb_g: amount(52),
    fat_g: amount(18),
    salt_g: amount(1.2),
    grams: amount(350),
  },
  values_unknown: null,
}

const problem = (status: number, code: string, extra: object = {}) =>
  HttpResponse.json(
    { code, title: 'Refus', status, detail: '', ...extra },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  )

// Une clé d'idempotence par envoi voulu, entre guillemets (RFC 9651) : l'API l'exige sur un `PUT`.
const KEY = expect.stringMatching(/^"[^"]+"$/) as string

interface Write {
  method: 'PUT' | 'DELETE'
  ifMatch: string | null
  key?: string | null
  body?: unknown
}

/**
 * La recette `start`, mise à l'échelle comme l'API le fait : chaque quantité et chaque durée suivent les parts demandées. La
 * préférence posée avance sa version ; redemander la même rend `200` quelle que soit la version, comme l'API.
 */
function fakeApi(start: RecipeSheet = BASQUAISE) {
  const reads: (string | null)[] = []
  const writes: Write[] = []
  let preference: Preference = start.preference
  serveur.use(
    http.get(`${API}/recipes/${start.id}`, ({ request }) => {
      const asked = new URL(request.url).searchParams.get('servings')
      reads.push(asked)
      if (asked !== null && start.recipe_servings === null) {
        return problem(422, 'recette_sans_parts')
      }
      const servings = asked === null ? start.recipe_servings : Number(asked)
      const factor = servings === null || start.recipe_servings === null ? 1 : servings / start.recipe_servings
      return HttpResponse.json({
        ...start,
        servings,
        preference,
        ingredients: start.ingredients.map((line) => ({ ...line, quantity: line.quantity === null ? null : line.quantity * factor })),
      })
    }),
    http.put(`${API}/recipes/${start.id}/preference`, async ({ request }) => {
      const body = (await request.json()) as { kind: Preference['kind'] }
      writes.push({ method: 'PUT', ifMatch: request.headers.get('If-Match'), key: request.headers.get('Idempotency-Key'), body })
      if (body.kind !== preference.kind) preference = { kind: body.kind, version: preference.version + 1 }
      return HttpResponse.json(preference)
    }),
    http.delete(`${API}/recipes/${start.id}`, ({ request }) => {
      writes.push({ method: 'DELETE', ifMatch: request.headers.get('If-Match') })
      return new HttpResponse(null, { status: 204 })
    }),
  )
  return { reads, writes }
}

function mount(address = `/recettes/${ID}`) {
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
  return { routeur, queryClient, user: userEvent.setup(), ...rendu }
}

const heading = () => screen.getByRole('heading', { level: 1 })

async function opens(address?: string) {
  const mounted = mount(address)
  await screen.findByRole('heading', { level: 1 })
  return mounted
}

const summary = () => within(screen.getByRole('list', { name: 'En bref' })).getAllByRole('listitem')
const ingredients = () => within(screen.getByRole('list', { name: 'Ingrédients' })).getAllByRole('listitem')
const steps = () => within(screen.getByRole('list', { name: 'Étapes' })).getAllByRole('listitem')
const button = (name: string | RegExp) => screen.getByRole('button', { name })
// Le texte tel qu'on le lit : les espaces insécables d'une unité ou d'un millier comptent pour une espace.
const read = (element: Element) => element.textContent?.replace(/\s+/g, ' ')

describe('La fiche d’une recette (/recettes/:id)', () => {
  it('montre le titre, la provenance, les trois tuiles, les valeurs d’une part, les appareils, les ingrédients et les étapes', async () => {
    const { reads } = fakeApi()
    const { container } = await opens()
    expect(heading()).toHaveTextContent('Cuisses de poulet à la basquaise')
    expect(screen.getByText('Ajoutée par vous')).toBeInTheDocument()
    expect(screen.getByText('15 min')).toBeInTheDocument()
    expect(screen.getByText('1 h 10')).toBeInTheDocument()
    expect(summary().map(read)).toEqual(['15 min pour toi', '1 h 10 en tout', 'pour 4 parts'])
    expect(screen.getByText('480 kcal')).toBeInTheDocument()
    expect(screen.getByText('36 g de protéines')).toBeInTheDocument()

    const appliances = within(screen.getByRole('list', { name: 'Appareils' })).getAllByRole('listitem')
    expect(appliances.map(read)).toEqual(['Plaques', 'Four, 180 °C'])

    const [chicken, peppers, seasoning] = ingredients()
    expect(chicken).toHaveTextContent('Poulet, cuisse, crue')
    expect(chicken).toHaveTextContent('800 g de cuisses de poulet')
    expect(within(chicken!).getByText('800 g')).toBeInTheDocument()
    expect(within(peppers!).getByText('3')).toBeInTheDocument()
    expect(seasoning).toHaveTextContent('sel, poivre')
    expect(within(seasoning!).getByText('pas compté')).toBeInTheDocument()

    expect(steps().map((step) => within(step).getByText(/tes gestes|à surveiller|sans toi/).textContent)).toEqual([
      'tes gestes',
      'à surveiller',
      'sans toi',
    ])
    expect(within(steps()[2]!).getByText('45 min')).toBeInTheDocument()
    expect(within(steps()[2]!).getByText('estimé')).toBeInTheDocument()
    expect(reads).toEqual([null])
    await verifieAxe(container)
  })

  it('une étape sans toi qui commence par des gestes les dit avant son attente', async () => {
    const oven = BASQUAISE.steps[2]!
    fakeApi({ ...BASQUAISE, steps: [{ ...oven, text: 'Mets les cuisses au plat et enfourne', hands_minutes: 5 }] })
    await opens()
    const step = steps()[0]!
    const hands = within(step).getByText(/de gestes, puis$/)
    expect(read(hands)).toBe('5 min de gestes, puis')
    expect(hands.compareDocumentPosition(within(step).getByText('sans toi')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(step).getByText('45 min')).toBeInTheDocument()
  })

  it('nomme chaque appareil du catalogue, pas seulement le four et les plaques (verif-monde-cuisine, 17/12)', async () => {
    const [cut, browned, simmered] = BASQUAISE.steps
    fakeApi({
      ...BASQUAISE,
      steps: [
        { ...cut!, appliance_type: 'blender' },
        browned!,
        { ...simmered!, appliance_type: 'micro_ondes', temperature_c: null },
      ],
    })
    await opens()

    const appliances = within(screen.getByRole('list', { name: 'Appareils' })).getAllByRole('listitem')
    expect(appliances.map(read)).toEqual(['Blender', 'Plaques', 'Micro-ondes'])
  })

  it('un appui sur les valeurs déplie les fibres, les glucides et les lipides', async () => {
    fakeApi()
    const { user } = await opens()
    const detail = button('Le détail des valeurs')
    expect(detail).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Glucides')).not.toBeInTheDocument()
    await user.click(detail)
    expect(detail).toHaveAttribute('aria-expanded', 'true')
    const list = screen.getByRole('list', { name: 'Le détail des valeurs' })
    expect(within(list).getAllByRole('listitem').map(read)).toEqual(['Fibres 4,5 g', 'Glucides 52 g', 'Lipides 18 g'])
  })

  it('une énergie estimée d’après des pièces s’écrit en fourchette', async () => {
    fakeApi({ ...BASQUAISE, values: { ...BASQUAISE.values!, kcal: amount(500, 480, 540), protein_g: amount(36, 34.5, 38) } })
    await opens()
    expect(screen.getByText('480 à 540 kcal')).toBeInTheDocument()
    expect(screen.getByText('34,5 à 38 g de protéines')).toBeInTheDocument()
  })

  it('sans valeurs, la fiche dit pourquoi', async () => {
    fakeApi({ ...BASQUAISE, values: null, values_unknown: { reason: 'no_quantity', count: 2 } })
    await opens()
    expect(screen.getByText('Valeurs inconnues :').parentElement).toHaveTextContent('Valeurs inconnues : 2 ingrédients sans quantité')
    expect(screen.queryByText(/kcal/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Le détail des valeurs' })).not.toBeInTheDocument()
  })

  it('une recette qui n’écrit pas ses parts : la raison des valeurs, et ni tuile de parts ni − et +', async () => {
    fakeApi({
      ...BASQUAISE,
      servings: null,
      recipe_servings: null,
      servings_origin: null,
      values: null,
      values_unknown: { reason: 'no_servings', count: 0 },
    })
    await opens()
    expect(screen.getByText('Valeurs inconnues :').parentElement).toHaveTextContent('Valeurs inconnues : la recette n’écrit pas ses parts')
    expect(summary().map(read)).toEqual(['15 min pour toi', '1 h 10 en tout'])
    expect(screen.queryByRole('button', { name: 'Une part de plus' })).not.toBeInTheDocument()
  })

  it('une recette qui n’écrit pas ses étapes le dit, au lieu d’un bloc vide', async () => {
    fakeApi({ ...BASQUAISE, steps: [] })
    const { container } = await opens()
    expect(screen.getByRole('heading', { level: 2, name: 'Étapes' }).parentElement).toHaveTextContent('ÉtapesCette recette n’écrit pas ses étapes.')
    expect(screen.queryByRole('list', { name: 'Étapes' })).not.toBeInTheDocument()
    await verifieAxe(container)
  })

  it('des parts supposées le disent', async () => {
    fakeApi({ ...BASQUAISE, servings_origin: 'assumed' })
    await opens()
    expect(screen.getByText('supposé')).toBeInTheDocument()
  })

  it('sans photo, un carré à l’initiale ; avec une photo, la photo, et le carré si elle ne charge pas', async () => {
    fakeApi()
    const { container, unmount } = await opens()
    expect(container.querySelector('[data-recipe-initial]')).toHaveTextContent('C')
    expect(container.querySelector('img')).toBeNull()
    unmount()

    fakeApi({ ...BASQUAISE, image_id: 'photo-1' })
    const photo = await opens()
    const image = photo.container.querySelector('img')!
    expect(image).toHaveAttribute('src', '/api/v1/images/photo-1')
    expect(image).toHaveAttribute('alt', '')
    fireEvent.error(image)
    expect(photo.container.querySelector('img')).toBeNull()
    expect(photo.container.querySelector('[data-recipe-initial]')).toHaveTextContent('C')
  })

  it('une recette inventée le dit en bandeau, sans prétendre qu’elle n’a jamais été cuisinée : la fiche ne le sait pas', async () => {
    fakeApi({ ...BASQUAISE, provenance: 'invented' })
    await opens()
    expect(screen.getByText('Inventée par Popote')).toBeInTheDocument()
    expect(screen.queryByText(/jamais testée/)).not.toBeInTheDocument()
  })

  it('un titre qui contient du HTML s’affiche tel quel', async () => {
    fakeApi({ ...BASQUAISE, title: '<img src=x onerror=alert(1)><b>Gratin</b>' })
    const { container } = await opens()
    expect(heading()).toHaveTextContent('<img src=x onerror=alert(1)><b>Gratin</b>')
    expect(container.querySelector('b')).toBeNull()
    expect(container.querySelector('img[src="x"]')).toBeNull()
  })

  it('+ redemande les quantités à l’API pour une part de plus, et l’adresse garde les parts', async () => {
    const { reads } = fakeApi()
    const { user, routeur } = await opens()
    await user.click(button('Une part de plus'))
    await waitFor(() => expect(within(ingredients()[0]!).getByText('1 kg')).toBeInTheDocument())
    expect(reads).toEqual([null, '5'])
    expect(routeur.state.location.search).toEqual({ servings: 5 })
    expect(read(summary()[2]!)).toBe('pour 5 parts')
    expect(button('Ajouter\u202f: 5 parts')).toBeInTheDocument()

    await user.click(button('Une part de moins'))
    await user.click(button('Une part de moins'))
    await waitFor(() => expect(within(ingredients()[0]!).getByText('600 g')).toBeInTheDocument())
    expect(reads).toEqual([null, '5', '3'])
  })

  it('les parts ouvertes par l’adresse sont lues à l’API ; une adresse hors de 1 à 20 est ignorée', async () => {
    const first = fakeApi()
    const { unmount } = await opens(`/recettes/${ID}?servings=6`)
    expect(within(ingredients()[0]!).getByText('1,2 kg')).toBeInTheDocument()
    expect(first.reads).toEqual(['6'])
    unmount()

    const second = fakeApi()
    const { routeur } = await opens(`/recettes/${ID}?servings=99`)
    expect(second.reads).toEqual([null])
    expect(routeur.state.location.search).toEqual({})
  })

  it('− s’arrête à une part, + à vingt, et au-delà de trois fois la recette, Popote prévient', async () => {
    fakeApi({ ...BASQUAISE, recipe_servings: 2, servings: 2 })
    const { unmount } = await opens(`/recettes/${ID}?servings=1`)
    expect(button('Une part de moins')).toBeDisabled()
    expect(screen.queryByText('C’est plus de 3 fois la recette.')).not.toBeInTheDocument()
    unmount()

    fakeApi({ ...BASQUAISE, recipe_servings: 2, servings: 2 })
    const big = await opens(`/recettes/${ID}?servings=6`)
    expect(screen.queryByText('C’est plus de 3 fois la recette.')).not.toBeInTheDocument()
    await big.user.click(button('Une part de plus'))
    expect(await screen.findByText('C’est plus de 3 fois la recette.')).toBeInTheDocument()
    big.unmount()

    fakeApi({ ...BASQUAISE, recipe_servings: 2, servings: 2 })
    await opens(`/recettes/${ID}?servings=20`)
    expect(button('Une part de plus')).toBeDisabled()
  })

  // La fiche dit ce qui part au menu : la recette écrite pour trente parts n'est jamais montrée telle quelle.
  it('une recette pour plus de vingt parts s’ouvre aux vingt parts qu’un menu prend, et dit pour combien elle est écrite ; − part de vingt', async () => {
    const { reads } = fakeApi({ ...BASQUAISE, recipe_servings: 30, servings: 30 })
    const { user, routeur } = await opens()
    expect(read(summary()[2]!)).toBe('pour 20 parts')
    expect(reads).toEqual([null, '20'])
    expect(routeur.state.location.search).toEqual({ servings: 20 })
    expect(routeur.history.length).toBe(1)
    expect(button('Ajouter\u202f: 20 parts')).toBeInTheDocument()
    expect(screen.getByText('Écrite pour 30 parts\u202f; un menu en prend 20 au plus.', { normalizer: (text) => text })).toBeInTheDocument()
    expect(button('Une part de plus')).toBeDisabled()

    await user.click(button('Une part de moins'))
    await waitFor(() => expect(reads).toEqual([null, '20', '19']))
    expect(await screen.findByRole('button', { name: 'Ajouter\u202f: 19 parts' })).toBeInTheDocument()
    expect(screen.queryByText(/un menu en prend 20 au plus/)).not.toBeInTheDocument()
  })

  it('une adresse avec des parts, pour une recette qui n’en écrit plus, montre la fiche telle qu’elle est', async () => {
    const { reads } = fakeApi({ ...BASQUAISE, servings: null, recipe_servings: null, servings_origin: null })
    await opens(`/recettes/${ID}?servings=6`)
    expect(heading()).toHaveTextContent('Cuisses de poulet à la basquaise')
    expect(reads).toEqual(['6', null])
  })

  it('d’une fiche à une autre, la première ne reste pas à l’écran pendant que la seconde se lit', async () => {
    fakeApi()
    const OTHER = '00000000-0000-4000-8000-000000000002'
    let answer: () => void = () => {}
    const answered = new Promise<void>((resolve) => (answer = resolve))
    serveur.use(
      http.get(`${API}/recipes/${OTHER}`, async () => {
        await answered
        return HttpResponse.json({ ...BASQUAISE, id: OTHER, title: 'Gratin de courge' })
      }),
    )
    const { routeur } = await opens()
    await routeur.navigate({ to: '/recettes/$id', params: { id: OTHER } })
    await waitFor(() => expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument())
    answer()
    expect(await screen.findByRole('heading', { level: 1, name: 'Gratin de courge' })).toBeInTheDocument()
  })

  it('revenir à une fiche déjà lue n’y porte pas ce qui a été dit sur une autre', async () => {
    fakeApi()
    const OTHER = '00000000-0000-4000-8000-000000000002'
    serveur.use(http.get(`${API}/recipes/${OTHER}`, () => HttpResponse.json({ ...BASQUAISE, id: OTHER, title: 'Gratin de courge' })))
    const { routeur, user } = await opens(`/recettes/${OTHER}`)
    await routeur.navigate({ to: '/recettes/$id', params: { id: ID } })
    await screen.findByRole('heading', { level: 1, name: 'Cuisses de poulet à la basquaise' })
    await user.click(button('On aime'))
    expect(await screen.findByText('Popote la reproposera.')).toBeInTheDocument()

    await routeur.navigate({ to: '/recettes/$id', params: { id: OTHER } })
    await screen.findByRole('heading', { level: 1, name: 'Gratin de courge' })
    expect(screen.queryByText('Popote la reproposera.')).not.toBeInTheDocument()
  })

  it('un identifiant qui n’en est pas un : la page introuvable, sans rien demander à l’API', async () => {
    const { reads } = fakeApi()
    mount('/recettes/pas-une-recette')
    expect(await screen.findByRole('heading', { name: 'Page introuvable' })).toBeInTheDocument()
    expect(reads).toEqual([])
  })

  it('une recette supprimée ou d’un autre foyer : une page qui le dit et ramène aux recettes, sans erreur ni « Signaler »', async () => {
    serveur.use(http.get(`${API}/recipes/${ID}`, () => problem(404, 'recette_introuvable')))
    mount()
    expect(await screen.findByRole('heading', { level: 1, name: 'Cette recette n’existe plus' })).toBeInTheDocument()
    expect(screen.getByText('Elle a été supprimée, ou n’est pas dans votre foyer.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Retour aux recettes' })).toHaveAttribute('href', '/recettes')
    expect(screen.queryByRole('button', { name: 'Signaler' })).not.toBeInTheDocument()
  })

  it('« Plus jamais » la retire, et se défait depuis la fiche', async () => {
    const { writes } = fakeApi()
    const { user } = await opens()
    const never = button('Plus jamais')
    expect(never).toHaveAttribute('aria-pressed', 'false')
    await user.click(never)
    await waitFor(() => expect(never).toHaveAttribute('aria-pressed', 'true'))
    expect(writes).toEqual([{ method: 'PUT', ifMatch: '"v0"', key: KEY, body: { kind: 'never' } }])
    expect(screen.getByText('Elle n’est plus proposée ni listée, sauf par « Mes recettes ».')).toBeInTheDocument()

    await user.click(never)
    await waitFor(() => expect(never).toHaveAttribute('aria-pressed', 'false'))
    expect(writes.at(-1)).toEqual({ method: 'PUT', ifMatch: '"v1"', key: KEY, body: { kind: null } })
    expect(writes[0]?.key).not.toBe(writes[1]?.key)
    expect(screen.getByText('C’est défait.')).toBeInTheDocument()
  })

  it('« On aime » : Popote la reproposera ; la liste sera relue', async () => {
    const { writes } = fakeApi()
    const { user, queryClient } = await opens()
    queryClient.setQueryData(['recettes', 'liste', { q: '', filters: [] }], { pages: [], pageParams: [] })
    await user.click(button('On aime'))
    await waitFor(() => expect(button('On aime')).toHaveAttribute('aria-pressed', 'true'))
    expect(button('Plus jamais')).toHaveAttribute('aria-pressed', 'false')
    expect(writes).toEqual([{ method: 'PUT', ifMatch: '"v0"', key: KEY, body: { kind: 'like' } }])
    expect(screen.getByText('Popote la reproposera.')).toBeInTheDocument()
    expect(queryClient.getQueryState(['recettes', 'liste', { q: '', filters: [] }])?.isInvalidated).toBe(true)
  })

  it('un envoi repris après une panne de l’amont garde sa clé : l’API ne pose le goût qu’une fois', async () => {
    const { writes } = fakeApi()
    let failures = 1
    serveur.use(
      http.put(`${API}/recipes/${ID}/preference`, ({ request }) => {
        if (failures === 0) return undefined
        failures -= 1
        writes.push({ method: 'PUT', ifMatch: request.headers.get('If-Match'), key: request.headers.get('Idempotency-Key'), body: null })
        return problem(503, 'indisponible')
      }),
    )
    const { user } = await opens()
    await user.click(button('On aime'))
    await waitFor(() => expect(button('On aime')).toHaveAttribute('aria-pressed', 'true'), { timeout: 4000 })
    expect(writes).toHaveLength(2)
    expect(writes[1]?.key).toEqual(KEY)
    expect(writes[1]?.key).toBe(writes[0]?.key)
  })

  it('deux appuis rapides n’écrivent qu’une fois', async () => {
    const { writes } = fakeApi()
    await opens()
    fireEvent.click(button('On aime'))
    fireEvent.click(button('On aime'))
    await waitFor(() => expect(button('On aime')).toHaveAttribute('aria-pressed', 'true'))
    expect(writes).toHaveLength(1)
  })

  it('un goût changé ailleurs entre-temps : la fiche montre celui qui est posé', async () => {
    fakeApi()
    serveur.use(
      http.put(`${API}/recipes/${ID}/preference`, () => problem(412, 'precondition_echouee', { current: { kind: 'like', version: 4 } })),
    )
    const { user } = await opens()
    await user.click(button('Plus jamais'))
    await waitFor(() => expect(button('On aime')).toHaveAttribute('aria-pressed', 'true'))
    expect(button('Plus jamais')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText('Quelqu’un l’a changé entre-temps : voici ce qui est posé.')).toBeInTheDocument()
  })

  it('une recette du catalogue ne se supprime pas', async () => {
    fakeApi({ ...BASQUAISE, provenance: 'catalogue' })
    await opens()
    expect(screen.getByText('Du catalogue de Popote')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Supprimer' })).not.toBeInTheDocument()
  })

  it('« Supprimer » demande de confirmer, supprime la version lue et revient à la liste', async () => {
    const { writes } = fakeApi()
    serveur.use(http.get(`${API}/recipes`, () => HttpResponse.json({ items: [], next_cursor: null })))
    const { user, routeur } = await opens()
    await user.click(button('Supprimer'))
    const dialog = await screen.findByRole('dialog', { name: 'Supprimer cette recette\u202f?' })
    expect(writes).toEqual([])
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/recettes'))
    expect(writes).toEqual([{ method: 'DELETE', ifMatch: '"v3"' }])
  })

  it('le retour arrière du navigateur ferme « Supprimer cette recette ? » et laisse sur la fiche', async () => {
    fakeApi()
    const { user, routeur } = await opens()
    await expectBackCloses(routeur, async () => {
      await user.click(button('Supprimer'))
      return screen.findByRole('dialog', { name: 'Supprimer cette recette\u202f?' })
    })
    expect(routeur.state.location.pathname).toBe(`/recettes/${ID}`)
  })

  // La feuille a son entrée : la liste prend celle de la fiche, sinon le retour suivant ramènerait sur la recette supprimée.
  it('supprimée depuis sa feuille, la recette ne laisse aucune entrée où revenir', async () => {
    fakeApi()
    serveur.use(http.get(`${API}/recipes`, () => HttpResponse.json({ items: [], next_cursor: null })))
    const { user, routeur } = await opens()
    await user.click(button('Supprimer'))
    const dialog = await screen.findByRole('dialog', { name: 'Supprimer cette recette\u202f?' })
    await waitFor(() => expect(routeur.history.location.state.__TSR_index).toBe(1))
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/recettes'))
    expect(routeur.history.location.state.__TSR_index).toBe(0)
  })

  it('« Garder » referme sans rien supprimer', async () => {
    const { writes } = fakeApi()
    const { user } = await opens()
    await user.click(button('Supprimer'))
    const dialog = await screen.findByRole('dialog', { name: 'Supprimer cette recette\u202f?' })
    await user.click(within(dialog).getByRole('button', { name: 'Garder' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(writes).toEqual([])
  })

  // Le geste ne se défait pas : deux fois Entrée ne doit pas suffire à supprimer.
  it('au clavier, la feuille s’ouvre sur « Garder » : Entrée referme sans rien supprimer', async () => {
    const { writes } = fakeApi()
    const { user } = await opens()
    button('Supprimer').focus()
    await user.keyboard('{Enter}')
    const dialog = await screen.findByRole('dialog', { name: 'Supprimer cette recette\u202f?' })
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Garder' })).toHaveFocus())
    await user.keyboard('{Enter}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(writes).toEqual([])
  })

  it('déjà cuisinée, elle ne se supprime plus : la feuille propose « Plus jamais »', async () => {
    const { writes } = fakeApi()
    serveur.use(http.delete(`${API}/recipes/${ID}`, () => problem(409, 'recette_deja_cuisinee')))
    const { user, routeur } = await opens()
    await user.click(button('Supprimer'))
    const dialog = await screen.findByRole('dialog', { name: 'Supprimer cette recette\u202f?' })
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }))
    expect(await within(dialog).findByText(/Elle a déjà été cuisinée/)).toBeInTheDocument()
    expect(routeur.state.location.pathname).toBe(`/recettes/${ID}`)
    await user.click(within(dialog).getByRole('button', { name: 'Plus jamais' }))
    await waitFor(() => expect(button('Plus jamais')).toHaveAttribute('aria-pressed', 'true'))
    expect(writes).toEqual([{ method: 'PUT', ifMatch: '"v0"', key: KEY, body: { kind: 'never' } }])
  })

  it('au menu d’une session, jamais cuisinée : la feuille dit de la retirer du menu, sans proposer « Plus jamais »', async () => {
    const { writes } = fakeApi()
    serveur.use(http.delete(`${API}/recipes/${ID}`, () => problem(409, 'recette_au_menu')))
    const { user, routeur } = await opens()
    await user.click(button('Supprimer'))
    const dialog = await screen.findByRole('dialog', { name: 'Supprimer cette recette\u202f?' })
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }))
    expect(await within(dialog).findByText(/^Elle est au menu\s: retire-la du menu, puis supprime-la\.$/)).toBeInTheDocument()
    expect(within(dialog).queryByText(/déjà été cuisinée/)).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Plus jamais' })).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Supprimer' })).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Fermer' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(routeur.state.location.pathname).toBe(`/recettes/${ID}`)
    expect(writes).toEqual([])
  })

  it('une recette changée entre-temps n’est pas supprimée : la fiche se relit', async () => {
    const { reads } = fakeApi()
    serveur.use(http.delete(`${API}/recipes/${ID}`, () => problem(412, 'precondition_echouee')))
    const { user } = await opens()
    await user.click(button('Supprimer'))
    const dialog = await screen.findByRole('dialog', { name: 'Supprimer cette recette\u202f?' })
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }))
    expect(await within(dialog).findByText(/Elle a changé entre-temps/)).toBeInTheDocument()
    await waitFor(() => expect(reads).toEqual([null, null]))
  })

  it('une recette déjà supprimée (la réponse d’un premier envoi perdue) revient aussi à la liste', async () => {
    fakeApi()
    serveur.use(
      http.delete(`${API}/recipes/${ID}`, () => problem(404, 'introuvable')),
      http.get(`${API}/recipes`, () => HttpResponse.json({ items: [], next_cursor: null })),
    )
    const { user, routeur } = await opens()
    await user.click(button('Supprimer'))
    const dialog = await screen.findByRole('dialog', { name: 'Supprimer cette recette\u202f?' })
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/recettes'))
  })
})

// « Corriger » (spec § 7.2, § 8.4) : la fiche ouvre un brouillon prérempli de la recette, à la version lue, sous un identifiant tiré
// par l'écran ; le brouillon se lit ensuite comme tout brouillon.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const COPY_ID = '00000000-0000-4000-8000-000000000002'

interface Opening {
  ifMatch: string | null
  key: string | null
  body: { id: string }
}

/** Les ouvertures reçues par l'API ; chacune rend `reply` (par défaut, le brouillon ouvert à sa première version). */
function corrections(reply: (id: string) => Response = (id) => HttpResponse.json({ id, version: 1 }, { status: 201 })) {
  const sent: Opening[] = []
  serveur.use(
    http.post(`${API}/recipes/${ID}/corrections`, async ({ request }) => {
      const body = (await request.json()) as { id: string }
      sent.push({ ifMatch: request.headers.get('If-Match'), key: request.headers.get('Idempotency-Key'), body })
      return reply(body.id)
    }),
    http.get<{ id: string }>(`${API}/recipe-drafts/:id`, ({ params }) =>
      HttpResponse.json({
        id: params.id,
        version: 1,
        source: 'correction',
        state: 'ready',
        title: BASQUAISE.title,
        servings: 4,
        servings_origin: 'written',
        ingredients: [],
        steps: [],
        values: null,
        values_unknown: null,
        questions: [],
        missing: [],
        parts: [],
        without_steps: false,
      } satisfies ReadyDraft),
    ),
  )
  return sent
}

describe('« Ajouter : N parts » retient la recette au menu (§ 7.2)', () => {
  // La basquaise, connue de la fausse cuisine pour être retenue ; la fiche, elle, se lit à la fausse API des recettes.
  const withCooking = (sessions: Parameters<typeof fakeCooking>[1]) => {
    const cooking = fakeCooking(serveur, sessions, { recipes: [{ item: { ...householdRecipe(1).item, id: ID }, servings: 4 }] })
    fakeApi()
    return cooking
  }
  const THURSDAY = session(1, { day: '2026-11-19' })
  const SATURDAY = session(2, { day: '2026-11-21', target_servings: 6 })
  // Le lundi 16 novembre 2026 : jeudi et samedi sont dans la semaine qui vient.
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-16T09:00:00Z') }))
  afterEach(() => vi.useRealTimers())

  it('dans la session au menu, aux parts choisies ; Popote le dit et mène au menu', async () => {
    const cooking = withCooking([THURSDAY, session(3, { state: 'shopping' })])
    const { user } = await opens()
    expect(screen.queryByText('Bientôt')).not.toBeInTheDocument()
    await user.click(button('Une part de plus'))
    await user.click(await screen.findByRole('button', { name: 'Ajouter\u202f: 5 parts' }))
    expect(await screen.findByText(plain('C’est au menu : Session de jeudi.'))).toBeInTheDocument()
    expect(cooking.writes).toEqual([
      { method: 'POST', path: `recipes/${sessionId(1)}`, key: KEY, body: { recipe_id: ID, servings: 5 } },
    ])
    expect(screen.getByRole('link', { name: 'Voir le menu' })).toHaveAttribute('href', `/cuisiner/session/${sessionId(1)}/menu`)
  })

  it('sans menu ouvert, rien ne part : Popote propose d’en ouvrir un', async () => {
    const cooking = withCooking([session(3, { state: 'shopping' })])
    const { user } = await opens()
    await user.click(button('Ajouter\u202f: 4 parts'))
    expect(await screen.findByText('Aucun menu n’est ouvert.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ouvrir un menu' })).toHaveAttribute('href', '/cuisiner/nouvelle')
    expect(cooking.writes).toEqual([])
  })

  it('deux menus ouverts : la personne choisit le sien, dans l’ordre de l’API', async () => {
    const cooking = withCooking([THURSDAY, SATURDAY])
    const { user } = await opens()
    await user.click(button('Ajouter\u202f: 4 parts'))
    const sheet = await screen.findByRole('dialog', { name: 'Dans quel menu\u202f?' })
    const choices = within(sheet).getAllByRole('button', { name: /^Session/ })
    expect(choices.map((choice) => read(choice))).toEqual(['Session de jeudi 10 parts', 'Session de samedi 6 parts'])
    expect(cooking.writes).toEqual([])

    await user.click(choices[1]!)
    expect(await screen.findByText(plain('C’est au menu : Session de samedi.'))).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(cooking.writes).toEqual([
      { method: 'POST', path: `recipes/${sessionId(2)}`, key: KEY, body: { recipe_id: ID, servings: 4 } },
    ])
    expect(screen.getByRole('link', { name: 'Voir le menu' })).toHaveAttribute('href', `/cuisiner/session/${sessionId(2)}/menu`)
  })

  it('le retour arrière du navigateur ferme « Dans quel menu ? » et laisse sur la fiche', async () => {
    withCooking([THURSDAY, SATURDAY])
    const { user, routeur } = await opens()
    await expectBackCloses(routeur, async () => {
      await user.click(button('Ajouter\u202f: 4 parts'))
      return screen.findByRole('dialog', { name: 'Dans quel menu\u202f?' })
    })
    expect(routeur.state.location.pathname).toBe(`/recettes/${ID}`)
  })

  it('deux menus du même nom : l’heure où chacun est né les sépare', async () => {
    withCooking([session(1, { created_at: '2026-11-13T10:40:00Z' }), session(2, { created_at: '2026-11-13T13:05:00Z' })])
    const { user } = await opens()
    await user.click(button('Ajouter\u202f: 4 parts'))
    const sheet = await screen.findByRole('dialog', { name: 'Dans quel menu\u202f?' })
    const choices = within(sheet).getAllByRole('button', { name: /^Session/ })
    expect(choices.map((choice) => read(choice))).toEqual(['Session du 13 nov., 11 h 40 10 parts', 'Session du 13 nov., 14 h 05 10 parts'])
  })

  it('déjà au menu : Popote le dit, et mène au menu où elle est', async () => {
    const retained = { recipe_id: ID, title: BASQUAISE.title ?? '', image_id: null, servings: 4, recipe_servings: 4 }
    withCooking([{ ...THURSDAY, recipes: [retained] }])
    const { user } = await opens()
    await user.click(button('Ajouter\u202f: 4 parts'))
    expect(await screen.findByText(plain('Elle est déjà au menu : Session de jeudi.'))).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Voir le menu' })).toHaveAttribute('href', `/cuisiner/session/${sessionId(1)}/menu`)
  })

  it('une session sans jour, dont le nom finit déjà par un point, ne prend pas un second point', async () => {
    withCooking([session(1, { day: null, created_on: '2026-12-16' })])
    const { user } = await opens()
    await user.click(button('Ajouter\u202f: 4 parts'))
    expect(await screen.findByText(plain('C’est au menu : Session du 16 déc.'))).toBeInTheDocument()
    await user.click(button('Ajouter\u202f: 4 parts'))
    expect(await screen.findByText(plain('Elle est déjà au menu : Session du 16 déc.'))).toBeInTheDocument()
  })

  it('un menu plein le dit', async () => {
    const full = Array.from({ length: 8 }, (_, rank) => ({
      recipe_id: `00000000-0000-4000-9000-1000000000${String(rank).padStart(2, '0')}`,
      title: `Recette ${rank}`,
      image_id: null,
      servings: 1,
      recipe_servings: 1,
    }))
    withCooking([{ ...THURSDAY, recipes: full }])
    const { user } = await opens()
    await user.click(button('Ajouter\u202f: 4 parts'))
    expect(await screen.findByText('8 recettes au plus dans une session.')).toBeInTheDocument()
  })

  it('un menu passé aux courses sur l’autre téléphone : Popote le dit, et un nouvel appui relit les menus ouverts', async () => {
    const cooking = withCooking([THURSDAY])
    serveur.use(
      http.post(
        `${API}/cooking-sessions/:id/recipes`,
        () => {
          cooking.change(sessionId(1), { state: 'shopping' })
          return problem(409, 'session_etat_incompatible')
        },
        { once: true },
      ),
    )
    const { user } = await opens()
    await user.click(button('Ajouter\u202f: 4 parts'))
    expect(await screen.findByText('Ce menu n’est plus ouvert.')).toBeInTheDocument()
    await user.click(button('Ajouter\u202f: 4 parts'))
    expect(await screen.findByText('Aucun menu n’est ouvert.')).toBeInTheDocument()
  })

  it('deux appuis rapides n’écrivent qu’une fois', async () => {
    const cooking = withCooking([THURSDAY])
    await opens()
    fireEvent.click(button('Ajouter\u202f: 4 parts'))
    fireEvent.click(button('Ajouter\u202f: 4 parts'))
    await screen.findByText(plain('C’est au menu : Session de jeudi.'))
    expect(cooking.writes).toHaveLength(1)
  })

  it('un envoi repris après une panne de l’amont garde sa clé : la recette n’est retenue qu’une fois', async () => {
    const cooking = withCooking([THURSDAY])
    const failed: (string | null)[] = []
    serveur.use(
      http.post(`${API}/cooking-sessions/:id/recipes`, ({ request }) => {
        if (failed.length > 0) return undefined
        failed.push(request.headers.get('Idempotency-Key'))
        return problem(503, 'indisponible')
      }),
    )
    const { user } = await opens()
    await user.click(button('Ajouter\u202f: 4 parts'))
    expect(await screen.findByText(plain('C’est au menu : Session de jeudi.'), {}, { timeout: 4000 })).toBeInTheDocument()
    expect(cooking.writes).toHaveLength(1)
    expect(cooking.writes[0]?.key).toBe(failed[0])
  })
})

describe('« Corriger » depuis la fiche', () => {
  it('ouvre la correction sur la version lue, sous un identifiant tiré par l’écran, et mène à son brouillon ; « Retour » revient à la fiche', async () => {
    fakeApi()
    const sent = corrections()
    const { user, routeur } = await opens()

    await user.click(button('Corriger'))

    await waitFor(() => expect(routeur.state.location.pathname).toMatch(/^\/recettes\/brouillon\//))
    expect(sent).toEqual([{ ifMatch: '"v3"', key: KEY, body: { id: expect.stringMatching(UUID) as string } }])
    expect(routeur.state.location.pathname).toBe(`/recettes/brouillon/${sent[0]!.body.id}`)
    expect(await screen.findByText('Corrige ce qui ne va pas.')).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Retour' }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe(`/recettes/${ID}`))
  })

  it('une reprise après une panne de l’amont garde la clé et l’identifiant : l’API n’ouvre qu’un brouillon ; deux appuis rapides n’en ouvrent qu’un', async () => {
    fakeApi()
    let failures = 1
    const sent = corrections((id) => {
      if (failures === 0) return HttpResponse.json({ id, version: 1 }, { status: 201 })
      failures -= 1
      return problem(503, 'indisponible')
    })
    const { routeur } = await opens()

    fireEvent.click(button('Corriger'))
    fireEvent.click(button('Corriger'))

    await waitFor(() => expect(routeur.state.location.pathname).toMatch(/^\/recettes\/brouillon\//), { timeout: 4000 })
    expect(sent).toHaveLength(2)
    expect(sent[1]).toEqual(sent[0])
  })

  it('une recette changée depuis sa lecture (412) ne s’ouvre pas : Popote le dit, et la fiche se relit', async () => {
    const { reads } = fakeApi()
    corrections(() => problem(412, 'precondition_echouee'))
    const { user, routeur } = await opens()

    await user.click(button('Corriger'))

    expect(await screen.findByText('Elle a changé entre-temps. Regarde-la, puis redis-le.')).toBeInTheDocument()
    await waitFor(() => expect(reads).toEqual([null, null]))
    expect(routeur.state.location.pathname).toBe(`/recettes/${ID}`)
  })

  it('une recette du catalogue que le foyer a déjà corrigée le dit, et mène à sa version, qui se corrige à sa place', async () => {
    fakeApi({ ...BASQUAISE, provenance: 'catalogue' })
    corrections(() => problem(409, 'recette_deja_remplacee', { recipe_id: COPY_ID }))
    serveur.use(http.get(`${API}/recipes/${COPY_ID}`, () => HttpResponse.json({ ...BASQUAISE, id: COPY_ID, title: 'Ma basquaise' })))
    const { user, routeur } = await opens()

    await user.click(button('Corriger'))

    expect(await screen.findByText(plain('Elle a déjà été corrigée : corrige plutôt votre version.'))).toBeInTheDocument()
    expect(routeur.state.location.pathname).toBe(`/recettes/${ID}`)
    await user.click(screen.getByRole('link', { name: 'Voir votre version' }))
    await waitFor(() => expect(heading()).toHaveTextContent('Ma basquaise'))
  })

  it('une recette trop longue pour un brouillon le dit, sans rien ouvrir', async () => {
    fakeApi()
    corrections(() => problem(422, 'recette_hors_bornes'))
    const { user, routeur } = await opens()

    await user.click(button('Corriger'))

    expect(await screen.findByText('Elle est trop longue pour que je la corrige ici.')).toBeInTheDocument()
    expect(routeur.state.location.pathname).toBe(`/recettes/${ID}`)
  })

  it('ce qui a été dit d’un goût laisse la place à ce que dit « Corriger », et l’inverse', async () => {
    fakeApi()
    corrections(() => problem(422, 'recette_hors_bornes'))
    const { user } = await opens()

    await user.click(button('On aime'))
    await screen.findByText('Popote la reproposera.')
    await user.click(button('Corriger'))
    await screen.findByText('Elle est trop longue pour que je la corrige ici.')
    expect(screen.queryByText('Popote la reproposera.')).not.toBeInTheDocument()
    await user.click(button('On aime'))
    await screen.findByText('C’est défait.')
    expect(screen.queryByText('Elle est trop longue pour que je la corrige ici.')).not.toBeInTheDocument()
  })
})

describe('De la liste à la fiche', () => {
  const ITEM: RecipeItem = {
    id: ID,
    title: 'Cuisses de poulet à la basquaise',
    image_id: null,
    active_min: 15,
    kcal: 480,
    protein_g: 36,
    freezable: true,
    missing_count: null,
    provenance: 'added',
  }

  it('une vignette ouvre la fiche, et le retour retrouve la liste avec ses filtres', async () => {
    fakeApi()
    serveur.use(http.get(`${API}/recipes`, () => HttpResponse.json({ items: [ITEM], next_cursor: null })))
    const { user, routeur } = mount('/recettes?filters=%5B%22quick%22%5D')
    await user.click(await screen.findByRole('link', { name: 'Cuisses de poulet à la basquaise' }))
    await waitFor(() => expect(heading()).toHaveTextContent('Cuisses de poulet à la basquaise'))
    expect(routeur.state.location.pathname).toBe(`/recettes/${ID}`)

    await user.click(screen.getByRole('link', { name: 'Retour' }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/recettes'))
    expect(routeur.state.location.search).toEqual({ filters: ['quick'] })
  })

  it('hors ligne, une fiche pas encore lue porte le titre de sa vignette et dit qu’elle attend le réseau, puis se lit', async () => {
    serveur.use(http.get(`${API}/recipes`, () => HttpResponse.json({ items: [ITEM], next_cursor: null })))
    const { user } = mount('/recettes')
    const tile = await screen.findByRole('link', { name: 'Cuisses de poulet à la basquaise' })
    act(() => onlineManager.setOnline(false))
    await user.click(tile)

    expect(await screen.findByText('Je la lirai quand le réseau revient.')).toBeInTheDocument()
    expect(heading()).toHaveTextContent('Cuisses de poulet à la basquaise')
    fakeApi()
    act(() => onlineManager.setOnline(true))
    expect(await screen.findByRole('list', { name: 'Ingrédients' })).toBeInTheDocument()
    expect(screen.queryByText('Je la lirai quand le réseau revient.')).not.toBeInTheDocument()
  })
})
