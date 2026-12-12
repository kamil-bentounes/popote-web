import type { PlacementProposal, ProposedAssignment } from '../api/ressources/placement'
import { day, LEA, SAM } from './week'

// Les propositions de placement des tests : des plats aux identifiants fixes, des parts numérotées, aucune date tirée au hasard.

export const DISHES = {
  lasagnes: { dish_id: '00000000-0000-4000-8000-0000000000d1', short_name: 'lasagnes' },
  gratin: { dish_id: '00000000-0000-4000-8000-0000000000d2', short_name: 'gratin' },
  curry: { dish_id: '00000000-0000-4000-8000-0000000000d3', short_name: 'curry' },
  chili: { dish_id: '00000000-0000-4000-8000-0000000000d4', short_name: 'chili' },
} as const

/** Une part posée sur un repas, `offset` jours après aujourd'hui : pour Sam, une part pour personne, du frigo, au soir. */
export function assignment(offset: number, dish: keyof typeof DISHES, options: Partial<ProposedAssignment> = {}): ProposedAssignment {
  const placed: ProposedAssignment = {
    day: day(offset),
    meal: 'dinner',
    person_id: SAM,
    slot_version: 0,
    portion_id: '',
    portion_version: 1,
    dish: DISHES[dish],
    portion_state: 'fridge',
    kind: 'none',
    for_person_id: null,
    ...options,
  }
  // Une part par mangeur et par repas : l'identifiant s'en déduit, le même d'un appel à l'autre.
  const seed = [offset, placed.meal === 'lunch' ? 1 : 2, placed.person_id.slice(-2), placed.dish.dish_id.slice(-2)].join('')
  return { ...placed, portion_id: options.portion_id ?? `00000000-0000-4000-8000-${seed.padStart(12, '0')}` }
}

/** Le même plat pour Sam et Léa au même repas, comme le serveur les pose quand il le peut. */
export const together = (offset: number, dish: keyof typeof DISHES, options: Partial<ProposedAssignment> = {}) => [
  assignment(offset, dish, options),
  assignment(offset, dish, { ...options, person_id: LEA }),
]

/** Le tableau de la spec (§ 5.1) : lasagnes dimanche et lundi, gratin mardi, curry du congélateur mercredi et jeudi. */
export function proposal(overrides: Partial<PlacementProposal> = {}): PlacementProposal {
  return {
    state: 'ready',
    defaults_for: [],
    assignments: [
      ...together(0, 'lasagnes'),
      ...together(1, 'lasagnes'),
      ...together(2, 'gratin'),
      ...together(3, 'curry', { portion_state: 'freezer' }),
      ...together(4, 'curry', { portion_state: 'freezer' }),
    ],
    left_free: [],
    wont_last: [],
    horizon: day(6),
    fresh_cursor: 'curseur-1',
    ...overrides,
  }
}
