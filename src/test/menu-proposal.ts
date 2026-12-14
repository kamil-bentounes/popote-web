import { http, HttpResponse } from 'msw'
import type { SetupServer } from 'msw/node'
import type { CookingSession } from '../api/ressources/cooking'
import type {
  MenuDemand,
  MenuFilters,
  MenuItem,
  MenuJob,
  MenuProposal,
  MenuReason,
  UnderstoodFilters,
} from '../api/ressources/menu-proposal'
import { API, problem, recipeId, type fakeCooking } from './cooking'

// Le menu proposé simulé comme l'API le rend : un classement de menus, les remplaçantes de « Changer », le calcul de leur temps.

export const menuItem = (rank: number, servings: number, reason: MenuReason = { code: 'liked' }): MenuItem => ({
  recipe_id: recipeId(rank),
  title: `Recette ${rank}`,
  image_id: null,
  servings,
  reason,
})

const hashOf = (rank: number) => rank.toString(16).padStart(64, '0')

export const NO_FILTERS: MenuFilters = { exclude_dish_types: [], exclude_foods: [], max_minutes: null, want_appliance: null }

/** Ce qu'une phrase dit : ce que Popote en a compris, et le classement de ses filtres (chaque menu porte ces filtres). */
export interface Reading {
  understood: UnderstoodFilters
  ranking: MenuProposal[]
}

const sameFilters = (one: MenuDemand['filters'], other: MenuFilters) =>
  JSON.stringify([one?.exclude_dish_types ?? [], one?.exclude_foods ?? [], one?.max_minutes ?? null, one?.want_appliance ?? null]) ===
  JSON.stringify([other.exclude_dish_types, other.exclude_foods, other.max_minutes, other.want_appliance])

/** Un menu de rang `rank` ; son temps est calculé (110 min), ses courses estimées (62 €), sauf mention contraire. */
export function proposal(rank: number, menu: MenuItem[], overrides: Partial<MenuProposal> = {}): MenuProposal {
  const { summary, ...rest } = overrides
  return {
    menu_hash: hashOf(rank),
    rank,
    menu,
    summary: {
      servings: menu.reduce((sum, item) => sum + item.servings, 0),
      minutes_two: 110,
      minutes_job_id: null,
      estimate_cents: 6200,
      ...summary,
    },
    reduced_to: null,
    all_freeze: false,
    allergy_notice: null,
    filters: NO_FILTERS,
    understood: null,
    ...rest,
  }
}

const OPEN_MENU: CookingSession['state'][] = ['menu']

/**
 * Le classement (`ranking`) : `propose` et `complete` rendent le premier, `another` et `complete` avec `rank` celui qui suit, au-delà
 * `409 plus_de_menu`. « Changer » prend la remplaçante suivante (`replacements`) pour la carte, à ses parts, dans un menu sans rang ;
 * « moins » et « plus » donnent à la carte ses nouvelles parts, ou la retirent à 0, sauf la dernière (`422 derniere_carte`).
 * Un menu servi se valide (la session passe aux courses avec ses recettes, ou est prête si `pantryCovers`) ; la même clé rejoue ; un
 * menu jamais servi est périmé.
 * Les calculs de temps (`jobs`) rendent leurs états l'un après l'autre, le dernier ensuite. Chaque envoi est noté dans `api.writes`.
 * Une phrase connue (`readings`) rend le premier menu de son classement et ce qu'elle a compris ; une autre ne dit aucun filtre. Les
 * filtres envoyés choisissent le classement : celui d'une phrase qui les a rendus, sinon `ranking`.
 */
