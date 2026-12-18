import type { IneligibleReason } from '../api/ressources/catch-up'
import type { Meal } from '../api/ressources/dish'
import type { MembreDuFoyer } from '../api/ressources/foyer'
import type { Door, FridgeBubble, FridgeDish, FridgeView, Product, Urgency } from '../api/ressources/fridge'
import type { Phrase } from '../textes/budget'
import { fridge as texts } from '../textes/fridge'
import { week } from '../textes/week'
import { formatDayMonth, formatWeekdayIn, offsetFrom, parisDay } from '../week/days'
import { momentIn } from '../week/meal/phrases'
import type { BubbleGesture } from './useBubbleGesture'

const quantityFormat = new Intl.NumberFormat('fr-FR')

/** Le soir où sortir une part, dit comme dans la semaine : « ce soir », « demain soir », « mardi soir ». */
const eveningOf = (today: string, day: string) => week.moment(offsetFrom(today, day), formatWeekdayIn(today, day), 'dinner')

const INELIGIBLE: Partial<Record<IneligibleReason, string>> = week.catchUp.ineligible

const mealList = new Intl.ListFormat('fr', { type: 'conjunction' })

/** Pourquoi une part refuse son devenir ; une raison sans texte à elle, ou pas de raison, se dit « Pas possible pour cette part. ». */
export const ineligibleText = (reason?: IneligibleReason | null) => (reason ? INELIGIBLE[reason] : undefined) ?? week.catchUp.ineligible.other

/**
 * Les repas que des parts quittent, chacun une fois, dans l'ordre de la semaine, et pour qui : « de mardi soir et du jeudi midi de
 * Léa ». Hier, aujourd'hui et demain se disent comme les jetons des parts (« de ce soir »). Un membre sans prénom n'est pas nommé.
 */
export function mealsLeft(meals: readonly (Meal & { person_id: string })[], today: string, members: readonly MembreDuFoyer[]): string {
  const moments = new Map<string, { moment: string; relative: boolean; persons: Set<string> }>()
  for (const { day, meal, person_id } of meals) {
    // Le jour, puis le midi avant le soir.
    const key = `${day} ${meal === 'lunch' ? 0 : 1}`
    const offset = offsetFrom(today, day)
    const said = moments.get(key) ?? { moment: week.moment(offset, formatWeekdayIn(today, day), meal), relative: Math.abs(offset) <= 1, persons: new Set<string>() }
    said.persons.add(person_id)
    moments.set(key, said)
  }
  const me = members.find((member) => member.is_me)?.id
  const nameOf = (id: string) => members.find((member) => member.id === id)?.first_name ?? null
  return mealList.format(
    [...moments].sort(([left], [right]) => left.localeCompare(right)).map(([, { moment, relative, persons }]) => {
      const others = [...persons].filter((id) => id !== me).flatMap((id) => nameOf(id) ?? [])
      return texts.gestures.fromMeal(moment, relative, others, me !== undefined && persons.has(me))
    }),
  )
}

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
  // Un plat qui n'a plus que des parts à jeter le dit par son compte (`texts.card.allToDiscard`).
  if (dish.to_discard > 0 && dish.portions > 0) tags.push({ kind: 'discard', text: texts.card.toDiscard(dish.to_discard) })
  if (dish.take_out !== null) tags.push({ kind: 'take_out', text: texts.card.toTakeOut(dish.take_out.count, eveningOf(today, dish.take_out.day)) })
  return tags
}

/** « Épinards 800 g », « Skyr 4 pots » : l'unité, accordée, ne se sépare jamais de son nombre. */
export function productText(product: Product): string {
  const quantity = productQuantity(product)
  return quantity === null ? product.label : `${product.label} ${quantity}`
}

/** La quantité d'un produit et son unité (« 800 g »), insécables ; nulle sans quantité. */
export function productQuantity(product: Product): string | null {
  if (product.quantity === null) return null
  const unit = product.unit === null ? null : texts.unit(product.quantity, product.unit)
  return [quantityFormat.format(product.quantity), unit].filter((part) => part !== null).join('\u00a0')
}

/** Les choses à faire d'une part que la bulle du frigo et celle de l'accueil disent au mot près (§ 4.4, § 8). */
export type PortionChore = Extract<FridgeBubble, { kind: 'discard' | 'ask_eaten' | 'ask_fate' }>

/**
 * Qui lit la bulle : son identifiant, connu dès la connexion, et les membres du foyer, de quoi nommer l'autre ; `undefined` tant
 * qu'ils ne sont pas lus.
 */
export interface Reader {
  me: string
  members: readonly MembreDuFoyer[] | undefined
}

/** À qui est le repas d'une question : nul pour qui lit la bulle, sinon le prénom de l'autre membre, ou « l'autre membre ». */
function ownerOf(personId: string, { me, members }: Reader): string | null {
  if (personId === me) return null
  return members?.find((member) => member.id === personId)?.first_name ?? texts.bubble.otherMember
}

/** `today` : le jour de l'API à Paris, d'où se dit le jour d'un repas passé. */
export function portionChorePhrase(chore: PortionChore, today: string, reader: Reader): Phrase {
  const count = chore.portion_ids.length
  switch (chore.kind) {
    case 'discard': {
      // Sortie du congélateur, la part se dit décongelée depuis sa sortie ; sinon, périmée depuis sa date.
      const thawedOn = chore.origin === 'taken_out' ? chore.taken_out_on : null
      const since = thawedOn ?? chore.due_on
      return texts.bubble.discard(count, chore.dish_short_name, since === today ? null : formatDayMonth(since), thawedOn !== null)
    }
    case 'ask_eaten':
      return texts.bubble.askEaten(
        count,
        chore.dish_short_name,
        texts.mealOn(formatWeekdayIn(today, chore.meal.day), chore.meal.meal),
        ownerOf(chore.person_id, reader),
      )
    case 'ask_fate':
      return texts.bubble.askFate(count, chore.dish_short_name, chore.noted, ownerOf(chore.person_id, reader))
  }
}

/**
 * La bulle : la chose à faire que l'API a choisie (§ 8), un plat à la fois. Les moments se disent depuis le jour de l'API à Paris
 * (`server_now`), jamais depuis l'horloge de l'appareil.
 */
export function bubblePhrase(view: FridgeView, reader: Reader): Phrase {
  const { bubble } = view
  const today = parisDay(view.server_now)
  switch (bubble.kind) {
    case 'discard':
    case 'ask_eaten':
    case 'ask_fate':
      return portionChorePhrase(bubble, today, reader)
    case 'take_out': {
      const { day, meal } = bubble.for
      return texts.bubble.takeOut(bubble.portion_ids.length, bubble.dish_short_name, week.moment(offsetFrom(today, day), formatWeekdayIn(today, day), meal))
    }
    case 'eat_today':
      return texts.bubble.eatToday(bubble.portion_ids.length, bubble.dish_short_name)
    case 'all_fresh':
    case 'nothing_to_take_out':
      return texts.bubble.allFresh(view.door.portions, view.places.fridge.products.length > 0, bubble.kind === 'nothing_to_take_out')
  }
}

/** Ce que Popote dit d'une écriture de la bulle ; nul : la bulle dit ce que montre le frigo. */
export function gesturePhrase(gesture: BubbleGesture, today: string): Phrase | null {
  if (gesture.pending) return { strong: texts.gestures.write.pending }
  if (gesture.uncertain) return { strong: texts.gestures.write.uncertain }
  if (gesture.offer !== null) {
    const { day, meal } = gesture.offer.offer
    return { strong: week.catchUp.offer(momentIn(today, day, meal), null) }
  }
  return gesture.said
}
