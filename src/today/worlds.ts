import type { Today } from '../api/ressources/today'
import { daysBetween, formatWeekdayName } from '../budget/calendar'
import { today as texts } from '../textes/today'

// Les phrases des tuiles Semaine, Frigo et Cuisiner (spec, § 4.5), écrites à partir des valeurs de P1 : l'API ne rend aucun texte.
// Celle du Budget est `tilePhrase`, la même que dans le monde Budget.
type Worlds = Today['worlds']

type NextMeal = Extract<Worlds['week'], { state: 'upcoming' }>['next'][number]

/** « Resto » et « pas là » sont prévus comme une part (§ 4.4) : « pas là » n'a pas de nom, il se dit. */
const nextName = (meal: NextMeal) => meal.short_name ?? texts.worlds.week.away

/** Les deux prochains repas prévus après celui du moment, précédés du jour du premier : « Demain », sinon son jour de la semaine. */
export function weekPhrase(week: Worlds['week'], day: string): string {
  const words = texts.worlds.week
  const first = week.state === 'upcoming' ? week.next[0] : undefined
  if (week.state === 'nothing_planned' || first === undefined) return words.nothingPlanned
  const when = daysBetween(day, first.day) === 1 ? words.tomorrow : words.weekday(formatWeekdayName(first.day))
  const second = week.next[1]
  return words.upcoming(when, nextName(first), second && nextName(second))
}

/** Les parts encore à manger, puis ce qu'il y a à faire : « à jeter » passe avant « à sortir ». */
export function fridgePhrase(fridge: Worlds['fridge']): string {
  const words = texts.worlds.fridge
  if (fridge.state === 'empty') return words.empty
  const { single_dish: dish } = fridge
  const stock = dish === null ? words.portions(fridge.portions) : words.ofDish(dish.portions, dish.short_name)
  switch (fridge.state) {
    case 'to_discard':
      return words.toDiscard(stock, fridge.to_discard)
    case 'to_take_out':
      return words.toTakeOut(stock, fridge.to_take_out)
    case 'ok':
      return dish === null ? words.dishes(fridge.portions, fridge.dishes) : stock
  }
}

export function kitchenPhrase(kitchen: Worlds['kitchen']): string {
  const words = texts.worlds.kitchen
  switch (kitchen.state) {
    case 'new_session':
      return words.newSession
    case 'suggest':
      return words.suggest(formatWeekdayName(kitchen.suggested_day))
    case 'in_progress':
      return words.inProgress
  }
}
