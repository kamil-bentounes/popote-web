import { useQuery } from '@tanstack/react-query'
import { fridgeOptions, type FridgeView } from '../api/ressources/fridge'
import { habitsOptions } from '../api/ressources/habits'
import { isUsable } from './dessert'
import { usePopoteResting } from './usePopoteView'

/** Les plats du frigo qu'un repas de ce jour peut prendre : une part cuite après lui, le serveur la refuserait. */
export const dishesEatableOn = (fridge: FridgeView, day: string) =>
  fridge.places.fridge.dishes.filter((dish) => dish.portions > 0 && !(dish.cooked_on !== null && dish.cooked_on > day))

/**
 * Popote au repos, une saisie n'offre que ce qui se note sans elle (« Aujourd'hui » § 8) : les habitudes utilisables et, quand elle
 * propose les plats du frigo (`dishesOn`, le jour du repas visé), ceux de ce jour-là. Sans rien de cela, elle ne mènerait qu'à un
 * champ éteint : qui l'offrirait se tait, ou dit que Popote se repose. Tant qu'une réponse manque, la saisie reste offerte.
 */
export function useNothingToSay(dishesOn: string | null): boolean {
  const resting = usePopoteResting()
  const habits = useQuery({ ...habitsOptions, enabled: resting, select: (all) => all.some(isUsable) })
  const dishes = useQuery({
    ...fridgeOptions(null),
    enabled: resting && dishesOn !== null,
    select: (fridge) => dishesOn !== null && dishesEatableOn(fridge, dishesOn).length > 0,
  })
  return resting && habits.data === false && (dishesOn === null || dishes.data === false)
}
