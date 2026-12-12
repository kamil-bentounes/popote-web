import type { Door, FridgeDish, FridgeView, Product, Urgency } from '../api/ressources/fridge'
import type { Phrase } from '../textes/budget'
import { fridge as texts } from '../textes/fridge'
import { week } from '../textes/week'
import { formatDayMonth, formatWeekdayIn, offsetFrom, parisDay } from '../week/days'

const quantityFormat = new Intl.NumberFormat('fr-FR')

/** Le soir où sortir une part, dit comme dans la semaine : « ce soir », « demain soir », « mardi soir ». */
const eveningOf = (today: string, day: string) => week.moment(offsetFrom(today, day), formatWeekdayIn(today, day), 'dinner')

/**
 * Le mot de la porte (§ 8) : le plat seul, ou les parts et les plats ; « à jeter » passe avant « à sortir », et prend la place des
 * plats. Une part à jeter n'est pas comptée : un frigo qui n'a plus qu'elle ne dit qu'elle.
 */
export function doorWord(door: Door): string {
  if (door.state === 'empty') return texts.door.empty
  const tag =
    door.state === 'to_discard' ? texts.door.toDiscard(door.to_discard) : door.state === 'to_take_out' ? texts.door.toTakeOut(door.to_take_out) : null
  if (door.single_dish !== null) {
    const contents = texts.door.singleDish(door.single_dish.portions, door.single_dish.short_name)
    return tag === null ? contents : `${contents}, ${tag}`
  }
  if (door.portions === 0) return tag ?? texts.door.empty
  return `${texts.door.portions(door.portions)}, ${tag ?? texts.door.dishes(door.dishes)}`
}

/** Le mot de l'urgence d'une part (§ 4.3). */
export function urgencyWord(urgency: Urgency): string {
  switch (urgency.code) {
    case 'days_left':
      return texts.urgency.daysLeft(urgency.days)
    case 'finish_within':
      return texts.urgency.finishWithin(urgency.days)
    case 'freezer_until':
      return texts.urgency.freezerUntil(formatDayMonth(urgency.until))
    default:
      return texts.urgency[urgency.code]
  }
}

/** La couleur ne fait que confirmer le mot (§ 4.3) : rose pour « à jeter », jaune pour le dernier jour. */
export function urgencyTone(urgency: Urgency): 'discard' | 'last_day' | null {
  switch (urgency.code) {
    case 'to_discard':
      return 'discard'
    case 'eat_today':
    case 'taken_out_yesterday':
      return 'last_day'
    case 'finish_within':
      return urgency.days <= 1 ? 'last_day' : null
    default:
      return null
  }
}

export type DishTag = { kind: 'discard' | 'take_out'; text: string }

/** Les étiquettes d'une carte de plat : les parts à jeter d'abord, puis celles à sortir et le soir où les sortir. */
export function dishTags(dish: FridgeDish, today: string): DishTag[] {
  const tags: DishTag[] = []
  if (dish.to_discard > 0) tags.push({ kind: 'discard', text: texts.card.toDiscard(dish.to_discard) })
  if (dish.take_out !== null) tags.push({ kind: 'take_out', text: texts.card.toTakeOut(dish.take_out.count, eveningOf(today, dish.take_out.day)) })
  return tags
}

/** « Épinards 800 g » : l'unité ne se sépare jamais de son nombre. */
export function productText(product: Product): string {
  if (product.quantity === null) return product.label
  const quantity = [quantityFormat.format(product.quantity), product.unit].filter((part) => part !== null).join('\u00a0')
  return `${product.label} ${quantity}`
}

/**
 * La bulle : la chose à faire que l'API a choisie (§ 8), un plat à la fois. Les moments se disent depuis le jour de l'API à Paris
 * (`server_now`), jamais depuis l'horloge de l'appareil.
 */
export function bubblePhrase(view: FridgeView): Phrase {
  const { bubble } = view
  const today = parisDay(view.server_now)
  switch (bubble.kind) {
    case 'discard': {
      // Sortie du congélateur, la part se dit décongelée depuis sa sortie ; sinon, périmée depuis sa date.
      const thawedOn = bubble.origin === 'taken_out' ? bubble.taken_out_on : null
      return texts.bubble.discard(bubble.portion_ids.length, bubble.dish_short_name, formatDayMonth(thawedOn ?? bubble.due_on), thawedOn !== null)
    }
    case 'ask_eaten':
      return texts.bubble.askEaten(bubble.portion_ids.length, bubble.dish_short_name, texts.mealOn(formatWeekdayIn(today, bubble.meal.day), bubble.meal.meal))
    case 'take_out': {
      const { day, meal } = bubble.for
      return texts.bubble.takeOut(bubble.portion_ids.length, bubble.dish_short_name, week.moment(offsetFrom(today, day), formatWeekdayIn(today, day), meal))
    }
    case 'ask_fate':
      return texts.bubble.askFate(bubble.portion_ids.length, bubble.dish_short_name, bubble.noted)
    case 'eat_today':
      return texts.bubble.eatToday(bubble.portion_ids.length, bubble.dish_short_name)
    case 'all_fresh':
    case 'nothing_to_take_out':
      return texts.bubble.allFresh(view.door.portions, bubble.kind === 'nothing_to_take_out')
  }
}
