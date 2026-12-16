import type { BrowserContext } from '@playwright/test'
import { QUIET_POPOTE } from './popote.ts'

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

/** Le détail d'aujourd'hui pour Sam (§ 6) : ses jauges, un yaourt à midi, les lasagnes prévues ce soir, une pomme estimée hors des repas. */
export const AUJOURDHUI = {
  person_id: SAM,
  day: TODAY,
  future: false,
  editable: true,
  complete: false,
  marked: false,
  gauges: { energy_kcal: 1850, protein_g: 96, goal: { energy_kcal: 2400, protein_g: 160 } },
  blocks: {
    lunch: {
      meal: { person_id: SAM, version: 1, state: 'eaten', needs_noting: false, plan: null, set_by: null, skipped: false },
      lines: [
        {
          line_id: '00000000-0000-4000-8000-0000000000c1',
          kind: 'food',
          provenance: 'known_food',
          label: 'yaourt nature',
          quantity: { amount: 2, unit: 'pot' },
          kcal: 120,
          protein_g: 8,
          estimated: false,
          values_unknown: false,
          entry_id: '00000000-0000-4000-8000-0000000000b1',
          line_version: 1,
          editable: true,
        },
      ],
    },
    dinner: { meal: SEMAINE.days[7]!.meals[1]!.slots[0], lines: [] },
    rest: {
      lines: [
        {
          line_id: '00000000-0000-4000-8000-0000000000c2',
          kind: 'food',
          provenance: 'estimate',
          label: 'pomme',
          quantity: { amount: 150, unit: 'g' },
          kcal: 78,
          protein_g: 0.4,
          estimated: true,
          values_unknown: false,
          entry_id: '00000000-0000-4000-8000-0000000000b2',
          line_version: 1,
          editable: true,
        },
      ],
    },
  },
  server_now: `${TODAY}T19:00:00Z`,
}

/** La même semaine, dîners à venir encore vides, et dix parts toutes fraîches que Popote propose de placer (§ 5.1). */
const VIDE = {
  ...SEMAINE,
  days: SEMAINE.days.map((weekDay, index) => ({ ...weekDay, meals: [weekDay.meals[0], meal('dinner', index - 7 < 0)] })),
  bubble: { kind: 'fresh_portions', count: 10 },
  fresh: { count: 10, cursor: 'curseur-1' },
}

/** Le tableau de la spec (§ 5.1) : les mêmes plats que la semaine de référence, posés pour les deux. */
const PROPOSITION = {
  state: 'ready',
  defaults_for: [],
  assignments: Object.entries(DINNERS).flatMap(([offset, [plan]]) =>
    [SAM, LEA].map((person_id) => ({
      day: day(Number(offset)),
      meal: 'dinner',
      person_id,
      slot_version: 0,
      portion_id: `00000000-0000-4000-8000-00000000${offset}0${person_id.slice(-2)}`,
      portion_version: 1,
      dish: { dish_id: plan.dish.dish_id, short_name: plan.dish.short_name },
      portion_state: plan === CURRY ? 'freezer' : 'fridge',
      kind: 'none',
      for_person_id: null,
    })),
  ),
  left_free: [],
  wont_last: [],
  horizon: day(6),
  fresh_cursor: 'curseur-1',
}

export type Envoi = { chemin: string; cle: string | null; corps: unknown }

/**
 * L'API du placement : tant qu'aucun choix des repas n'est noté, la proposition le demande, ensuite elle est prête ; le placement
 * écrit rend la semaine de référence. Rend les écritures reçues.
 */
export async function simuleLePlacement(context: BrowserContext) {
  const envois: Envoi[] = []
  let repasChoisis: unknown = null
  let place = false
  await context.route('**/api/**', async (route) => {
    const requete = route.request()
    const chemin = new URL(requete.url()).pathname.replace('/api/v1', '')
    if (requete.method() !== 'GET') envois.push({ chemin, cle: await requete.headerValue('Idempotency-Key'), corps: requete.postDataJSON() })
    if (chemin === '/me') return route.fulfill({ json: MOI })
    if (chemin === '/me/week') return route.fulfill({ json: place ? SEMAINE : VIDE })
    if (chemin === '/me/placement-proposal') {
      return route.fulfill({ json: repasChoisis === null ? { ...PROPOSITION, state: 'needs_meals', assignments: [] } : PROPOSITION })
    }
    if (chemin === '/me/placement-settings') {
      if (requete.method() === 'PUT') repasChoisis = (requete.postDataJSON() as { fill_meals: unknown }).fill_meals
      return route.fulfill({ json: { fill_meals: repasChoisis } })
    }
    if (chemin === '/me/placements') {
      place = true
      const { today, server_now, valid_until, people } = SEMAINE
      const days = SEMAINE.days.filter((weekDay) => weekDay.day >= TODAY && weekDay.day <= day(6))
      const week_patch = { today, server_now, valid_until, people, days, bubble: { kind: 'all_set', next: null, covered_until: null } }
      return route.fulfill({ status: 201, json: { outcome: 'done', week_patch, fresh: { count: 0, cursor: 'curseur-2' } } })
    }
    const popote = QUIET_POPOTE[new URL(requete.url()).pathname]
    if (popote !== undefined) return route.fulfill({ json: popote })
    return route.fulfill({ status: 404, contentType: 'application/problem+json', json: { title: 'x', code: 'introuvable' } })
  })
  return envois
}

