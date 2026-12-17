import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { SetupServer } from 'msw/node'
import { expect } from 'vitest'
import type { Aisle, CompletionMode, NewItem, NotFoundChoice, Proposal, Quantity, ShoppingLine, ShoppingList } from '../api/ressources/shopping'
import { API, mount, problem, SAM, sessionId } from './cooking'
import { bubbleText } from './home'

// La liste de courses simulée comme l'API la tient : une version par ligne, cocher et décocher à la version vue, et chaque écriture
// notée telle qu'elle part.

export const LEA = { id: 'p2', name: 'Léa' }

export const quantity = (amount: number, unit: Quantity['unit'] = 'g'): Quantity => ({ amount, unit })

/** La liste sur le VRAI arbre de routes et le vrai client, sa première lecture faite. */
export async function opens() {
  const mounted = mount('/courses')
  await waitFor(() => expect(bubbleText()).not.toBe('Je regarde la liste…'))
  return mounted
}

/** Le « … » d'une ligne. */
export const more = (name: string) => screen.getByRole('button', { name: `Plus d’actions pour ${name}` })

/** Le doigt pose, glisse de `dx` et `dy`, puis se lève. */
export function swipe(target: Element, dx: number, dy = 0) {
  fireEvent.pointerDown(target, { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 100 })
  fireEvent.pointerMove(target, { pointerId: 1, pointerType: 'touch', clientX: 200 + dx / 2, clientY: 100 + dy / 2 })
  fireEvent.pointerMove(target, { pointerId: 1, pointerType: 'touch', clientX: 200 + dx, clientY: 100 + dy })
  fireEvent.pointerUp(target, { pointerId: 1, pointerType: 'touch', clientX: 200 + dx, clientY: 100 + dy })
}

