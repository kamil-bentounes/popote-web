import { http, HttpResponse } from 'msw'
import type { components } from '../../src/api/schema.d.ts'
import { API, fresh, type household, LEA, problem, recipeId, SAM, titleOf } from './cuisiner.ts'

type Schemas = components['schemas']
type DressedRecipe = Schemas['DressedRecipe']
type Dressing = Schemas['Dressing']
type PantryItem = Schemas['PantryItem']
type SessionStop = Schemas['SessionStop']
type StopPreview = Schemas['StopPreview']
type StoragePlacement = Schemas['StoragePlacement']
type StoragePreview = Schemas['StoragePreview']
type Kitchen = Schemas['CookingKitchen']

// Le dressage et le rangement de l'exemple du monde Cuisiner (spec § 20) : les lasagnes et le curry cuits, pour Sam et Léa. La fausse
// API partage le poids d'un plat entre ses barquettes selon l'appétit de chacun, et range une seule fois, quel que soit le téléphone.
// L'arrêt d'une session en cuisine y mène, ou la ferme.

/** La part du poids d'une barquette de chacun, selon ses objectifs : celles de Sam sont plus lourdes. */
const APPETITE: Record<string, number> = { [SAM.id]: 1.25, [LEA.id]: 0.75 }

/** Un plat cuit : le rang de sa recette, ses barquettes, son poids estimé ; ses valeurs inconnues, il se partage à parts égales. */
export interface Dish {
  rank: number
  containers: number
  estimated: number
  valuesUnknown?: boolean
}

/** Les lasagnes et le curry de l'exemple. */
const EXAMPLE_DISHES: Dish[] = [
  { rank: 1, containers: 6, estimated: 1130 },
  { rank: 2, containers: 4, estimated: 900 },
]

const dressed = ({ rank, containers, estimated, valuesUnknown = false }: Dish): DressedRecipe => ({
  recipe_id: recipeId(rank),
  title: titleOf(rank),
  containers,
  estimated_g: estimated,
  weighed_g: null,
  shares: [],
  split: null,
  values_unknown: valuesUnknown,
  by_goals: !valuesUnknown,
  diagnosis: null,
  complement: null,
})

/**
 * Les barquettes de la recette partagées à égalité, chacune prend le poids du plat selon l'appétit, ou à parts égales quand les poids
 * ne suivent aucun objectif ; la dernière prend l'arrondi.
 */
function shared(recipe: DressedRecipe): DressedRecipe {
  const weight = recipe.weighed_g ?? recipe.estimated_g ?? 0
  const people = [SAM.id, LEA.id]
  const appetite = (person: string) => (recipe.by_goals ? APPETITE[person]! : 1)
  const counts = people.map((_, rank) => Math.floor(recipe.containers / people.length) + (rank < recipe.containers % people.length ? 1 : 0))
  const total = people.reduce((sum, person, rank) => sum + counts[rank]! * appetite(person), 0)
  const shares = people.map((person, rank) => ({
    person_id: person,
    grams: Array.from({ length: counts[rank]! }, () => Math.round((weight * appetite(person)) / total)),
  }))
  const remainder = weight - shares.flatMap(({ grams }) => grams).reduce((sum, grams) => sum + grams, 0)
  const last = shares.at(-1)!.grams
  last.push(last.pop()! + remainder)
  return { ...recipe, shares }
}

const RICOTTA = '00000000-0000-4000-b000-000000000001'

/**
 * Le dressage et le rangement de la session `id`, à ranger : les plats `dishes`, d'office 6 barquettes de lasagnes et 4 de curry. Peser
 * un plat change le poids de ses barquettes (un poids hors de la moitié au double de l'estimation se confirme d'abord) ; un jeton déplacé
 * pose les places, qui avancent la version et que la proposition rend ensuite ; « Tout ranger »
 * range toutes les barquettes et retire la ricotta du placard, une fois, et le dressage le dit : rejoué sous la même clé de rangement, il
 * rend les mêmes barquettes ; un autre, sous la sienne, `409 session_deja_rangee` avec ce qui est rangé. `loseFirstAnswer` : le
 * premier rangement se fait, mais sa réponse se perd en route. `proposals` : les cuissons que l'API propose d'allonger, au bilan.
 */
