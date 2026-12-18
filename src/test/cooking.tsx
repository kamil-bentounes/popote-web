import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import type { SetupServer } from 'msw/node'
import { StrictMode } from 'react'
import type { CookingBubble, CookingSession, CookingState, OpenSession } from '../api/ressources/cooking'
import type { RecipeItem } from '../api/ressources/recipes'
import { isBeforeCooking } from '../cooking/places'
import { creeRouteur } from '../router'
import { MotionProvider } from '../ui/MotionProvider'

// Le monde Cuisiner simulé comme l'API le tient : des sessions du foyer, leur version, et chaque écriture notée telle qu'elle part.

export const API = 'http://localhost:3000/api/v1'
export const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }

export const sessionId = (rank: number) => `00000000-0000-4000-8000-${String(rank).padStart(12, '0')}`

export const problem = (status: number, code: string, extra: object = {}) =>
  HttpResponse.json({ code, title: 'Refus', status, detail: '', ...extra }, { status, headers: { 'Content-Type': 'application/problem+json' } })

/** Une session telle que l'API la tient, avec l'instant où elle est née, que seul l'état du monde rend. */
export type FakeSession = CookingSession & { created_at: string }

export function session(rank: number, overrides: Partial<FakeSession> = {}): FakeSession {
  const created_on = overrides.created_on ?? '2026-11-13'
  return {
    id: sessionId(rank),
    state: 'menu',
    recipes: [],
    target_servings: 10,
    retained_servings: 4,
    day: null,
    created_on,
    created_at: `${created_on}T10:00:00Z`,
    version: 3,
    ...overrides,
  }
}

const isOpen = (candidate: CookingSession) => !['stored', 'stopped', 'cancelled'].includes(candidate.state)

const openOf = (full: FakeSession): OpenSession => ({
  id: full.id,
  state: full.state as OpenSession['state'],
  recipes: full.recipes.map(({ recipe_id, image_id, title }) => ({ recipe_id, image_id, title })),
  target_servings: full.target_servings,
  retained_servings: full.retained_servings,
  day: full.day,
  created_on: full.created_on,
  created_at: full.created_at,
  current_step: null,
  ask_still_current: false,
})

export interface Write {
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  path: string
  key: string | null
  ifMatch?: string | null
  body?: unknown
}

/** Une recette du foyer, et les parts qu'elle écrit (`null` : elle ne les écrit pas ; `never` : marquée « Plus jamais »). */
export interface KnownRecipe {
  item: RecipeItem
  servings: number | null
  never?: boolean
}

export const recipeId = (rank: number) => `00000000-0000-4000-9000-${String(rank).padStart(12, '0')}`

export function householdRecipe(rank: number, servings: number | null = 4, never = false): KnownRecipe {
  const item: RecipeItem = {
    id: recipeId(rank),
    title: `Recette ${rank}`,
    image_id: null,
    active_min: 15,
    kcal: 480,
    protein_g: 36,
    freezable: null,
    missing_count: null,
    provenance: 'catalogue',
  }
  return { item, servings, never }
}

const RECIPES_MAX = 8

/**
 * Les sessions du foyer ; une autre (`stranger`) est d'un autre foyer : `404`, comme l'API. Ouvrir une session propose d'abord le
 * menu déjà ouvert, sauf `reuse: false` ; son identifiant renvoyé la rend telle quelle. Annuler une session avant la cuisine la passe à
 * « annulée » ; changer son jour ou son menu avance sa version, et une version périmée rend `412`. « On passe aux courses » valide le
 * menu retenu : la session passe aux courses. Les recettes du foyer (`recipes`) se
 * listent en une page et se lisent en fiche. Une session se lit avec son `ETag` et `Cache-Control: no-store`, comme l'API la rend :
 * sans lui, happy-dom servirait de son cache la réponse d'un test précédent.
 */
