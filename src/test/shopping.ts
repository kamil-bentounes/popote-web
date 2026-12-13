import { http, HttpResponse } from 'msw'
import type { SetupServer } from 'msw/node'
import type { Aisle, Quantity, ShoppingLine, ShoppingList } from '../api/ressources/shopping'
import { API, problem, SAM } from './cooking'

// La liste de courses simulée comme l'API la tient : une version par ligne, cocher et décocher à la version vue, et chaque écriture
// notée telle qu'elle part.

export const LEA = { id: 'p2', name: 'Léa' }

export const quantity = (amount: number, unit: Quantity['unit'] = 'g'): Quantity => ({ amount, unit })

export function line(name: string, overrides: Partial<ShoppingLine> = {}): ShoppingLine {
  return {
    line_key: `label:${name.toLowerCase()}`,
    name,
    state: 'to_buy',
    to_buy: [quantity(300)],
    taken: null,
    at_home: [],
    at_home_unknown: false,
    checked_by: null,
    for: { manual: false, recipes: [{ recipe_id: 'r1', title: 'lasagnes' }] },
    needs: [],
    recurring: false,
    version: 0,
    ...overrides,
  }
}

/** Une liste à ces rayons, dans cet ordre ; les compteurs suivent les lignes, comme l'API les compte. */
export function shoppingList(
  aisles: Partial<Record<Aisle, ShoppingLine[]>>,
  overrides: Partial<Omit<ShoppingList, 'aisles' | 'counts'>> = {},
): ShoppingList {
  return withCounts({
    aisles: Object.entries(aisles).map(([aisle, lines]) => ({ aisle: aisle as Aisle, lines })),
    at_home: [],
    checked_by: { [SAM.id]: { name: SAM.display_name }, [LEA.id]: { name: LEA.name } },
    counts: { done: 0, total: 0 },
    estimate_cents: null,
    last_aisle_of_other: null,
    ...overrides,
  })
}

function withCounts(list: ShoppingList): ShoppingList {
  const lines = list.aisles.flatMap((aisle) => aisle.lines)
  return { ...list, counts: { done: lines.filter((each) => each.state === 'checked').length, total: lines.length } }
}

export interface ShoppingWrite {
  method: 'PUT' | 'DELETE' | 'POST'
  path: string
  ifMatch: string | null
  key: string | null
  body?: unknown
}

const sameQuantities = (left: Quantity[] | null, right: Quantity[]) => JSON.stringify(left) === JSON.stringify(right)

/**
 * La liste du foyer. Cocher écrit la quantité envoyée et met la ligne en bas de son rayon ; recocher de la même quantité rend
 * `already_done` ; une version périmée rend `409 ligne_changee` avec la liste à jour. Décocher rend tout au placard, sauf ce que
 * `used` dit déjà utilisé. « Je n'en ai plus » remet la ligne à acheter dans `outTo`. `hold` retient les réponses des écritures. `Cache-Control: no-store`, comme l'API :
 * sans lui, happy-dom servirait de son cache la réponse d'un test précédent.
 */