export function fakeMenuProposals(
  server: SetupServer,
  api: ReturnType<typeof fakeCooking>,
  {
    ranking,
    replacements = [],
    jobs = {},
    pantryCovers = false,
    readings = {},
  }: {
    ranking: MenuProposal[]
    replacements?: MenuItem[]
    jobs?: Record<string, MenuJob[]>
    pantryCovers?: boolean
    readings?: Record<string, Reading>
  },
) {
  const served = new Map<string, MenuProposal>()
  const confirmed = new Map<string, { id: string; version: number; state: CookingSession['state'] }>()
  const pendingReplacements = [...replacements]
  const serve = (menu: MenuProposal) => {
    served.set(menu.menu_hash, menu)
    return HttpResponse.json(menu)
  }
  const rankingOf = (filters: MenuDemand['filters']) =>
    Object.values(readings).find((reading) => reading.ranking.some((menu) => sameFilters(filters, menu.filters)))?.ranking ?? ranking
  const ranked = (filters: MenuDemand['filters'], rank: number) => {
    const menu = rankingOf(filters)[rank]
    return menu === undefined ? problem(409, 'plus_de_menu') : serve(menu)
  }

  server.use(
    http.post(`${API}/cooking-sessions/:id/menu-proposals`, async ({ request, params }) => {
      const id = String(params.id)
      const body = (await request.json()) as MenuDemand
      api.writes.push({ method: 'POST', path: `menu-proposals/${id}`, key: request.headers.get('Idempotency-Key'), body })
      const session = api.find(id)
      if (session === undefined) return problem(404, 'session_introuvable')
      if (!OPEN_MENU.includes(session.state)) return problem(409, 'session_etat_incompatible', { state: session.state })
      switch (body.mode) {
        case 'propose': {
          if (body.phrase === undefined || body.phrase === null) return ranked(body.filters, 0)
          const reading = readings[body.phrase]
          const menu = (reading?.ranking ?? rankingOf(body.filters))[0]
          if (menu === undefined) return problem(409, 'plus_de_menu')
          served.set(menu.menu_hash, menu)
          return HttpResponse.json({ ...menu, understood: reading?.understood ?? null })
        }
        case 'another':
        case 'complete':
          return ranked(body.filters, body.rank === null || body.rank === undefined ? 0 : body.rank + 1)
        case 'change': {
          const shown = served.get(body.menu_hash ?? '')
          if (shown === undefined) return problem(409, 'menu_perime')
          const card = shown.menu.find((item) => item.recipe_id === body.card)
          if (card === undefined) return problem(422, 'carte_hors_du_menu')
          const replacement = pendingReplacements.shift()
          if (replacement === undefined) return problem(409, 'plus_de_menu')
          const menu = shown.menu.map((item) => (item === card ? { ...replacement, servings: card.servings } : item))
          return serve({ ...shown, menu, rank: null, menu_hash: hashOf(1000 + served.size) })
        }
        case 'resize': {
          const shown = served.get(body.menu_hash ?? '')
          if (shown === undefined) return problem(409, 'menu_perime')
          if (!shown.menu.some((item) => item.recipe_id === body.card)) return problem(422, 'carte_hors_du_menu')
          const servings = body.servings ?? 0
          const menu = shown.menu
            .map((item) => (item.recipe_id === body.card ? { ...item, servings } : item))
            .filter((item) => item.servings > 0)
          if (menu.length === 0) return problem(422, 'derniere_carte')
          const total = menu.reduce((sum, item) => sum + item.servings, 0)
          return serve({
            ...shown,
            menu,
            summary: { ...shown.summary, servings: total },
            rank: null,
            menu_hash: hashOf(1000 + served.size),
          })
        }
      }
    }),
    http.post(`${API}/cooking-sessions/:id/menu-confirmations`, async ({ request, params }) => {
      const id = String(params.id)
      const body = (await request.json()) as { key: string; menu_hash: string }
      api.writes.push({ method: 'POST', path: `menu-confirmations/${id}`, key: request.headers.get('Idempotency-Key'), body })
      const replayed = confirmed.get(body.key)
      if (replayed !== undefined) return HttpResponse.json(replayed)
      const session = api.find(id)
      if (session === undefined) return problem(404, 'session_introuvable')
      if (!OPEN_MENU.includes(session.state)) return problem(409, 'session_etat_incompatible', { state: session.state })
      const menu = served.get(body.menu_hash)
      if (menu === undefined) return problem(409, 'menu_perime')
      const recipes = menu.menu.map(({ recipe_id, title, image_id, servings }) => ({
        recipe_id,
        title,
        image_id,
        servings,
        recipe_servings: servings,
      }))
      const state = pantryCovers ? 'ready' : 'shopping'
      const changed = api.change(id, { state, recipes, retained_servings: menu.summary.servings })
      const answer = { id, version: changed.version, state: changed.state }
      confirmed.set(body.key, answer)
      return HttpResponse.json(answer)
    }),
    http.get(`${API}/cooking-sessions/:id/plan-jobs/:job`, ({ params }) => {
      const states = jobs[String(params.job)]
      if (states === undefined) return problem(404, 'calcul_introuvable')
      api.reads.push(`plan-job/${String(params.job)}`)
      return HttpResponse.json(states.length > 1 ? states.shift() : states[0])
    }),
  )
}
