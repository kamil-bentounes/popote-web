import type { MealMoment, PartTakenBubble, Week } from '../../api/ressources/week'

/** Le remplacement que la bulle propose : la part que le serveur a choisie, pour mon premier repas perdu, et la version lue de ma case. */
export interface Replacement {
  lost: MealMoment
  dish: NonNullable<PartTakenBubble['replacement']>
  slotVersion: number
}

/** `null` sans remplacement, ou quand le repas perdu n'est plus dans la semaine lue : rien ne s'y écrirait. */
export function replacementOf({ days, me }: Week, { lost_meals: [lost], replacement }: PartTakenBubble): Replacement | null {
  if (replacement === null || lost === undefined) return null
  const slot = days
    .find((weekDay) => weekDay.day === lost.day)
    ?.meals.find((weekMeal) => weekMeal.meal === lost.meal)
    ?.slots.find((candidate) => candidate.person_id === me)
  return slot === undefined ? null : { lost, dish: replacement, slotVersion: slot.version }
}
