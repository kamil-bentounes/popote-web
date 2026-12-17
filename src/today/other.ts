import type { ChosenPortion, DishDetail, DishPortion } from '../api/ressources/dish'
import type { FridgeView } from '../api/ressources/fridge'
import type { StockDishChoice, Today } from '../api/ressources/today'
import type { Phrase } from '../textes/budget'
import { today as texts } from '../textes/today'

const SHORTCUTS = 3

/**
 * Les raccourcis de « Qu'as-tu mangé ? » : les autres plats du frigo, dans son ordre (le plus pressé d'abord), trois au plus. Un plat
 * dont toutes les parts sont prévues en est : la note en prend une, et le récapitulatif dit le repas qu'elle vide (§ 5.5).
 */
export const otherDishes = (fridge: FridgeView, planned: string | undefined) =>
  fridge.places.fridge.dishes.filter((dish) => dish.portions > 0 && dish.short_name !== planned).slice(0, SHORTCUTS)

/**
 * La part du frigo que la note prendra, parmi celles que le serveur choisit pour « manger » (libres d'abord, puis celle du repas
 * prévu le plus lointain) : comme le serveur à la note, celle que ce repas prévoyait passe avec les libres. Rien s'il n'en reste pas.
 */
export function portionToEat(detail: DishDetail, selection: readonly ChosenPortion[], thisMeal: string | null): DishPortion | null {
  const portions = new Map(detail.portions.map((portion) => [portion.portion_id, portion]))
  const eatable = selection.flatMap(({ portion_id }) => {
    const portion = portions.get(portion_id)
    return portion !== undefined && portion.place === 'fridge' && stockDishOf(detail, portion_id) !== null ? [portion] : []
  })
  return eatable.find((portion) => portion.planned_on === null || portion.portion_id === thisMeal) ?? eatable[0] ?? null
}

// Le lieu et l'état d'une part du frigo, comme la base groupe les barquettes ; une part à jeter ne se mange plus.
const STOCK: Partial<Record<DishPortion['state'], Pick<StockDishChoice, 'location' | 'state'>>> = {
  fridge: { location: 'frigo', state: 'au_frais' },
  taken_out: { location: 'frigo', state: 'decongelee' },
}

/** Les valeurs d'une part du stock ; `null` quand sa recette n'en avait pas au dressage : ses zéros ne disent rien. */
export type StockValues = { kcal: number; protein: number; estimated: boolean } | null

/**
 * Le plat du stock à noter, désigné par une de ses parts, et ses valeurs. Le serveur choisit la part qu'il prend parmi celles du même
 * plat, au même lieu et dans le même état. Rien si cette part n'est plus là ou ne se mange plus.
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
