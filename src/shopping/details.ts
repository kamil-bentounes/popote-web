// Essai de mesure de la CI (PR à fermer, jamais fusionnée).
import type { ShoppingLine, ShoppingList } from '../api/ressources/shopping'
import { shopping as texts } from '../textes/shopping'
import { writtenQuantities } from './written'

/** « lasagnes », « curry + gratin », « ajouté par Léa » : pour quoi la ligne est là. `added` dit qui l'a ajoutée à la main. */
export function purposeOf(line: ShoppingLine, added: string): string[] {
  const titles = line.for.recipes.flatMap((recipe) => (recipe.title === null ? [] : [recipe.title]))
  return [...(titles.length > 0 ? [texts.line.recipes(titles)] : []), ...(line.for.manual ? [added] : [])]
}

/** « ajouté par toi », « ajouté par Léa » ; une personne que la liste ne nomme pas, ou une ligne gardée sans elle : « ajouté à la main ». */
export function addedPhrase(list: ShoppingList, line: ShoppingLine, me: string): string {
  if (line.added_by === me) return texts.line.addedByMe
  return texts.line.addedBy(line.added_by === null ? null : (list.added_by[line.added_by]?.name ?? null))
}

/** « tu en as 300 g », « tu en as, quantité inconnue » : ce que le placard en a déjà, quand il en a. */
export function atHomeOf(line: ShoppingLine): string | null {
  if (line.at_home.length > 0) return texts.line.atHome(writtenQuantities(line.at_home))
  return line.at_home_unknown ? texts.line.atHomeUnknown : null
}
