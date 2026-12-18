import type { DishDetail, DishPortion } from '../api/ressources/dish'
import type { ColdPlace, Door, FridgeDish, FridgeView, Product } from '../api/ressources/fridge'
import type { Foyer } from '../api/ressources/foyer'

// Le frigo du foyer, dimanche 15 novembre à 20 h à Paris (captures de référence 33 à 36) : rien n'est posé qu'un test ne pose.

export const NOW = '2026-11-15T19:00:00Z'
export const TODAY = '2026-11-15'
export const SAM = '00000000-0000-4000-8000-0000000000a1'
export const LEA = '00000000-0000-4000-8000-0000000000a2'

/** Le foyer de Sam (qui lit) et Léa. */
export const HOUSEHOLD: Foyer = {
  id: 'f1',
  name: 'Foyer de Sam et Léa',
  custom_name: null,
  name_version: 0,
  seats: 2,
  members: [
    { id: SAM, first_name: 'Sam', role: 'owner', is_me: true, color_slot: 1 },
    { id: LEA, first_name: 'Léa', role: 'member', is_me: false, color_slot: 2 },
  ],
}

let next = 0
/** Un identifiant neuf à chaque appel, sans hasard : deux plats n'ont jamais la même clé. */
const id = (prefix: string) => `00000000-0000-4000-8000-${prefix}${String((next += 1)).padStart(12 - prefix.length, '0')}`

export function dish(short_name: string, overrides: Partial<FridgeDish> = {}): FridgeDish {
  return {
    dish_id: id('d'),
    image_id: null,
    cooked_on: '2026-11-15',
    portions: 4,
    short_name,
    take_out: null,
    to_discard: 0,
    urgency: { code: 'days_left', days: 4 },
    ...overrides,
  }
}

export function product(label: string, overrides: Partial<Product> = {}): Product {
  return { product_id: id('e'), label, quantity: null, unit: null, due_on: null, to_check: false, version: 1, ...overrides }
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

/** Une part de Sam au frigo, cuite dimanche 15 : bonne jusqu'à mercredi soir, prévue nulle part. */
export function dishPortion(overrides: Partial<DishPortion> = {}): DishPortion {
  return {
    portion_id: id('f'),
    version: 1,
    for_person_id: SAM,
    cooked_on: '2026-11-15',
    grams: 324,
    kcal: 480,
    protein_g: 28,
    values_unknown: false,
    values_estimated: false,
    place: 'fridge',
    state: 'fridge',
    due_on: '2026-11-19',
    urgency: { code: 'days_left', days: 4 },
    planned_on: null,
    allowed: { eat: true, freeze: 'yes', take_out: false, discard: true, correct: true, remove: true, ate_expired: false },
    take_out_releases_meal: false,
    ...overrides,
  }
}

/** La fiche d'un plat cuisiné dimanche 15, et ses parts (une de Sam, par défaut). */
export function dishDetail(short_name: string, options: { dish?: Partial<DishDetail['dish']>; portions?: readonly DishPortion[] } = {}): DishDetail {
  return {
    dish: { dish_id: id('d'), label: short_name, short_name, image_id: null, recipe_id: null, bought: false, cooked_on: '2026-11-15', ...options.dish },
    portions: [...(options.portions ?? [dishPortion()])],
  }
}
