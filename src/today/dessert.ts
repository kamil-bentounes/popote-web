import type { EditableFood } from '../api/ressources/foods'
import type { Habit, HabitDosage } from '../api/ressources/habits'
import type { Today } from '../api/ressources/today'
import type { Phrase } from '../textes/budget'
import { today as texts } from '../textes/today'

// Le dessert dosé (spec § 5.3) : les lignes d'une habitude, leurs pas, et leurs valeurs calculées comme l'API les comptera.

/** Une ligne du bloc de dosage : l'aliment, son pas (5 g ou une pièce), la quantité habituelle et celle choisie. */
export interface DessertLine {
  foodId: string
  name: string
  unit: string
  step: number
  usual: number
  quantity: number
}

/** Les bornes d'une quantité que l'API accepte : 5 000 g, ou 20 pièces. */
const maximumOf = (unit: string) => (unit === 'g' ? 5000 : 20)

/** Utilisable : chaque aliment de l'habitude existe encore, tel qu'à l'enregistrement. */
export const isUsable = (habit: Habit) => habit.items.every((item) => item.available && item.food_id !== null)

export function dosedLines(dosage: HabitDosage): DessertLine[] {
  return dosage.items.map((item) => ({ foodId: item.food_id, name: item.name, unit: item.unit, step: item.step, usual: item.usual_quantity, quantity: item.quantity }))
}

/** Les quantités habituelles, quand Popote se repose et ne dose plus. */
export function usualLines(habit: Habit): DessertLine[] {
  return habit.items.flatMap((item) =>
    item.food_id === null ? [] : [{ foodId: item.food_id, name: item.name, unit: item.unit, step: item.step, usual: item.usual_quantity, quantity: item.usual_quantity }],
  )
}

/** Un pas de plus ou de moins, entre un pas (retirer la ligne n'est pas doser) et le plus que l'API accepte. */
export const canStep = (line: DessertLine, direction: 1 | -1) =>
  direction === 1 ? line.quantity + line.step <= maximumOf(line.unit) : line.quantity - line.step >= line.step

/**
 * Les valeurs d'une ligne, arrondies comme l'API les arrondit par ligne : l'énergie à l'unité, les protéines au dixième, demi vers
 * le haut. Ce sont elles que la journée additionnera.
 */
export function valuesOf(line: DessertLine, food: EditableFood) {
  const grams = line.unit === 'g' ? line.quantity : line.quantity * food.unit_g
  return { kcal: Math.round((food.per_100g.kcal * grams) / 100), protein: Math.round((food.per_100g.protein_g * grams) / 10) / 10 }
}

/** La valeur de référence d'une ligne : les protéines d'une pièce, ou de 100 g. */
export function referenceOf(line: DessertLine, food: EditableFood): string {
  const protein = line.unit === 'g' ? food.per_100g.protein_g : (food.per_100g.protein_g * food.unit_g) / 100
  return texts.dessert.reference(protein, line.unit)
}

/** La phrase de Popote, seulement quand elle a baissé une ligne et que le dessert tient dans le reste du jour. */
export function proposalOf(dosage: HabitDosage) {
  if (dosage.mode !== 'adjusted' || !dosage.fits) return null
  return texts.dessert.proposal(
    dosage.items.map((item) => ({
      quantity: texts.dessert.quantity(item.quantity, item.unit),
      name: item.name,
      usual: item.quantity === item.usual_quantity ? null : item.usual_quantity,
    })),
  )
}

/** La bulle à l'appui sur « + Dessert » : ce qui reste de la journée. */
export function offerPhrase({ goals_set: goalsSet, energy, protein }: Today['journey']): Phrase {
  if (!goalsSet || energy.goal === null) return texts.dessert.offer.noGoals
  if (energy.value >= energy.goal) return texts.dessert.offer.reached
  // Au gramme près, arrondi vers le haut, comme la bulle d'un repas noté : il ne manque jamais « 0 g ».
  const proteinLeft = protein.goal !== null && protein.value < protein.goal ? Math.ceil(protein.goal - protein.value) : null
  return texts.dessert.offer.left(Math.round(energy.goal - energy.value), proteinLeft)
}

/** La bulle, le dessert noté. */
export function dessertNotedPhrase({ journey, meal }: Today): Phrase {
  const { goals_set: goalsSet, energy } = journey
  return goalsSet && energy.goal !== null && energy.value === energy.goal ? texts.dessert.exact(energy.goal, meal) : texts.dessert.noted
}
