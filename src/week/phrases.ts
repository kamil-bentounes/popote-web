import type { CardLabel, MealMoment, MealPlan, Week } from '../api/ressources/week'
import type { Phrase } from '../textes/budget'
import { inSentence } from '../textes/today'
import { week as texts } from '../textes/week'
import { formatWeekdayIn, offsetFrom } from './days'
import { replacementOf } from './taken/replacement'

/** Ce qu'on mange, en mots : le nom court du plat, ou ce qu'on a écrit pour « autre chose ». */
export const planName = (plan: MealPlan): string => (plan.kind === 'portion' ? plan.dish.short_name : plan.label)

/** Ce qu'on mange, au milieu d'une phrase : le nom court perd sa majuscule de fiche ; ce qu'on a écrit reste tel quel. */
const planInSentence = (plan: MealPlan): string => (plan.kind === 'portion' ? inSentence(plan.dish.short_name) : plan.label)

const dayIn = (today: string, day: string) => texts.dayWord(offsetFrom(today, day), formatWeekdayIn(today, day))
const momentIn = (today: string, { day, meal }: MealMoment) => texts.moment(offsetFrom(today, day), formatWeekdayIn(today, day), meal)

/** L'étiquette d'une carte : « à sortir demain soir », « encore congelée »… */
export function labelText(label: CardLabel, today: string): string {
  if (label.code === 'to_take_out') return texts.label.toTakeOut(texts.moment(offsetFrom(today, label.day), formatWeekdayIn(today, label.day), 'dinner'))
  return texts.label[label.code]
}

/** La phrase de la bulle (§ 5) : l'API a choisi la situation, l'écran l'écrit. */
export function bubblePhrase(week: Week): Phrase {
  const { bubble, today, people } = week
  switch (bubble.kind) {
    case 'part_taken': {
      const [lost] = bubble.lost_meals
      const offer = replacementOf(week, bubble)
      return texts.bubble.partTaken(
        bubble.taker_first_name ?? texts.bubble.someone,
        bubble.lost_meals.length,
        bubble.dish_short_name,
        lost === undefined ? null : momentIn(today, lost),
        offer === null ? null : texts.eatMore.replace(offer.dish.short_name, momentIn(today, offer.lost)),
      )
    }
    case 'fresh_portions':
      return texts.bubble.freshPortions(bubble.count, people.length <= 1)
    case 'unplaced_portions':
      return texts.bubble.unplacedPortions(bubble.count, bubble.dish_short_name, dayIn(today, bubble.due_on))
    case 'uncaught_meals':
      return texts.bubble.uncaughtMeals(bubble.count, dayIn(today, bubble.oldest_day), bubble.oldest_day === bubble.newest_day)
    case 'empty_meal_ahead': {
      const empty = momentIn(today, bubble.empty)
      const next = bubble.next_planned
      if (next === null) return { strong: texts.bubble.emptyMeal(empty, false) }
      return { strong: texts.bubble.next(momentIn(today, next), planInSentence(next.plan)), after: ` ${texts.bubble.emptyMeal(empty, true)}` }
    }
    case 'all_set': {
      const covered = bubble.covered_until === null ? null : texts.bubble.coveredUntil(momentIn(today, bubble.covered_until))
      if (bubble.next === null) return { strong: covered ?? texts.bubble.nothingToDo }
      return { strong: texts.bubble.next(momentIn(today, bubble.next), planInSentence(bubble.next.plan)), after: covered === null ? '' : ` ${covered}` }
    }
  }
}