export function dressingAndStoring(
  api: ReturnType<typeof household>,
  id: string,
  {
    dishes = EXAMPLE_DISHES,
    loseFirstAnswer = false,
    proposals = [],
  }: { dishes?: Dish[]; loseFirstAnswer?: boolean; proposals?: Schemas['DurationProposal'][] } = {},
) {
  let dressing: Dressing = { version: 1, recipes: dishes.map(dressed).map(shared), stored: null }
  let stored: string[] | null = null
  let storedKey: string | null = null
  let pantryWithdrawals = 0
  const storages: { idempotencyKey: string | null; key: string }[] = []
  let held: Promise<void> | null = null
  const etag = () => `"d${dressing.version}"`

  // Peser garde les places posées : le nombre de barquettes de chacun ne change pas.
  let placed: StoragePlacement[] | null = null
  const placements = (): StoragePlacement[] =>
    placed ??
    dressing.recipes.flatMap(({ recipe_id, shares }) =>
      shares.map(({ person_id, grams }) => ({ recipe_id, person_id, fridge: 1, freezer: grams.length - 1 })),
    )
  const finished: Kitchen = {
    session_state: 'stored',
    my_cook_id: null,
    my_absent_cook_id: null,
    hands_free: null,
    appliances_out: [],
    current: null,
    waiting_for: [],
    ahead: [],
    progress: { done: 7, total: 7 },
    replanning: false,
    finish_at: null,
    others: [],
    others_todo: [],
    timers: [],
    without_food_ids: [],
    finished: { real_min: 112, planned_min: 105, delta_min: 7, proposals },
    forced_finish: null,
    undoable_dones: [],
    without_food_ids: [],
    server_now: new Date().toISOString(),
    sync_token: null,
  }

  const handlers = [
    http.get(`${API}/cooking-sessions/${id}/dressing`, ({ request }) => {
      if (request.headers.get('If-None-Match') === etag()) return new HttpResponse(null, { status: 304, headers: { ETag: etag() } })
      return fresh(dressing, { headers: { ETag: etag() } })
    }),
    http.post(`${API}/cooking-sessions/${id}/dressing/weighings`, async ({ request }) => {
      const { recipe_id, grams, confirm } = (await request.json()) as Schemas['Weighing']
      const estimate = dressing.recipes.find((recipe) => recipe.recipe_id === recipe_id)!.estimated_g!
      if (!confirm && (grams < estimate / 2 || grams > estimate * 2)) return problem(422, 'poids_hors_bornes', { confirm_required: true })
      dressing = {
        ...dressing,
        version: dressing.version + 1,
        recipes: dressing.recipes.map((recipe) => (recipe.recipe_id === recipe_id ? shared({ ...recipe, weighed_g: grams }) : recipe)),
      }
      return fresh({ version: dressing.version, weighed_g: grams } satisfies Schemas['WeighingAccepted'])
    }),
    http.get(`${API}/cooking-sessions/${id}/storage-preview`, () =>
      fresh({
        version: dressing.version,
        cooked_on: '2026-11-14',
        to_eat_before: { fridge: '2026-11-17', freezer: '2027-02-11' },
        freezer_offered: true,
        placements: placements(),
        warnings: [],
        pantry: {
          items: [{ food_id: RICOTTA, label: 'Ricotta', before: 500, after: 250, measure: 'mass', unit: null, volume: false }],
          uncountable: 0,
        },
      } satisfies StoragePreview),
    ),
    http.put(`${API}/cooking-sessions/${id}/storage-placements`, async ({ request }) => {
      if (request.headers.get('If-Match') !== `"v${dressing.version}"`) return problem(412, 'precondition_echouee')
      const body = (await request.json()) as Schemas['StoragePlacements']
      placed = body.placements
      dressing = { ...dressing, version: dressing.version + 1 }
      return fresh({ version: dressing.version } satisfies Schemas['StoragePlaced'])
    }),
    http.post(`${API}/cooking-sessions/${id}/storages`, async ({ request }) => {
      const { key, dressing_version, cooked_on, touch_pantry } = (await request.json()) as Schemas['Storage']
      storages.push({ idempotencyKey: request.headers.get('Idempotency-Key'), key })
      const waiting = held
      held = null
      await waiting
      if (stored === null) {
        if (dressing_version !== dressing.version) return problem(409, 'dressage_change', { dressing })
        stored = placements().flatMap(({ recipe_id, person_id, fridge, freezer }) =>
          Array.from({ length: fridge + freezer }, (_, rank) => `${recipe_id}-${person_id}-${rank}`),
        )
        storedKey = key
        dressing = { ...dressing, stored: { portions: stored.length, cooked_on, stored_by: null }, version: dressing.version + 1 }
        if (touch_pantry) pantryWithdrawals += 1
        api.change(id, { state: 'stored' })
        if (loseFirstAnswer) return HttpResponse.error()
      } else if (key !== storedKey) return problem(409, 'session_deja_rangee', { stored: dressing.stored })
      return fresh({ portion_ids: stored })
    }),
    http.get(`${API}/cooking-sessions/${id}/kitchen`, () => fresh(finished)),
  ]

  return {
    handlers,
    /** Les barquettes rangées, `null` avant « Tout ranger ». */
    stored: () => stored,
    /** Chaque « Tout ranger » reçu : sa clé d'idempotence, et celle du rangement. */
    storages,
    /** Le nombre de fois que le placard a baissé. */
    pantryWithdrawals: () => pantryWithdrawals,
    /** Le prochain « Tout ranger » reçu attend, avant de rien lire, que la fonction rendue soit appelée. */
    holdNextStorage: () => {
      const { promise, resolve } = Promise.withResolvers<void>()
      held = promise
      return resolve
    },
  }
}

