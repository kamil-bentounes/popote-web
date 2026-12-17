import type { CardLabel, MealCard, MealPlan, MealSlot, Week, WeekMeal } from '../api/ressources/week'

// La semaine de Sam, dimanche 15 novembre au soir (capture de référence 07) : quatorze jours, du dimanche 8 au samedi 21, tous les
// repas « rien de prévu » sauf ceux qu'un test pose. Les identifiants sont fixes : un test les retrouve sans hasard.

export const SAM = '00000000-0000-4000-8000-0000000000a1'
export const LEA = '00000000-0000-4000-8000-0000000000a2'
export const TODAY = '2026-11-15'
const LASAGNES = '00000000-0000-4000-8000-0000000000d1'

/** Le jour `offset` jours après `from` (aujourd'hui) : `day(1)` pour demain. */
export function day(offset: number, from = TODAY): string {
  const date = new Date(`${from}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

export const portion = (short_name: string, options: { dish_id?: string; for_person_id?: string | null } = {}): MealPlan => ({
  kind: 'portion',
  dish: { dish_id: options.dish_id ?? LASAGNES, short_name, image_id: null },
  portion_id: '00000000-0000-4000-8000-0000000000f1',
  for_person_id: options.for_person_id ?? null,
  label: short_name,
})

export const other = (label: string): MealPlan => ({ kind: 'other', label })

/** Ce qu'un test pose sur un repas : qui, dans quel état, ce qui est prévu, l'étiquette de la carte. */
export interface Entry {
  people: readonly string[]
  state: MealSlot['state']
  plan?: MealPlan
  label?: CardLabel | null
  needsNoting?: boolean
  /** Passé au rattrapage (« Je ne sais plus ») : l'API ne le dit plus à noter. */
  skipped?: boolean
}

/** Un repas : une case par membre (« rien de prévu » par défaut), et une carte par plat prévu, comme les regroupe l'API. */
export function meal(kind: WeekMeal['meal'], passed: boolean, entries: readonly Entry[] = [], household: readonly string[] = [SAM, LEA]): WeekMeal {
  const entryOf = (person: string) => entries.find((entry) => entry.people.includes(person))
  return {
    meal: kind,
    passed,
    slots: household.map((person) => {
      const entry = entryOf(person)
      return {
        person_id: person,
        version: entry ? 1 : 0,
        state: entry?.state ?? 'nothing_planned',
        plan: entry?.plan ?? null,
        needs_noting:
          entry?.needsNoting ?? (passed && entry?.skipped !== true && entry?.state !== 'eaten' && entry?.state !== 'eaten_other' && entry?.state !== 'nothing_eaten'),
        set_by: entry ? person : null,
        skipped: entry?.skipped ?? false,
      }
    }),
    cards: entries.flatMap((entry): MealCard[] => {
      const plan = entry.plan
      if (plan === undefined) return []
      const person_ids = household.filter((person) => entry.people.includes(person))
      const label = entry.label ?? null
      return plan.kind === 'portion'
        ? [{ kind: 'portion', person_ids, dish_id: plan.dish.dish_id, from_other: plan.for_person_id === null ? [] : person_ids.filter((person) => person !== plan.for_person_id), label }]
        : [{ kind: 'other', person_ids, text: plan.label, label }]
    }),
  }
}

type Meals = Partial<Record<number, { lunch?: readonly Entry[]; dinner?: readonly Entry[] }>>

/**
 * La semaine, au soir d'aujourd'hui : le midi d'aujourd'hui et tous les repas d'avant sont passés. `meals` pose des repas par écart
 * au jour (`{ 3: { dinner: [...] } }` pour mercredi soir), `marked` les jours que je ne note pas.
 */
export function week(
  options: { meals?: Meals; household?: readonly string[]; lunchPassed?: boolean; marked?: readonly number[] } & Partial<Week> = {},
): Week {
  const { meals = {}, household = [SAM, LEA], lunchPassed = true, marked = [], today = TODAY, ...overrides } = options
  return {
    today,
    server_now: `${today}T19:00:00Z`,
    valid_until: `${today}T23:00:00Z`,
    me: SAM,
    people: [
      { person_id: SAM, first_name: 'Sam', color_slot: 1 },
      { person_id: LEA, first_name: 'Léa', color_slot: 2 },
    ].filter((person) => household.includes(person.person_id)),
    days: Array.from({ length: 14 }, (_, index) => {
      const offset = index - 7
      return {
        day: day(offset, today),
        editable: true,
        marked: marked.includes(offset),
        meals: [
          meal('lunch', offset < 0 || (offset === 0 && lunchPassed), meals[offset]?.lunch, household),
          meal('dinner', offset < 0, meals[offset]?.dinner, household),
        ],
      }
    }),
    bubble: { kind: 'all_set', next: null, covered_until: null },
    fresh: { count: 0, cursor: null },
    ...overrides,
  }
}
