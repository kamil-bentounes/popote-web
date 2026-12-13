import type { BrowserContext } from '@playwright/test'
import { SEMAINE } from './semaine.ts'

// L'API simulée de l'écran Frigo : le frigo de Sam et Léa, dimanche 15 novembre au soir (captures de référence 33 à 36), et leur
// semaine, où mène « Voir la semaine ».

const SAM = '00000000-0000-4000-8000-0000000000a1'
const LEA = '00000000-0000-4000-8000-0000000000a2'
const MOI = { id: SAM, email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }

const dish = (dish_id: string, short_name: string, portions: number, urgency: object, extra: object = {}) => ({
  dish_id: `00000000-0000-4000-8000-0000000000${dish_id}`,
  image_id: null,
  portions,
  short_name,
  take_out: null,
  to_discard: 0,
  urgency,
  ...extra,
})

const product = (product_id: string, label: string, quantity: number | null = null, unit: string | null = null, to_check = false) => ({
  product_id: `00000000-0000-4000-8000-0000000000${product_id}`,
  label,
  quantity,
  unit,
  due_on: null,
  to_check,
})

export const FRIGO = {
  server_now: '2026-11-15T19:00:00Z',
  door: { state: 'to_discard', portions: 9, dishes: 3, single_dish: null, to_discard: 2, to_take_out: 0 },
  bubble: { kind: 'discard', dish_id: '00000000-0000-4000-8000-0000000000d1', portion_ids: ['00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000f2'], dish_short_name: 'lasagnes', due_on: '2026-11-14', origin: 'fridge', taken_out_on: null },
  places: {
    fridge: {
      dishes: [
        dish('d1', 'lasagnes', 2, { code: 'to_discard', since: '2026-11-14' }, { to_discard: 2 }),
        dish('d2', 'gratin', 1, { code: 'eat_today' }),
        dish('d3', 'chili', 4, { code: 'days_left', days: 4 }),
        dish('d4', 'soupe de potiron', 4, { code: 'finish_within', days: 2 }),
      ],
      products: [product('e1', 'Épinards', 800, 'g'), product('e2', 'Skyr', 3, 'pots', true), product('e3', 'Beurre'), product('e4', 'Œufs', 6)],
    },
    freezer: {
      dishes: [
        dish('d5', 'curry', 4, { code: 'freezer_until', until: '2027-02-13' }, { take_out: { count: 2, day: '2026-11-16' } }),
        dish('d6', 'bolognaise', 6, { code: 'freezer_until', until: '2027-01-08' }),
      ],
      products: [product('e5', 'Petits pois', 1, 'kg')],
    },
    pantry: { products: [product('e6', 'Riz', 1, 'kg'), product('e7', 'Pâtes', 500, 'g'), product('e8', 'Huile d’olive'), product('e9', 'Lentilles', 2, 'sachets'), product('ea', 'Farine')] },
  },
}

const FOYER = {
  id: 'f1',
  name: 'Foyer de Sam et Léa',
  seats: 2,
  members: [
    { id: SAM, first_name: 'Sam', role: 'owner', is_me: true },
    { id: LEA, first_name: 'Léa', role: 'member', is_me: false },
  ],
}

const ALLOWED = { eat: true, freeze: 'no', take_out: true, discard: true, correct: false, remove: true, ate_expired: false }
const part = (portion_id: string, for_person_id: string | null, extra: object = {}) => ({
  portion_id: `00000000-0000-4000-8000-0000000000${portion_id}`,
  version: 1,
  for_person_id,
  grams: 324,
  kcal: 480,
  protein_g: 28,
  place: 'freezer',
  state: 'freezer',
  due_on: '2027-02-13',
  urgency: { code: 'freezer_until', until: '2027-02-13' },
  planned_on: null,
  allowed: ALLOWED,
  ...extra,
})

/** La fiche du curry : quatre parts au congélateur, deux prévues demain soir. */
export const CURRY = {
  dish: { dish_id: FRIGO.places.freezer.dishes[0]!.dish_id, label: 'Curry de lentilles', short_name: 'curry', image_id: null, recipe_id: null, bought: false, cooked_on: '2026-11-12' },
  portions: [
    part('c1', SAM, { planned_on: { day: '2026-11-16', meal: 'dinner', person_id: SAM, slot_version: 2 } }),
    part('c2', LEA, { grams: 255, kcal: 380, protein_g: 22, planned_on: { day: '2026-11-16', meal: 'dinner', person_id: LEA, slot_version: 2 } }),
    part('c3', SAM),
    part('c4', null, { grams: 300, kcal: 450, protein_g: 25 }),
  ],
}

export async function simuleLApi(context: BrowserContext) {
  await context.route('**/api/**', async (route) => {
    const chemin = new URL(route.request().url()).pathname
    if (chemin === '/api/v1/me') return route.fulfill({ json: MOI })
    if (chemin === '/api/v1/me/fridge') return route.fulfill({ json: FRIGO })
    if (chemin === '/api/v1/me/week') return route.fulfill({ json: SEMAINE })
    if (chemin === '/api/v1/household') return route.fulfill({ json: FOYER })
    if (chemin === `/api/v1/dishes/${CURRY.dish.dish_id}`) return route.fulfill({ json: CURRY })
    return route.fulfill({ status: 404, contentType: 'application/problem+json', json: { title: 'x', code: 'introuvable' } })
  })
}