/** Ce qu'une recette demande à l'arrêt : son rang, et si la cuisine l'a commencée. */
interface Question {
  rank: number
  started: boolean
}

/**
 * L'arrêt de la session `id`, en cuisine : la lecture demande chaque recette de `questions`, et, avec celles dites pas cuites, ce que
 * les commencées ont pris au placard (`taken`). L'arrêt passe la session à ranger si une recette est cuite, arrêtée sinon.
 */
export function stopping(api: ReturnType<typeof household>, id: string, questions: Question[], taken: PantryItem[]) {
  const previews: string[][] = []
  const stops: SessionStop[] = []
  const begun = new Set(questions.filter((each) => each.started).map(({ rank }) => recipeId(rank)))

  const handlers = [
    http.get(`${API}/cooking-sessions/${id}/stop-preview`, ({ request }) => {
      const notCooked = new URL(request.url).searchParams.getAll('not_cooked')
      previews.push(notCooked)
      const preview: StopPreview = {
        recipes: questions.map(({ rank, started }) => ({ recipe_id: recipeId(rank), started })),
        pantry: { items: notCooked.some((recipe) => begun.has(recipe)) ? taken : [], uncountable: 0 },
      }
      return fresh(preview)
    }),
    http.post(`${API}/cooking-sessions/${id}/stops`, async ({ request }) => {
      const stop = (await request.json()) as SessionStop
      stops.push(stop)
      const state = Object.values(stop.cooked).some(Boolean) ? 'to_store' : 'stopped'
      api.change(id, { state })
      return fresh({ state, finished: null })
    }),
  ]

  return {
    handlers,
    /** Chaque lecture de l'arrêt : les recettes dites pas cuites qu'elle demandait. */
    previews,
    /** Chaque arrêt reçu, tel quel. */
    stops,
  }
}
