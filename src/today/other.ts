import type { DishDetail, DishPortion } from '../api/ressources/dish'
import type { MealChoice } from '../api/ressources/meals'
import type { StockDishChoice, Today } from '../api/ressources/today'
import type { Phrase } from '../textes/budget'
import { today as texts } from '../textes/today'

const SHORTCUTS = 3

/** Les raccourcis de « Qu'as-tu mangé ? » : les autres plats du frigo, dans l'ordre du serveur (le plus pressé d'abord), trois au plus. */
export const otherDishes = (choices: MealChoice[], planned: string | undefined) =>
  choices.filter((choice) => choice.place === 'fridge' && choice.dish.short_name !== planned).slice(0, SHORTCUTS)

// Le lieu et l'état d'une part du frigo, comme la base groupe les barquettes ; une part à jeter ne se mange plus.
const STOCK: Partial<Record<DishPortion['state'], Pick<StockDishChoice, 'location' | 'state'>>> = {
  fridge: { location: 'frigo', state: 'au_frais' },
  taken_out: { location: 'frigo', state: 'decongelee' },
}

/** Les valeurs d'une part du stock ; `null` quand sa recette n'en avait pas au dressage : ses zéros ne disent rien. */
export type StockValues = { kcal: number; protein: number; estimated: boolean } | null

/**
 * Le plat du stock à noter, désigné par la part que la semaine proposait, et ses valeurs. Le serveur choisit la part qu'il prend parmi
 * celles du même plat, au même lieu et dans le même état. Rien si cette part n'est plus là ou ne se mange plus.
 */
export function stockDishOf(detail: DishDetail, portionId: string): { dish: StockDishChoice; values: StockValues } | null {
  const portion = detail.portions.find((candidate) => candidate.portion_id === portionId)
  const where = portion?.allowed.eat ? STOCK[portion.state] : undefined
  if (portion === undefined || where === undefined) return null
  const values = portion.values_unknown
    ? null
    : { kcal: Math.round(portion.kcal), protein: Math.round(portion.protein_g), estimated: portion.values_estimated }
  return { dish: { recipe_id: detail.dish.recipe_id, label: detail.dish.label, ...where }, values }
}

/** § 5.5 : la bulle d'un autre plat noté, avec l'énergie de trop, s'il y en a. */
export function otherNotedPhrase({ goals_set, energy }: Today['journey']): Phrase {
  const over = goals_set && energy.goal !== null && energy.value > energy.goal ? energy.value - energy.goal : null
  return texts.other.noted(over)
}
