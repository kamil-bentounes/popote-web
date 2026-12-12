import type { ShoppingLine } from '../api/ressources/shopping'
import { shopping as texts } from '../textes/shopping'
import { writtenQuantities } from './written'

/** « lasagnes », « curry + gratin », « ajouté à la main » : pour quoi la ligne est là. */
export function purposeOf(line: ShoppingLine): string[] {
  const titles = line.for.recipes.flatMap((recipe) => (recipe.title === null ? [] : [recipe.title]))
  return [...(titles.length > 0 ? [texts.line.recipes(titles)] : []), ...(line.for.manual ? [texts.line.manual] : [])]
}

/** « tu en as 300 g », « tu en as, quantité inconnue » : ce que le placard en a déjà, quand il en a. */
export function atHomeOf(line: ShoppingLine): string | null {
  if (line.at_home.length > 0) return texts.line.atHome(writtenQuantities(line.at_home))
  return line.at_home_unknown ? texts.line.atHomeUnknown : null
}