export function line(name: string, overrides: Partial<ShoppingLine> = {}): ShoppingLine {
  return {
    line_key: `label:${name.toLowerCase()}`,
    name,
    state: 'to_buy',
    to_buy: [quantity(300)],
    needed: [quantity(300)],
    taken: null,
    at_home: [],
    at_home_unknown: false,
    checked_by: null,
    added_by: null,
    for: { manual: false, recipes: [{ recipe_id: 'r1', title: 'lasagnes' }] },
    needs: [],
    recurring: false,
    last_price_age_days: null,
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
    added_by: {},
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

/** Ce qui est pris en tout, unité par unité, quand une ligne prise en partie se complète de son reste. */
const summed = (taken: Quantity[], rest: Quantity[]) =>
  [...taken, ...rest].reduce<Quantity[]>((sum, { amount, unit }) => {
    const same = sum.find((each) => each.unit === unit)
    return same === undefined ? [...sum, { amount, unit }] : sum.map((each) => (each === same ? { amount: each.amount + amount, unit } : each))
  }, [])

/**
 * La liste du foyer. Cocher écrit la quantité envoyée et met la ligne en bas de son rayon ; recocher de la même quantité rend
 * `already_done` ; une version périmée rend `409 ligne_changee` avec la liste à jour. Une ligne prise en partie se complète de son
 * reste, une ligne sans quantité se coche d'une prise vide (0381). Décocher rend tout au placard, sauf ce que
 * `used` dit déjà utilisé. « Je n'en ai plus » remet la ligne à acheter dans `outTo`. Un article ajouté va dans `addTo`, à la main, par Sam ;
 * déjà à acheter, il rend `already_on_list`, et son `id` renvoyé ne l'ajoute pas deux fois. Une ligne qu'une recette demande ne se
 * retire pas : `remove_recipe` nomme ses recettes, au menu de la session `menu`. Seul un article ajouté à la main se remet à chaque
 * fois (`409 pas_a_la_main`). « Remplacer » propose le remplaçant de `proposals` (sous `allergiesKnown`), que « D'accord » met dans
 * son rayon ; « Je repasserai » marque la ligne « à reprendre » ; « On fait sans » retire la ligne, sauf un ingrédient de `matters`, qui
 * compte : `remove_recipe` ; « Non, je le fais sans » la retire quand même. « Non, j'en ai » passe une ligne de recette dans « Déjà
 * chez toi ». « J'ai fini » règle les lignes qui nomment la session dans `needs`, sauf une session de `cooking` (`409`) ; un
 * ingrédient de `matters`, ou pour `keep_them` une ligne prise en partie, la retient (`blocking`). Les sessions de `ready` sont celles
 * qu'un geste rend prêtes. `hold` retient les réponses des écritures. `Cache-Control: no-store`, comme l'API : sans lui, happy-dom servirait de son cache la réponse d'un test précédent.
 */
export function fakeShopping(
  server: SetupServer,
  start: ShoppingList,
  {
    ready = [],
    used = [],
    outTo = 'produce',
    addTo = 'other',
    menu = sessionId(1),
    proposals = {},
    allergiesKnown = true,
    matters = [],
    cooking = [],
  }: {
    ready?: string[]
    used?: Quantity[]
    outTo?: Aisle
    addTo?: Aisle
    menu?: string
    proposals?: Record<string, Proposal | null>
    allergiesKnown?: boolean
    matters?: string[]
    cooking?: string[]
  } = {},
) {
  let list = structuredClone(start)
  const writes: ShoppingWrite[] = []
  const added = new Map<string, string>()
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
  const place = (aisle: Aisle, placed: ShoppingLine) => {
    const aisles = list.aisles.some((each) => each.aisle === aisle) ? list.aisles : [...list.aisles, { aisle, lines: [] }]
    list = withCounts({ ...list, aisles: aisles.map((each) => (each.aisle === aisle ? { ...each, lines: [placed, ...each.lines] } : each)) })
  }
  const without = (key: string) =>
    withCounts({ ...list, aisles: list.aisles.map((aisle) => ({ ...aisle, lines: aisle.lines.filter((each) => each.line_key !== key) })).filter((aisle) => aisle.lines.length > 0) })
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
      if (found.state === 'checked') return sameQuantities(found.taken, taken) ? HttpResponse.json({ outcome: 'already_done', ready_sessions: [], shopping_list: list }) : stale()
      if (request.headers.get('If-Match') !== `"v${found.version}"`) return stale()
      // Une prise vide ne coche qu'une ligne qui ne dit pas combien acheter (0381).
      if (taken.length === 0 && found.to_buy.length > 0) return stale()
      const all = found.taken === null ? taken : summed(found.taken, taken)
      replace(key, (each) => ({ ...each, state: 'checked', taken: all, to_buy: [], checked_by: SAM.id, version: each.version + 1 }), true)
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
      list = { ...list, at_home: list.at_home.filter((each) => each.line_key !== key) }
      place(outTo, { ...found, state: 'to_buy', to_buy: found.at_home, at_home: [] })
      return HttpResponse.json({ line_key: key, outcome: 'taken_out', version: found.version })
    }),
    http.post(`${API}/shopping-lines`, async ({ request }) => {
      const item = (await request.json()) as NewItem
      await note(request, 'POST', 'shopping-lines', item)
      const key = `label:${item.name.trim().toLowerCase()}`
      if (added.get(item.id) === key || find(key)?.state === 'to_buy') return HttpResponse.json({ outcome: 'already_on_list', line_key: key, version: 0 })
      added.set(item.id, key)
      const to_buy = item.quantity == null ? [] : [item.quantity]
      list = { ...list, added_by: { ...list.added_by, [SAM.id]: { name: SAM.display_name } } }
      place(addTo, line(item.name.trim(), { line_key: key, to_buy, for: { manual: true, recipes: [] }, added_by: SAM.id }))
      return HttpResponse.json({ outcome: 'added', line_key: key, version: 0 }, { status: 201 })
    }),
    http.delete(`${API}/shopping-lines/:key`, async ({ request, params }) => {
      const key = String(params.key)
      await note(request, 'DELETE', key)
      const found = find(key)
      if (found === undefined) return HttpResponse.json({ outcome: 'already_done', recipes: [], shopping_list: list })
      if (request.headers.get('If-Match') !== `"v${found.version}"`) return stale()
      if (found.for.recipes.length > 0) {
        const recipes = found.for.recipes.map(({ recipe_id, title }) => ({ session_id: menu, recipe_id, title }))
        return HttpResponse.json({ outcome: 'remove_recipe', recipes, shopping_list: list })
      }
      list = without(key)
      return HttpResponse.json({ outcome: 'removed', recipes: [], shopping_list: list })
    }),
    http.put(`${API}/shopping-lines/:key/recurring`, async ({ request, params }) => {
      const key = String(params.key)
      const { recurring } = (await request.json()) as { recurring: boolean }
      await note(request, 'PUT', `${key}/recurring`, { recurring })
      const found = find(key)
      if (found?.recurring === recurring) return HttpResponse.json({ outcome: 'already_done', shopping_list: list })
      if (found === undefined || request.headers.get('If-Match') !== `"v${found.version}"`) return stale()
      if (!found.for.manual) return problem(409, 'pas_a_la_main', { shopping_list: list })
      replace(key, (each) => ({ ...each, recurring, version: each.version + 1 }), false)
      return HttpResponse.json({ outcome: 'set', shopping_list: list })
    }),
    http.put(`${API}/shopping-lines/:key/aisle`, async ({ request, params }) => {
      const key = String(params.key)
      const { aisle } = (await request.json()) as { aisle: Aisle }
      await note(request, 'PUT', `${key}/aisle`, { aisle })
      const found = find(key)
      if (found === undefined || request.headers.get('If-Match') !== `"v${found.version}"`) return stale()
      list = without(key)
      place(aisle, { ...found, version: found.version + 1 })
      return HttpResponse.json({ outcome: 'moved', shopping_list: list })
    }),
    http.post(`${API}/shopping-lines/:key/not-found`, async ({ request, params }) => {
      const key = String(params.key)
      const { choice } = (await request.json()) as { choice: NotFoundChoice }
      await note(request, 'POST', `${key}/not-found`, { choice })
      const answer = (outcome: string, extra: object = {}) =>
        HttpResponse.json({ outcome, proposal: null, allergies_known: null, recipes: [], ready_sessions: [], ...extra })
      const found = find(key)
      if (found === undefined) return answer('already_done')
      if (choice === 'later' && found.state === 'to_resume') return answer('already_done')
      if (found.state === 'checked' || request.headers.get('If-Match') !== `"v${found.version}"`) return stale()
      if (choice === 'later') {
        replace(key, (each) => ({ ...each, state: 'to_resume', version: each.version + 1 }), false)
        return answer('resume_later')
      }
      if (choice === 'without' && matters.includes(key)) {
        return answer('remove_recipe', { recipes: found.for.recipes.map(({ recipe_id, title }) => ({ session_id: menu, recipe_id, title })) })
      }
      if (choice === 'without_anyway' && found.for.recipes.length === 0) return problem(409, 'pas_une_recette', { shopping_list: list })
      list = without(key)
      return answer('removed', { ready_sessions: ready })
    }),
    http.post(`${API}/shopping-lines/:key/replacement-proposals`, async ({ request, params }) => {
      const key = String(params.key)
      await note(request, 'POST', `${key}/replacement-proposals`)
      const found = find(key)
      if (found === undefined || found.state === 'checked' || request.headers.get('If-Match') !== `"v${found.version}"`) return stale()
      return HttpResponse.json({ proposal: proposals[key] ?? null, allergies_known: allergiesKnown })
    }),
    http.post(`${API}/shopping-lines/:key/substitutions`, async ({ request, params }) => {
      const key = String(params.key)
      const { food_id: food } = (await request.json()) as { food_id: string }
      await note(request, 'POST', `${key}/substitutions`, { food_id: food })
      const found = find(key)
      if (found === undefined || request.headers.get('If-Match') !== `"v${found.version}"`) return stale()
      const proposal = proposals[key]
      if (proposal == null || proposal.food_id !== food) return problem(409, 'remplacant_refuse', { shopping_list: list })
      list = without(key)
      const replacement = `food:${food}`
      place(proposal.aisle, line(proposal.name, { line_key: replacement, to_buy: proposal.quantities, for: found.for, needs: found.needs }))
      return HttpResponse.json({ outcome: 'replaced', line_key: replacement, ready_sessions: ready })
    }),
    http.put(`${API}/shopping-lines/:key/at-home`, async ({ request, params }) => {
      const key = String(params.key)
      await note(request, 'PUT', `${key}/at-home`)
      if (list.at_home.some((each) => each.line_key === key)) return HttpResponse.json({ outcome: 'already_done', ready_sessions: [], shopping_list: list })
      const found = find(key)
      if (found === undefined || request.headers.get('If-Match') !== `"v${found.version}"`) return stale()
      if (found.for.recipes.length === 0) return problem(409, 'pas_une_recette', { shopping_list: list })
      list = without(key)
      list = { ...list, at_home: [...list.at_home, { ...found, state: 'at_home', at_home: found.to_buy, to_buy: [], version: found.version + 1 }] }
      return HttpResponse.json({ outcome: 'at_home', ready_sessions: ready, shopping_list: list })
    }),
    http.post(`${API}/cooking-sessions/:id/shopping-completions`, async ({ request, params }) => {
      const id = String(params.id)
      const { mode } = (await request.json()) as { mode: CompletionMode }
      await note(request, 'POST', `${id}/shopping-completions`, { mode })
      if (cooking.includes(id)) return problem(409, 'session_etat_incompatible', { state: 'cooking' })
      const left = list.aisles.flatMap((aisle) => aisle.lines).filter((each) => each.state !== 'checked' && each.needs.some((need) => need.session_id === id))
      const blocks = (each: ShoppingLine) => mode !== 'have_them' && (matters.includes(each.line_key) || (mode === 'keep_them' && each.state === 'partly'))
      for (const each of left) {
        const key = each.line_key
        if (blocks(each)) {
          if (mode === 'keep_them') replace(key, (kept) => ({ ...kept, state: 'to_resume', version: kept.version + 1 }), false)
        } else if (mode === 'keep_them') {
          replace(key, (kept) => ({ ...kept, state: 'to_resume', needs: [], for: { manual: true, recipes: [] }, version: kept.version + 1 }), false)
        } else {
          list = without(key)
          if (mode === 'have_them') list = { ...list, at_home: [...list.at_home, { ...each, state: 'at_home', at_home: [], to_buy: [], version: each.version + 1 }] }
        }
      }
      const blocking = left.filter(blocks).map((each) => each.line_key)
      return HttpResponse.json({ state: blocking.length === 0 ? 'ready' : 'shopping', blocking })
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
    /** Cette recette a quitté le menu : la liste ne la nomme plus, et une ligne qu'elle seule demandait s'en va. */
    withoutRecipe: (recipeId: string) => {
      for (const found of list.aisles.flatMap((aisle) => aisle.lines)) {
        const recipes = found.for.recipes.filter((each) => each.recipe_id !== recipeId)
        if (recipes.length === found.for.recipes.length) continue
        if (recipes.length === 0 && !found.for.manual) list = without(found.line_key)
        else replace(found.line_key, (each) => ({ ...each, for: { ...each.for, recipes }, version: each.version + 1 }), false)
      }
    },
  }
}
