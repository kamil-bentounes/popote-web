import type { Today } from '../api/ressources/today'

// L'accueil de Sam, vendredi 13 novembre au soir (capture de référence 08) : des lasagnes prévues, sept jours de suite, rien à faire.

export function todayState(overrides: Partial<Today> = {}): Today {
  return {
    day: '2026-11-13',
    meal: 'dinner',
    greeting: 'evening',
    valid_until: '2026-11-13T23:00:00Z',
    person: { first_name: 'Sam', color_slot: 1 },
    streak: { days: 7, counts_today: true },
    meal_row: {
      state: 'planned',
      dish: { name: 'Lasagnes aux légumes', short_name: 'lasagnes', image_id: null, portion_id: '00000000-0000-4000-8000-0000000000d1' },
      label: null,
      last_entry: null,
      other_ate_planned: null,
    },
    journey: { goals_set: true, energy: { value: 1240, goal: 2000 }, protein: { value: 68, goal: 120 } },
    chore: null,
    worlds: {
      week: { state: 'upcoming', next: [{ day: '2026-11-14', meal: 'lunch', kind: 'portion', short_name: 'chili' }, { day: '2026-11-14', meal: 'dinner', kind: 'portion', short_name: 'curry' }] },
      fridge: { state: 'to_take_out', portions: 18, dishes: 2, to_take_out: 2, to_discard: 0, single_dish: null },
      budget: { state: 'remaining', remaining_cents: 115_000, month: '2026-11' },
      kitchen: { state: 'new_session', highlight: false, suggested_day: '2026-11-15' },
    },
    popote: { available: true, back_at: null },
    ...overrides,
  }
}