export function fakeCooking(
  server: SetupServer,
  start: FakeSession[],
  {
    bubble = { situation: 'nothing' },
    ringing = [],
    stranger,
    recipes = [],
    recent = [],
  }: { bubble?: CookingBubble; ringing?: CookingState['ringing']; stranger?: string; recipes?: KnownRecipe[]; recent?: RecipeItem[] } = {},
) {
  const sessions = new Map(start.map((each) => [each.id, each]))
  const writes: Write[] = []
  const reads: string[] = []
  const stateOf = (): CookingState => ({ bubble, ringing, sessions: [...sessions.values()].filter(isOpen).map(openOf) })
  const known = (id: string) => (id === stranger ? undefined : sessions.get(id))
  const recipeOf = (id: string) => recipes.find((candidate) => candidate.item.id === id)
  const keyOf = (request: Request) => request.headers.get('Idempotency-Key')
  const save = (changed: FakeSession) => {
    const next = { ...changed, retained_servings: changed.recipes.reduce((sum, each) => sum + each.servings, 0), version: changed.version + 1 }
    sessions.set(next.id, next)
    return HttpResponse.json(next)
  }

  server.use(
    http.get(`${API}/cooking/state`, () => {
      reads.push('state')
      return HttpResponse.json(stateOf())
    }),
    http.get(`${API}/cooking-sessions/:id`, ({ params }) => {
      reads.push(String(params.id))
      const found = known(String(params.id))
      return found === undefined ? problem(404, 'session_introuvable') : HttpResponse.json(found, { headers: { ETag: `"v${found.version}"`, 'Cache-Control': 'no-store' } })
    }),
    http.post(`${API}/cooking-sessions/:id/cancellations`, ({ request, params }) => {
      const found = known(String(params.id))
      writes.push({ method: 'POST', path: `cancellations/${String(params.id)}`, key: request.headers.get('Idempotency-Key') })
      if (found === undefined) return problem(404, 'introuvable')
      if (!['menu', 'shopping', 'ready', 'cancelled'].includes(found.state)) return problem(409, 'session_etat_incompatible')
      const cancelled = { ...found, state: 'cancelled' as const, version: found.version + 1 }
      sessions.set(found.id, cancelled)
      return HttpResponse.json(cancelled)
    }),
    http.patch(`${API}/cooking-sessions/:id`, async ({ request, params }) => {
      const found = known(String(params.id))
      const body = (await request.json()) as { day: string | null }
      const ifMatch = request.headers.get('If-Match')
      writes.push({ method: 'PATCH', path: String(params.id), key: request.headers.get('Idempotency-Key'), ifMatch, body })
      if (found === undefined) return problem(404, 'introuvable')
      if (ifMatch !== `"v${found.version}"`) return problem(412, 'precondition_echouee')
      const changed = { ...found, day: body.day, version: found.version + 1 }
      sessions.set(found.id, changed)
      return HttpResponse.json(changed)
    }),
    http.post(`${API}/cooking-sessions`, async ({ request }) => {
      const body = (await request.json()) as { id: string; target_servings: number; day?: string | null; reuse?: boolean }
      writes.push({ method: 'POST', path: 'cooking-sessions', key: keyOf(request), body })
      const replayed = sessions.get(body.id)
      if (replayed !== undefined) return HttpResponse.json(replayed)
      const menu = [...sessions.values()].find((each) => each.state === 'menu')
      if (body.reuse !== false && menu !== undefined) return problem(409, 'session_au_menu_existe', { id: menu.id })
      const created: FakeSession = { ...session(0), id: body.id, target_servings: body.target_servings, day: body.day ?? null, retained_servings: 0, version: 1 }
      sessions.set(created.id, created)
      return HttpResponse.json(created, { status: 201 })
    }),
    http.post(`${API}/cooking-sessions/:id/recipes`, async ({ request, params }) => {
      const body = (await request.json()) as { recipe_id: string; servings: number }
      writes.push({ method: 'POST', path: `recipes/${String(params.id)}`, key: keyOf(request), body })
      const found = known(String(params.id))
      if (found === undefined) return problem(404, 'introuvable')
      const retained = found.recipes.find((each) => each.recipe_id === body.recipe_id)
      if (retained !== undefined) return problem(409, 'recette_deja_retenue', { servings: retained.servings })
      if (found.recipes.length >= RECIPES_MAX) return problem(409, 'trop_de_recettes', { max: RECIPES_MAX })
      const recipe = recipeOf(body.recipe_id)
      if (recipe === undefined) return problem(404, 'recette_introuvable')
      if (recipe.never === true) return problem(409, 'recette_ecartee')
      if (recipe.servings === null) return problem(409, 'recette_sans_parts')
      const added = { recipe_id: body.recipe_id, title: recipe.item.title, image_id: null, servings: body.servings, recipe_servings: recipe.servings }
      return save({ ...found, recipes: [...found.recipes, added] })
    }),
    http.patch(`${API}/cooking-sessions/:id/recipes/:recipe`, async ({ request, params }) => {
      const body = (await request.json()) as { servings: number }
      const ifMatch = request.headers.get('If-Match')
      writes.push({ method: 'PATCH', path: `recipes/${String(params.recipe)}`, key: keyOf(request), ifMatch, body })
      const found = known(String(params.id))
      if (found === undefined) return problem(404, 'introuvable')
      if (ifMatch !== `"v${found.version}"`) return problem(412, 'precondition_echouee')
      if (!found.recipes.some((each) => each.recipe_id === params.recipe)) return problem(404, 'recette_introuvable')
      return save({ ...found, recipes: found.recipes.map((each) => (each.recipe_id === params.recipe ? { ...each, servings: body.servings } : each)) })
    }),
    http.delete(`${API}/cooking-sessions/:id/recipes/:recipe`, ({ request, params }) => {
      const ifMatch = request.headers.get('If-Match')
      writes.push({ method: 'DELETE', path: `recipes/${String(params.recipe)}`, key: keyOf(request), ifMatch })
      const found = known(String(params.id))
      if (found === undefined) return problem(404, 'introuvable')
      if (ifMatch !== `"v${found.version}"`) return problem(412, 'precondition_echouee')
      if (!found.recipes.some((each) => each.recipe_id === params.recipe)) return problem(404, 'recette_introuvable')
      return save({ ...found, recipes: found.recipes.filter((each) => each.recipe_id !== params.recipe) })
    }),
    // « On passe aux courses » d'un menu choisi à la main, dans l'ordre de l'API : la version, l'état, au moins une recette. Validé,
    // le menu ne s'écrit plus : la session rendue telle quelle dit son étape.
    http.post(`${API}/cooking-sessions/:id/menu-confirmations`, async ({ request, params }) => {
      const body = (await request.json()) as { key: string; menu_hash?: string | null }
      const ifMatch = request.headers.get('If-Match')
      writes.push({ method: 'POST', path: `menu-confirmations/${String(params.id)}`, key: keyOf(request), ifMatch, body })
      const found = known(String(params.id))
      if (found === undefined) return problem(404, 'session_introuvable')
      if (ifMatch !== `"v${found.version}"`) return problem(412, 'precondition_echouee')
      if (!isBeforeCooking(found.state)) return problem(409, 'session_etat_incompatible', { state: found.state })
      if (found.recipes.length === 0) return problem(409, 'menu_vide')
      const confirmed = found.state === 'menu' ? { ...found, state: 'shopping' as const, version: found.version + 1 } : found
      sessions.set(found.id, confirmed)
      return HttpResponse.json({ id: confirmed.id, state: confirmed.state, version: confirmed.version })
    }),
    http.get(`${API}/recipes`, () => HttpResponse.json({ items: recipes.map((each) => each.item), next_cursor: null })),
    http.get(`${API}/recipes/recent`, () => HttpResponse.json({ items: recent })),
    http.get(`${API}/recipes/:id`, ({ params }) => {
      reads.push(`recipe/${String(params.id)}`)
      const recipe = recipeOf(String(params.id))
      if (recipe === undefined) return problem(404, 'recette_introuvable')
      return HttpResponse.json({ ...recipe.item, recipe_servings: recipe.servings, servings: recipe.servings })
    }),
  )

  return {
    writes,
    reads,
    /** Ce que l'autre téléphone a fait entre-temps. */
    change: (id: string, overrides: Partial<FakeSession>) => {
      const found = sessions.get(id)
      if (found === undefined) throw new Error(`session inconnue : ${id}`)
      const changed = { ...found, ...overrides, version: found.version + 1 }
      sessions.set(id, changed)
      return changed
    },
    /** La session telle que l'API la tient. */
    find: (id: string) => sessions.get(id),
  }
}

/** Le VRAI arbre de routes et le vrai client, à cette adresse : seule l'API est simulée. Le mouvement est réduit, sauf demande. */
export function mount(at = '/cuisiner', { reducedMotion = true }: { reducedMotion?: boolean } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [at] }) })
  const rendu = render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider reduit={reducedMotion}>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  return { routeur, queryClient, user: userEvent.setup(), ...rendu }
}
