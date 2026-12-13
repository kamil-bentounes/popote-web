import type { MyGoals } from '../../api/ressources/goals'

export type Aim = 'keep' | 'lose' | 'muscle'
export type Activity = 'low' | 'some' | 'high'

export interface Answers {
  aim: Aim
  activity: Activity
  /** En kilos, de `WEIGHT.min` à `WEIGHT.max`. */
  weight: number
}

export type Limit = 'minimum' | 'maximum'

export interface Suggestion {
  energy: number
  protein: number
  /** Les bornes qu'a touchées le calcul, que Popote dit sous la proposition. */
  limits: Limit[]
}

/** Le compteur du poids (§ 5.1). */
export const WEIGHT = { min: 35, max: 200, start: 70 } as const

// Spec § 5.1 : ces coefficients et ces planchers ne sont écrits qu'ici.
const ENERGY_PER_KG: Record<Activity, number> = { low: 28, some: 31, high: 35 }
const PROTEIN_PER_KG: Record<Aim, number> = { keep: 1.6, lose: 1.8, muscle: 2 }
const LOSE_FACTOR = 0.85
const LOSE_FLOOR_KCAL = 1500
const MUSCLE_FACTOR = 1.1
const ENERGY_ROUNDING = 100
const PROTEIN_ROUNDING = 5

/** À la valeur la plus proche, la moitié vers le haut : 2 150 donne 2 200. */
export const roundHalfUp = (value: number, unit: number) => Math.floor(value / unit + 0.5) * unit

/**
 * « Aide-moi à choisir », calculé dans le navigateur : le poids et les réponses ne quittent jamais l'appareil (§ 5.1). Un repère pour un
 * adulte, ramené dans les bornes des objectifs que rend l'API ; le serveur les vérifie encore à l'enregistrement.
 */
export function suggestGoals({ aim, activity, weight }: Answers, bounds: MyGoals['bounds']): Suggestion {
  const limits = new Set<Limit>()
  const keep = weight * ENERGY_PER_KG[activity]
  let energy = keep
  if (aim === 'muscle') energy = keep * MUSCLE_FACTOR
  if (aim === 'lose') {
    const lighter = keep * LOSE_FACTOR
    if (lighter < LOSE_FLOOR_KCAL) limits.add('minimum')
    // « Perdre un peu » ne dépasse jamais « Tenir mon poids », même relevé au plancher.
    energy = Math.min(Math.max(lighter, LOSE_FLOOR_KCAL), keep)
  }
  const clamp = (value: number, { min, max }: { min: number; max: number }) => {
    if (value < min) limits.add('minimum')
    if (value > max) limits.add('maximum')
    return Math.min(Math.max(value, min), max)
  }
  return {
    energy: clamp(roundHalfUp(energy, ENERGY_ROUNDING), bounds.energy_kcal),
    protein: clamp(roundHalfUp(weight * PROTEIN_PER_KG[aim], PROTEIN_ROUNDING), bounds.protein_g),
    limits: (['minimum', 'maximum'] as const).filter((limit) => limits.has(limit)),
  }
}
