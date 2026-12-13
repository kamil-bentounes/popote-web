import { http, HttpResponse } from 'msw'
import type { components as endComponents } from '../../src/api/cooking-end-schema.d.ts'
import type { components as kitchenComponents } from '../../src/api/cooking-kitchen-schema.d.ts'
import { API, fresh, type household, LEA, problem, recipeId, SAM, titleOf } from './cuisiner.ts'

type Schemas = endComponents['schemas']
type DressedRecipe = Schemas['DressedRecipe']
type Dressing = Schemas['Dressing']
type StoragePlacement = Schemas['StoragePlacement']
type StoragePreview = Schemas['StoragePreview']
type Kitchen = kitchenComponents['schemas']['Kitchen']

// Le dressage et le rangement de l'exemple du monde Cuisiner (spec § 20) : les lasagnes et le curry cuits, pour Sam et Léa. La fausse
// API partage le poids d'un plat entre ses barquettes selon l'appétit de chacun, et range une seule fois, quel que soit le téléphone.

/** La part du poids d'une barquette de chacun, selon ses objectifs : celles de Sam sont plus lourdes. */
const APPETITE: Record<string, number> = { [SAM.id]: 1.25, [LEA.id]: 0.75 }

const dish = (rank: number, containers: number, estimated: number): DressedRecipe => ({
  recipe_id: recipeId(rank),
  title: titleOf(rank),
  containers,
  estimated_g: estimated,
  weighed_g: null,
  shares: [],
  split: null,
  values_unknown: false,
  diagnosis: null,
  complement: null,
})

/** Les barquettes de la recette partagées à égalité, chacune prend le poids du plat selon l'appétit ; la dernière prend l'arrondi. */
function shared(recipe: DressedRecipe): DressedRecipe {
  const weight = recipe.weighed_g ?? recipe.estimated_g ?? 0
  const people = [SAM.id, LEA.id]
  const counts = people.map((_, rank) => Math.floor(recipe.containers / people.length) + (rank < recipe.containers % people.length ? 1 : 0))
  const total = people.reduce((sum, person, rank) => sum + counts[rank]! * APPETITE[person]!, 0)
  const shares = people.map((person, rank) => ({
    person_id: person,
    grams: Array.from({ length: counts[rank]! }, () => Math.round((weight * APPETITE[person]!) / total)),
  }))
  const remainder = weight - shares.flatMap(({ grams }) => grams).reduce((sum, grams) => sum + grams, 0)
  const last = shares.at(-1)!.grams
  last.push(last.pop()! + remainder)
  return { ...recipe, shares }
}

const RICOTTA = '00000000-0000-4000-b000-000000000001'

/**
 * Le dressage et le rangement de la session `id`, à ranger : 6 barquettes de lasagnes et 4 de curry. Peser un plat change le poids de
 * ses barquettes (un poids hors de la moitié au double de l'estimation se confirme d'abord) ; « Tout ranger » range les 10 barquettes et
 * retire la ricotta du placard, une fois : rejoué, d'un téléphone ou de l'autre, il rend les mêmes barquettes. `loseFirstAnswer` : le
 * premier rangement se fait, mais sa réponse se perd en route.
 */
export function dressingAndStoring(api: ReturnType<typeof household>, id: string, { loseFirstAnswer = false } = {}) {
  let dressing: Dressing = { version: 1, recipes: [dish(1, 6, 1130), dish(2, 4, 900)].map(shared) }
  let stored: string[] | null = null
  let pantryWithdrawals = 0
  const storages: { idempotencyKey: string | null; key: string }[] = []
  const etag = () => `"d${dressing.version}"`

  const placements = (): StoragePlacement[] =>
    dressing.recipes.flatMap(({ recipe_id, shares }) =>
      shares.map(({ person_id, grams }) => ({ recipe_id, person_id, fridge: 1, freezer: grams.length - 1 })),
    )
  const finished: Kitchen = {
    session_state: 'stored',
    current: null,
    waiting_for: [],
    ahead: [],
    progress: { done: 7, total: 7 },
    finish_at: null,
    others: [],
    others_todo: [],
    timers: [],
    finished: { real_min: 112, planned_min: 105, delta_min: 7 },
    forced_finish: null,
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
        placements: placements(),
        warnings: [],
        pantry: { items: [{ food_id: RICOTTA, label: 'Ricotta', before: 500, after: 250, measure: 'mass' }], uncountable: 0 },
      } satisfies StoragePreview),
    ),
    http.post(`${API}/cooking-sessions/${id}/storages`, async ({ request }) => {
      const { key, dressing_version, touch_pantry } = (await request.json()) as Schemas['Storage']
      storages.push({ idempotencyKey: request.headers.get('Idempotency-Key'), key })
      if (stored === null) {
        if (dressing_version !== dressing.version) return problem(409, 'dressage_change', { dressing })
        stored = placements().flatMap(({ recipe_id, person_id, fridge, freezer }) =>
          Array.from({ length: fridge + freezer }, (_, rank) => `${recipe_id}-${person_id}-${rank}`),
        )
        if (touch_pantry) pantryWithdrawals += 1
        api.change(id, { state: 'stored' })
        if (loseFirstAnswer) return HttpResponse.error()
      }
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
  }
}
