import type { Quantity } from '../api/ressources/shopping'
import { formatQuantity } from '../recipes/format'
import { elides } from '../textes/today'

/** « 60 g », « 50 cl », « 1,5 l », « 3 » : des pièces n'ont pas d'unité écrite, et un litre ou plus se lit en litres, comme sur la brique. */
function writtenQuantity({ amount, unit }: Quantity) {
  if (unit === 'piece') return formatQuantity(amount, null)
  return unit === 'cl' && amount >= 100 ? formatQuantity(amount / 100, 'l') : formatQuantity(amount, unit)
}

/** « 300 g + 2 » (spec, § 9.1) : ce qui ne s'additionne pas s'écrit sur la même ligne. */
export const writtenQuantities = (quantities: Quantity[]) => quantities.map(writtenQuantity).join(' + ')

const euros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })

/** « 66 € » : l'estimation de l'API, que la bulle dit « environ », à l'euro près. */
export const writtenEstimate = (cents: number) => euros.format(cents / 100)

/** Le h aspiré de ce qu'on achète : « de haricots », pas « d'haricots ». */
const ASPIRATED_H = /^h(?:ach|addock|amburger|ampe|areng|aricot|omard|oumous)/

/** « épinards » : un nom de ligne ou de recette, pris dans une phrase. */
export const lowerFirst = (name: string) => name.charAt(0).toLocaleLowerCase('fr') + name.slice(1)

/** « d’oignons », « d’herbes », « de riz », « de haricots » : le nom de la ligne, en minuscule, après « de ». */
export function ofName(name: string): string {
  const lower = lowerFirst(name)
  const elided = (elides(lower) || lower.startsWith('h')) && !ASPIRATED_H.test(lower)
  return elided ? `d’${lower}` : `de ${lower}`
}
