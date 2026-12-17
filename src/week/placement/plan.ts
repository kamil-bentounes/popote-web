import type { PlacementProposal, PlacementWritten, ProposedAssignment } from '../../api/ressources/placement'
import type { MealCard, MealPlan, Week, WeekMeal } from '../../api/ressources/week'
import { shiftDay } from '../days'
import { cardKey } from '../entries'
import { mergePatch } from '../patch'

type PortionCard = Extract<MealCard, { kind: 'portion' }>
type CardLabel = PortionCard['label']

const MEAL_ORDER = { lunch: 0, dinner: 1 } as const

/** Les parts posées dans l'ordre où on les mange. */
export const inEatingOrder = (proposal: PlacementProposal) =>
  [...proposal.assignments].sort((first, second) => first.day.localeCompare(second.day) || MEAL_ORDER[first.meal] - MEAL_ORDER[second.meal])

/** Le premier jour rempli, où va le focus une fois la semaine posée. */
export const firstPlacedDay = (proposal: PlacementProposal): string | undefined => inEatingOrder(proposal)[0]?.day

/** Ce qui désigne une carte dans toute la semaine : son jour, son repas, sa clé dans le repas. */
export const proposedKey = (day: string, meal: WeekMeal['meal'], key: string) => `${day}/${meal}/${key}`

const planOf = ({ dish, portion_id, for_person_id }: ProposedAssignment): MealPlan => ({
  kind: 'portion',
  dish: { ...dish, image_id: null },
  portion_id,
  for_person_id,
  label: dish.short_name,
})

/**
 * L'étiquette que la semaine écrite donnera à la carte : une part du congélateur se sort la veille au soir, ou se dit « encore congelée »
 * le jour même. Les autres étiquettes demandent la date de la part, que la proposition ne dit pas.
 */
const labelOf = ({ portion_state, day }: ProposedAssignment, today: string): CardLabel => {
  if (portion_state !== 'freezer') return null
  return day > today ? { code: 'to_take_out', day: shiftDay(day, -1) } : { code: 'still_frozen' }
}

/** Les cartes d'un repas après la proposition : une par plat et par étiquette, comme l'API les regroupe, ceux qui la mangent dans l'ordre du foyer. */
function placeOn(meal: WeekMeal, placed: readonly ProposedAssignment[], today: string): { meal: WeekMeal; keys: string[] } {
  const household = meal.slots.map((slot) => slot.person_id)
  const inHouseholdOrder = (ids: readonly string[]) => household.filter((id) => ids.includes(id))
  const cards = [...meal.cards]
  const keys = new Set<string>()
  for (const assignment of placed) {
    const fromOther = assignment.kind === 'other' ? [assignment.person_id] : []
    const label = labelOf(assignment, today)
    // Sur un repas, une étiquette de sortie dit toujours la même veille : son code suffit, comme pour `cardKey`.
    const index = cards.findIndex((card) => card.kind === 'portion' && card.dish_id === assignment.dish.dish_id && card.label?.code === label?.code)
    const joined = index === -1 ? undefined : (cards[index] as PortionCard)
    const card: PortionCard = {
      kind: 'portion',
      dish_id: assignment.dish.dish_id,
      person_ids: inHouseholdOrder([...(joined?.person_ids ?? []), assignment.person_id]),
      from_other: inHouseholdOrder([...(joined?.from_other ?? []), ...fromOther]),
      label,
    }
    if (index === -1) cards.push(card)
    else cards[index] = card
    keys.add(cardKey(card))
  }
  const slots = meal.slots.map((slot) => {
    const assignment = placed.find((candidate) => candidate.person_id === slot.person_id)
    return assignment === undefined ? slot : { ...slot, state: 'planned' as const, plan: planOf(assignment) }
  })
  return { meal: { ...meal, slots, cards }, keys: [...keys] }
}

/**
 * La semaine telle que la proposition la remplirait (spec § 5.1), pour la montrer avant « Ça me va » : rien n'est écrit. Les cases visées
 * passent à « prévu » avec leur part ; `proposed` désigne les cartes qui arrivent.
 */
export function previewWeek(week: Week, proposal: PlacementProposal): { week: Week; proposed: ReadonlySet<string> } {
  const proposed = new Set<string>()
  const days = week.days.map((weekDay) => {
    const onDay = proposal.assignments.filter((assignment) => assignment.day === weekDay.day)
    if (onDay.length === 0) return weekDay
    const meals = weekDay.meals.map((meal) => {
      const placed = onDay.filter((assignment) => assignment.meal === meal.meal)
      if (placed.length === 0) return meal
      const result = placeOn(meal, placed, week.today)
      for (const key of result.keys) proposed.add(proposedKey(weekDay.day, meal.meal, key))
      return result.meal
    })
    return { ...weekDay, meals }
  })
  return { week: { ...week, days }, proposed }
}

/** La semaine après un placement (`mergePatch`), avec les parts neuves qu'il rend. */
export function mergeWritten(week: Week, { week_patch: patch, fresh }: Pick<PlacementWritten, 'week_patch' | 'fresh'>): Week | null {
  const merged = mergePatch(week, patch)
  return merged === null ? null : { ...merged, fresh }
}

/** Un placement resté sans réponse est fait si chaque case visée porte sa part (il s'écrit en entier ou pas du tout). */
export function placementHolds(week: Week, assignments: readonly ProposedAssignment[]): boolean {
  return assignments.every((assignment) => {
    const meal = week.days.find((weekDay) => weekDay.day === assignment.day)?.meals.find((candidate) => candidate.meal === assignment.meal)
    const plan = meal?.slots.find((slot) => slot.person_id === assignment.person_id)?.plan
    return plan?.kind === 'portion' && plan.portion_id === assignment.portion_id
  })
}

/** Une réponse restée sans réponse est faite si les parts neuves ne sont plus celles qu'elle a vues. */
export const answerHolds = (week: Week, cursor: string | null) => week.fresh.cursor !== cursor
