import type { Today } from '../api/ressources/today'
import { daysBetween, formatWeekdayName } from '../budget/calendar'
import { today as texts } from '../textes/today'

// Les phrases des tuiles Semaine, Frigo et Cuisiner (spec, § 4.5), écrites à partir des valeurs de P1 : l'API ne rend aucun texte.
// Celle du Budget est `tilePhrase`, la même que dans le monde Budget.
type Worlds = Today['worlds']

type NextMeal = Extract<Worlds['week'], { state: 'upcoming' }>['next'][number]

/** « Resto » et « pas là » sont prévus comme une part (§ 4.4) : « pas là » n'a pas de nom, il se dit. */
const nextName = (meal: NextMeal) => meal.short_name ?? texts.worlds.week.away

/**
 * Les deux prochains repas prévus après celui du moment, précédés du moment du premier : « Ce soir » s'il est aujourd'hui,
 * « Demain », sinon son jour de la semaine.
 */
export function weekPhrase(week: Worlds['week'], day: string): string {
  const words = texts.worlds.week
  const first = week.state === 'upcoming' ? week.next[0] : undefined
  if (week.state === 'nothing_planned' || first === undefined) return words.nothingPlanned
  const daysAhead = daysBetween(day, first.day)
  const when = daysAhead === 0 ? words.sameDay(first.meal) : daysAhead === 1 ? words.tomorrow : words.weekday(formatWeekdayName(first.day))
  // Le même plat midi et soir se dit une fois : deux fois, un long nom remplirait la tuile pour ne rien dire de plus.
  const second = week.next[1] && nextName(week.next[1])
  return words.upcoming(when, nextName(first), second === nextName(first) ? undefined : second)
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

/** Le jour de cuisine proposé, vu du jour de P1 : « aujourd'hui », sinon son jour de la semaine. */
export const cookingDayIn = (suggestedDay: string, day: string) => (suggestedDay === day ? texts.chore.today : formatWeekdayName(suggestedDay))

/** L'état de la session, dans l'ordre de la bulle du monde Cuisiner (spec du monde Cuisiner, § 14). */
export function kitchenPhrase(kitchen: Worlds['kitchen'], day: string): string {
  const words = texts.worlds.kitchen
  switch (kitchen.state) {
    case 'ringing':
      return words.ringing
    case 'cooking':
      return words.cooking(kitchen.done, kitchen.total)
    case 'to_store':
      return words.toStore(kitchen.portions)
    case 'paused':
      return words.paused
    case 'ready':
      return words.ready
    case 'shopping':
      return words.shopping(kitchen.to_buy)
    case 'menu':
      return words.menu(kitchen.servings, kitchen.target)
    case 'new_session':
      return kitchen.highlight ? words.suggest(cookingDayIn(kitchen.suggested_day, day)) : words.newSession
  }
}
