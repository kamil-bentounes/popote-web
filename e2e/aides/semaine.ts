import type { BrowserContext } from '@playwright/test'

// L'API simulée de l'écran Semaine : Sam et Léa, dimanche 15 novembre au soir, la semaine de la capture de référence 07.

const MOI = { id: '00000000-0000-4000-8000-0000000000a1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const SAM = MOI.id
const LEA = '00000000-0000-4000-8000-0000000000a2'
const TODAY = '2026-11-15'

function day(offset: number) {
  const date = new Date(`${TODAY}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

const dish = (short_name: string, dish_id: string) => ({ kind: 'portion', dish: { dish_id, short_name, image_id: null }, portion_id: dish_id, for_person_id: null, label: short_name })

/** Un repas : les deux mangent `plan` (avec l'étiquette `label`), ou rien n'est prévu. */
function meal(kind: 'lunch' | 'dinner', passed: boolean, plan: ReturnType<typeof dish> | null = null, label: object | null = null) {
  return {
    meal: kind,
    passed,
    slots: [SAM, LEA].map((person_id) => ({
      person_id,
      version: plan ? 1 : 0,
      state: plan ? 'planned' : 'nothing_planned',
      plan,
      needs_noting: passed,
      set_by: plan ? SAM : null,
      skipped: false,
    })),
    cards: plan ? [{ kind: 'portion', person_ids: [SAM, LEA], dish_id: plan.dish.dish_id, from_other: [], label }] : [],
  }
}

const LASAGNES = dish('Lasagnes', '00000000-0000-4000-8000-0000000000d1')
const GRATIN = dish('Gratin', '00000000-0000-4000-8000-0000000000d2')
const CURRY = dish('Curry', '00000000-0000-4000-8000-0000000000d3')
const DINNERS: Record<number, [ReturnType<typeof dish>, object | null]> = {
  0: [LASAGNES, null],
  1: [LASAGNES, null],
  2: [GRATIN, { code: 'to_take_out', day: day(1) }],
  3: [CURRY, { code: 'to_take_out', day: day(2) }],
  4: [CURRY, { code: 'to_take_out', day: day(2) }],
}

export const SEMAINE = {
  today: TODAY,
  server_now: `${TODAY}T19:00:00Z`,
  valid_until: `${TODAY}T23:00:00Z`,
  me: SAM,
  people: [
    { person_id: SAM, first_name: 'Sam', color_slot: 1 },
    { person_id: LEA, first_name: 'Léa', color_slot: 2 },
  ],
  days: Array.from({ length: 14 }, (_, index) => {
    const offset = index - 7
    const dinner = DINNERS[offset]
    return {
      day: day(offset),
      editable: true,
      marked: false,
      meals: [meal('lunch', offset <= 0), dinner ? meal('dinner', offset < 0, ...dinner) : meal('dinner', offset < 0)],
    }
  }),
  bubble: { kind: 'empty_meal_ahead', empty: { day: day(2), meal: 'lunch' }, next_planned: { day: TODAY, meal: 'dinner', plan: LASAGNES } },
  fresh: { count: 0, cursor: null },
}

export async function simuleLApi(context: BrowserContext) {
  await context.route('**/api/**', async (route) => {
    const chemin = new URL(route.request().url()).pathname
    if (chemin === '/api/v1/me') return route.fulfill({ json: MOI })
    if (chemin === '/api/v1/me/week') return route.fulfill({ json: SEMAINE })
    return route.fulfill({ status: 404, contentType: 'application/problem+json', json: { title: 'x', code: 'introuvable' } })
  })
}
