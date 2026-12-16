import { http, HttpResponse } from 'msw'
import type { SetupServer } from 'msw/node'
import type { DressedRecipe, Dressing } from '../api/ressources/cooking-dressing'
import { API, problem, type Write } from './cooking'
import { LEA_ID, SAM_ID } from './foyer'

// Le dressage simulé comme l'API le tient : une version, son `ETag` et la `304` quand rien n'a bougé ; `If-Match` vérifié (`412`) ;
// le poids d'un plat pesé hors de la moitié au double de l'estimation à confirmer. Les barquettes d'une recette se partagent à égalité,
// la première de reste à la première personne, et chaque barquette prend sa part du poids selon l'appétit de sa personne quand les poids
// suivent des objectifs (`by_goals`), à parts égales sinon : la somme des poids fait toujours celui du plat.

/** Les membres du foyer simulé, dans son ordre. */
const HOUSEHOLD = [SAM_ID, LEA_ID]

// Comme l'API : des valeurs inconnues ne suivent aucun objectif.
export const recipe = (recipe_id: string, overrides: Partial<DressedRecipe> = {}): DressedRecipe => ({
  recipe_id,
  title: 'Lasagnes',
  containers: 4,
  estimated_g: 1130,
  weighed_g: null,
  shares: [],
  split: null,
  values_unknown: false,
  by_goals: overrides.values_unknown !== true,
  diagnosis: null,
  complement: null,
  ...overrides,
})

interface FakeDressingOptions {
  /** Le poids relatif d'une barquette de chacun (le repas visé) ; égal par défaut. */
  appetite?: Readonly<Record<string, number>>
  household?: readonly string[]
}

export function fakeDressing(
  server: SetupServer,
  session: string,
  start: readonly DressedRecipe[],
  { appetite = {}, household = HOUSEHOLD }: FakeDressingOptions = {},
) {
  const countOf = ({ containers, split }: DressedRecipe, rank: number) =>
    split?.[household[rank] ?? ''] ?? Math.floor(containers / household.length) + (rank < containers % household.length ? 1 : 0)

  const dressed = (from: DressedRecipe): DressedRecipe => {
    const weight = from.weighed_g ?? from.estimated_g
    if (weight === null) return { ...from, shares: [] }
    const people = household.map((person, rank) => ({
      person,
      count: countOf(from, rank),
      appetite: from.by_goals ? (appetite[person] ?? 1) : 1,
    }))
    const total = people.reduce((sum, { count, appetite: each }) => sum + count * each, 0)
    const shares = people.map(({ person, count, appetite: each }) => ({
      person_id: person,
      grams: Array.from({ length: count }, () => Math.round((weight * each) / total)),
    }))
    const rounded = shares.reduce((sum, share) => sum + share.grams.reduce((part, grams) => part + grams, 0), 0)
    const last = shares.findLast((share) => share.grams.length > 0)
    if (last !== undefined) last.grams.push((last.grams.pop() ?? 0) + weight - rounded)
    return { ...from, shares }
  }

  let dressing: Dressing = { recipes: start.map(dressed), stored: null, version: 7 }
  /** Le prénom de l'autre qui a changé le dressage en dernier ; nul quand c'est ce téléphone, ou quand l'API ne le sait pas. */
  let changedBy: string | null = null
  const writes: Write[] = []
  let reads = 0
  const etag = () => `"v${dressing.version}"`
  const replace = (recipeId: string, change: (found: DressedRecipe) => DressedRecipe, by: string | null = null) => {
    changedBy = by
    dressing = {
      ...dressing,
      recipes: dressing.recipes.map((each) => (each.recipe_id === recipeId ? dressed(change(each)) : each)),
      version: dressing.version + 1,
    }
  }

  server.use(
    http.get(`${API}/cooking-sessions/${session}/dressing`, ({ request }) => {
      reads += 1
      if (request.headers.get('If-None-Match') === etag()) return new HttpResponse(null, { status: 304, headers: { ETag: etag() } })
      return HttpResponse.json(dressing, { headers: { ETag: etag(), 'Cache-Control': 'no-store' } })
    }),
    http.put(`${API}/cooking-sessions/${session}/dressing`, async ({ request }) => {
      const body = (await request.json()) as { recipes: Pick<DressedRecipe, 'recipe_id' | 'containers' | 'split'>[] }
      const ifMatch = request.headers.get('If-Match')
      writes.push({ method: 'PUT', path: 'dressing', key: request.headers.get('Idempotency-Key'), ifMatch, body })
      if (ifMatch !== etag()) return problem(412, 'precondition_echouee')
      for (const { recipe_id, containers, split } of body.recipes)
        replace(recipe_id, (found) => ({ ...found, containers, split, diagnosis: null }))
      return HttpResponse.json(dressing, { headers: { ETag: etag() } })
    }),
    http.post(`${API}/cooking-sessions/${session}/dressing/weighings`, async ({ request }) => {
      const body = (await request.json()) as { recipe_id: string; grams: number; confirm: boolean }
      writes.push({ method: 'POST', path: 'dressing/weighings', key: request.headers.get('Idempotency-Key'), body })
      const estimate = dressing.recipes.find((each) => each.recipe_id === body.recipe_id)?.estimated_g ?? null
      const unlikely = estimate !== null && (body.grams < estimate / 2 || body.grams > estimate * 2)
      if (unlikely && !body.confirm) return problem(422, 'poids_hors_bornes', { confirm_required: true })
      replace(body.recipe_id, (found) => ({ ...found, weighed_g: body.grams }))
      return HttpResponse.json({ version: dressing.version, weighed_g: body.grams })
    }),
  )

  return {
    writes,
    reads: () => reads,
    current: () => dressing,
    changedBy: () => changedBy,
    /** Ce que l'autre téléphone a fait entre-temps ; `by`, son prénom, quand l'API le dit. */
    change: (recipeId: string, overrides: Partial<DressedRecipe>, by: string | null = null) =>
      replace(recipeId, (found) => ({ ...found, ...overrides }), by),
    /** Une écriture de ce téléphone qui change le dressage sans toucher aux recettes : où ranger (`fakeStoring`). */
    advance: () => {
      changedBy = null
      dressing = { ...dressing, version: dressing.version + 1 }
    },
    /** « Tout ranger » est passé (`fakeStoring`) : le dressage le dit, et sa version avance. */
    store: (stored: NonNullable<Dressing['stored']>) => {
      dressing = { ...dressing, stored, version: dressing.version + 1 }
    },
  }
}
