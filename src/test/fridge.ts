import type { ColdPlace, Door, FridgeDish, FridgeView, Product } from '../api/ressources/fridge'

// Le frigo du foyer, dimanche 15 novembre à 20 h à Paris (captures de référence 33 à 36) : rien n'est posé qu'un test ne pose.

export const NOW = '2026-11-15T19:00:00Z'
export const TODAY = '2026-11-15'
export const SAM = '00000000-0000-4000-8000-0000000000a1'

let next = 0
/** Un identifiant neuf à chaque appel, sans hasard : deux plats n'ont jamais la même clé. */
const id = (prefix: string) => `00000000-0000-4000-8000-${prefix}${String((next += 1)).padStart(12 - prefix.length, '0')}`

export function dish(short_name: string, overrides: Partial<FridgeDish> = {}): FridgeDish {
  return {
    dish_id: id('d'),
    image_id: null,
    portions: 4,
    short_name,
    take_out: null,
    to_discard: 0,
    urgency: { code: 'days_left', days: 4 },
    ...overrides,
  }
}

export function product(label: string, overrides: Partial<Product> = {}): Product {
  return { product_id: id('e'), label, quantity: null, unit: null, due_on: null, to_check: false, ...overrides }
}

const place = (overrides: Partial<ColdPlace> = {}): ColdPlace => ({ dishes: [], products: [], ...overrides })

export const portionIds = (count: number) => Array.from({ length: count }, () => id('f'))

/** La porte d'un frigo bien rangé : « 22 parts, 4 plats ». */
export const door = (overrides: Partial<Door> = {}): Door => ({
  state: 'ok',
  portions: 22,
  dishes: 4,
  single_dish: null,
  to_discard: 0,
  to_take_out: 0,
  ...overrides,
})

export function fridgeView(
  options: { fridge?: Partial<ColdPlace>; freezer?: Partial<ColdPlace>; pantry?: readonly Product[] } & Partial<FridgeView> = {},
): FridgeView {
  const { fridge, freezer, pantry = [], ...overrides } = options
  return {
    server_now: NOW,
    door: door(),
    bubble: { kind: 'all_fresh' },
    places: { fridge: place(fridge), freezer: place(freezer), pantry: { products: [...pantry] } },
    ...overrides,
  }
}