export function fakeShopping(
  server: SetupServer,
  start: ShoppingList,
  { ready = [], used = [], outTo = 'produce' }: { ready?: string[]; used?: Quantity[]; outTo?: Aisle } = {},
) {
  let list = structuredClone(start)
  const writes: ShoppingWrite[] = []
  let reads = 0
  let gate = Promise.resolve()

  const find = (key: string) => list.aisles.flatMap((aisle) => aisle.lines).find((each) => each.line_key === key)
  const replace = (key: string, change: (found: ShoppingLine) => ShoppingLine, sorted: boolean) => {
    list = withCounts({
      ...list,
      aisles: list.aisles.map((aisle) => {
        const lines = aisle.lines.map((each) => (each.line_key === key ? change(each) : each))
        return { ...aisle, lines: sorted ? [...lines.filter((each) => each.state !== 'checked'), ...lines.filter((each) => each.state === 'checked')] : lines }
      }),
    })
  }
  const stale = () => problem(409, 'ligne_changee', { shopping_list: list })
  // L'écriture est notée dès son arrivée ; sa réponse attend la porte, ouverte sauf pendant un `hold`.
  const note = (request: Request, method: ShoppingWrite['method'], path: string, body?: unknown) => {
    writes.push({ method, path, ifMatch: request.headers.get('If-Match'), key: request.headers.get('Idempotency-Key'), body })
    return gate
  }

  server.use(
    http.get(`${API}/shopping-list`, () => {
      reads += 1
      return HttpResponse.json(list, { headers: { 'Cache-Control': 'no-store' } })
    }),
    http.put(`${API}/shopping-lines/:key/taken`, async ({ request, params }) => {
      const key = String(params.key)
      const { taken } = (await request.json()) as { taken: Quantity[] }
      await note(request, 'PUT', `${key}/taken`, { taken })
      const found = find(key)
      if (found === undefined) return stale()
      if (found.taken !== null) return sameQuantities(found.taken, taken) ? HttpResponse.json({ outcome: 'already_done', ready_sessions: [], shopping_list: list }) : stale()
      if (request.headers.get('If-Match') !== `"v${found.version}"`) return stale()
      replace(key, (each) => ({ ...each, state: 'checked', taken, to_buy: [], checked_by: SAM.id, version: each.version + 1 }), true)
      return HttpResponse.json({ outcome: 'checked', ready_sessions: ready, shopping_list: list })
    }),
    http.delete(`${API}/shopping-lines/:key/taken`, async ({ request, params }) => {
      const key = String(params.key)
      await note(request, 'DELETE', `${key}/taken`)
      const found = find(key)
      if (found === undefined) return stale()
      if (found.taken === null) return HttpResponse.json({ outcome: 'already_done', removed: [], kept: [], shopping_list: list })
      if (request.headers.get('If-Match') !== `"v${found.version}"`) return stale()
      const taken = found.taken
      const kept = used.filter((each) => taken.some((quantity) => quantity.unit === each.unit))
      const removed = taken.map((each) => ({ ...each, amount: each.amount - (kept.find((spent) => spent.unit === each.unit)?.amount ?? 0) }))
      replace(key, (each) => ({ ...each, state: 'to_buy', to_buy: taken, taken: null, checked_by: null, version: each.version + 1 }), true)
      return HttpResponse.json({ outcome: 'unchecked', removed, kept, shopping_list: list })
    }),
    http.post(`${API}/shopping-lines/:key/at-home-outs`, async ({ request, params }) => {
      const key = String(params.key)
      await note(request, 'POST', `${key}/at-home-outs`)
      const found = list.at_home.find((each) => each.line_key === key)
      if (found === undefined) return HttpResponse.json({ line_key: key, outcome: 'already_done', version: 0 })
      if (request.headers.get('If-Match') !== `"v${found.version}"`) return stale()
      const out: ShoppingLine = { ...found, state: 'to_buy', to_buy: found.at_home, at_home: [] }
      const aisles = list.aisles.some((aisle) => aisle.aisle === outTo) ? list.aisles : [...list.aisles, { aisle: outTo, lines: [] }]
      list = withCounts({
        ...list,
        at_home: list.at_home.filter((each) => each.line_key !== key),
        aisles: aisles.map((aisle) => (aisle.aisle === outTo ? { ...aisle, lines: [out, ...aisle.lines] } : aisle)),
      })
      return HttpResponse.json({ line_key: key, outcome: 'taken_out', version: found.version })
    }),
  )

  return {
    writes,
    reads: () => reads,
    /** Retient les réponses des écritures jusqu'à l'appel de la fonction rendue. */
    hold: () => {
      let release: () => void = () => undefined
      gate = new Promise<void>((resolve) => (release = resolve))
      return release
    },
    /** Ce que l'autre téléphone, ou un menu changé, a fait entre-temps. */
    change: (key: string, overrides: Partial<ShoppingLine>) => {
      if (find(key) === undefined) throw new Error(`ligne inconnue : ${key}`)
      replace(key, (each) => ({ ...each, ...overrides, version: each.version + 1 }), true)
    },
  }
}