export async function simuleLApi(context: BrowserContext) {
  await context.route('**/api/**', async (route) => {
    const chemin = new URL(route.request().url()).pathname
    if (chemin === '/api/v1/me') return route.fulfill({ json: MOI })
    if (chemin === '/api/v1/me/week') return route.fulfill({ json: SEMAINE })
    if (chemin in QUIET_POPOTE) return route.fulfill({ json: QUIET_POPOTE[chemin] })
    return route.fulfill({ status: 404, contentType: 'application/problem+json', json: { title: 'x', code: 'introuvable' } })
  })
}

/**
 * L'API d'un repas changé (§ 5.2) : la semaine de référence et le détail d'aujourd'hui, deux plats libres pour mardi soir (le gratin au frigo, le curry au
 * congélateur) ; poser le curry mardi soir rend la semaine relue, et ce qu'il entraîne ; déplacer un repas pose le gratin de mardi
 * soir mercredi midi. Rend les écritures reçues.
 */
export async function simuleLesRepas(context: BrowserContext) {
  const envois: Envoi[] = []
  await context.route('**/api/**', async (route) => {
    const requete = route.request()
    const chemin = new URL(requete.url()).pathname.replace('/api/v1', '')
    if (requete.method() !== 'GET') envois.push({ chemin, cle: await requete.headerValue('Idempotency-Key'), corps: requete.postDataJSON() })
    if (chemin === '/me') return route.fulfill({ json: MOI })
    if (chemin === '/me/week') return route.fulfill({ json: SEMAINE })
    if (chemin === `/days/${TODAY}`) return route.fulfill({ json: AUJOURDHUI })
    if (chemin === '/meal-choices') {
      const choix = (plan: ReturnType<typeof dish>, place: string, take_out_on: string | null) => ({
        dish: plan.dish,
        portion_id: `${plan.dish.dish_id.slice(0, -2)}e1`,
        place,
        portions: 4,
        due_on: day(5),
        urgency: { code: 'days_left', days: 5 },
        take_out_on,
        still_frozen: false,
      })
      return route.fulfill({ json: { choices: [choix(GRATIN, 'fridge', null), choix(CURRY, 'freezer', day(1))] } })
    }
    if (chemin === '/meal-changes') {
      const { today, server_now, valid_until, people, bubble } = SEMAINE
      const days = SEMAINE.days
        .filter((weekDay) => weekDay.day >= TODAY && weekDay.day <= day(6))
        .map((weekDay) => (weekDay.day === day(2) ? { ...weekDay, meals: [weekDay.meals[0], meal('dinner', false, CURRY, { code: 'to_take_out', day: day(1) })] } : weekDay))
      return route.fulfill({
        status: 201,
        json: {
          outcome: 'done',
          meals: [{ day: day(2), meal: 'dinner' }],
          consequences: [
            { code: 'take_out_needed', dish_id: CURRY.dish.dish_id, day: day(2), meal: 'dinner', take_out_on: day(1) },
            ...[SAM, LEA].map((person_id) => ({ code: 'part_released', dish_id: GRATIN.dish.dish_id, person_id })),
          ],
          week_patch: { today, server_now, valid_until, people, days, bubble },
        },
      })
    }
    if (chemin === '/meal-moves') {
      const { today, server_now, valid_until, people, bubble } = SEMAINE
      const days = SEMAINE.days
        .filter((weekDay) => weekDay.day >= TODAY && weekDay.day <= day(6))
        .map((weekDay) =>
          weekDay.day === day(2)
            ? { ...weekDay, meals: [weekDay.meals[0], meal('dinner', false)] }
            : weekDay.day === day(3)
              ? { ...weekDay, meals: [meal('lunch', false, GRATIN), weekDay.meals[1]] }
              : weekDay,
        )
      return route.fulfill({
        status: 201,
        json: {
          outcome: 'done',
          meals: [
            { day: day(2), meal: 'dinner' },
            { day: day(3), meal: 'lunch' },
          ],
          consequences: [],
          week_patch: { today, server_now, valid_until, people, days, bubble },
        },
      })
    }
    const popote = QUIET_POPOTE[new URL(requete.url()).pathname]
    if (popote !== undefined) return route.fulfill({ json: popote })
    return route.fulfill({ status: 404, contentType: 'application/problem+json', json: { title: 'x', code: 'introuvable' } })
  })
  return envois
}
