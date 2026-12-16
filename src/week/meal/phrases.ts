import type { MealChange, MealConsequence, MealMove, MealRefused } from '../../api/ressources/meals'
import type { Week, WeekMeal } from '../../api/ressources/week'
import type { Phrase } from '../../textes/budget'
import { week as texts, type Who } from '../../textes/week'
import { formatWeekdayIn, offsetFrom } from '../days'

/** Ce que disent les phrases d'un changement : le jour d'aujourd'hui, moi, les membres, et le nom des plats en jeu. */
export interface ChangeContext {
  today: string
  me: string
  people: Week['people']
  dishNames: ReadonlyMap<string, string>
}

type PortionFate = Exclude<MealConsequence, { code: 'take_out_needed' }>

/** Ce qu'une écriture touche : ses repas (un pour un changement, le départ et l'arrivée pour un déplacement) et ses convives. */
export interface Touched {
  meals: readonly { day: string; meal: WeekMeal['meal'] }[]
  personIds: readonly string[]
}

export const touchedByChange = (change: MealChange): Touched => ({ meals: [change], personIds: change.persons.map((guest) => guest.person_id) })
export const touchedByMove = (move: MealMove): Touched => ({ meals: [move.from, move.to], personIds: move.from.persons.map((guest) => guest.person_id) })

/** Ce que nomme un déplacement : la carte déplacée, et celle qui prend sa place s'il y en avait une à l'arrivée. */
export interface MoveNames {
  moved: string
  swapped: string | null
}

/** « mardi », « demain » : le jour dans une phrase. */
const dayIn = (today: string, day: string) => texts.dayWord(offsetFrom(today, day), formatWeekdayIn(today, day))

/** « hier, le reste de la journée » : le bloc hors des repas d'un jour, dans une phrase. */
export const restIn = (today: string, day: string) => texts.restMoment(offsetFrom(today, day), formatWeekdayIn(today, day))

/** « mardi soir », « ce soir » : un repas dans une phrase ; sa feuille en porte le titre, avec une majuscule. */
export const momentIn = (today: string, day: string, meal: WeekMeal['meal']) => texts.moment(offsetFrom(today, day), formatWeekdayIn(today, day), meal)

/** Les plats que nomme la semaine, d'après les cases : une conséquence ou un refus ne porte que l'identifiant du plat. */
export function dishNamesOf(week: Week): Map<string, string> {
  const names = new Map<string, string>()
  for (const day of week.days) {
    for (const meal of day.meals) {
      for (const slot of meal.slots) if (slot.plan?.kind === 'portion') names.set(slot.plan.dish.dish_id, slot.plan.dish.short_name)
    }
  }
  return names
}

function whoOf(personIds: readonly string[], context: ChangeContext): Who | null {
  if (personIds.length > 1) return { kind: 'both' }
  if (personIds[0] === context.me) return { kind: 'me' }
  const firstName = context.people.find((person) => person.person_id === personIds[0])?.first_name
  return firstName === undefined ? null : { kind: 'other', firstName }
}

/** Les convives d'une phrase : « toi » pour moi, le prénom sinon ; un ancien membre n'a plus de nom à dire. */
const namesOf = (personIds: readonly string[], context: ChangeContext) =>
  personIds.flatMap((id) => (id === context.me ? [texts.meal.me] : context.people.filter((person) => person.person_id === id).map((person) => person.first_name)))

export function takeOutPhrase(consequences: readonly MealConsequence[], context: ChangeContext): Phrase | null {
  for (const consequence of consequences) {
    if (consequence.code !== 'take_out_needed') continue
    const dish = context.dishNames.get(consequence.dish_id)
    if (dish === undefined) continue
    const when = momentIn(context.today, consequence.day, consequence.meal)
    return texts.meal.takeOut(dish, when, momentIn(context.today, consequence.take_out_on, 'dinner'))
  }
  return null
}

function fatePhrase(fates: readonly PortionFate[], change: MealChange, context: ChangeContext): Phrase | null {
  for (const fate of fates) {
    const dish = context.dishNames.get(fate.dish_id)
    // Une même part pour nous deux se dit une fois : « Vos parts de chili restent au congélateur. »
    const together = fates.filter((other) => other.code === fate.code && other.dish_id === fate.dish_id).map((other) => other.person_id)
    const who = whoOf(together, context)
    if (dish === undefined || who === null) continue
    if (fate.code === 'part_released') return texts.meal.released(who, dish)
    return texts.meal.stays(who, dayIn(context.today, change.day), dish, fate.code === 'part_stays_in_fridge' ? 'fridge' : 'freezer')
  }
  return null
}

/**
 * Ce que Popote dit d'un changement fait (§ 5.2) : d'abord la part à sortir, puis la part restée au frigo ou au congélateur, puis
 * celle qui redevient libre. `null` quand il n'entraîne rien à dire (ou qu'il était déjà fait) : la bulle reprend sa phrase.
 */
export function changePhrase(consequences: readonly MealConsequence[], change: MealChange, context: ChangeContext): Phrase | null {
  const fates = consequences.filter((consequence): consequence is PortionFate => consequence.code !== 'take_out_needed')
  return (
    takeOutPhrase(consequences, context) ??
    fatePhrase(
      fates.filter((fate) => fate.code !== 'part_released'),
      change,
      context,
    ) ??
    fatePhrase(
      fates.filter((fate) => fate.code === 'part_released'),
      change,
      context,
    )
  )
}

/**
 * Ce que Popote dit d'un déplacement fait (§ 5.2) : la part congelée à sortir d'abord, sinon où va la carte, et ce qui prend sa place.
 * Déjà fait (le même envoi rejoué), il se dit pareil : la carte est bien là.
 */
export function movePhrase(consequences: readonly MealConsequence[], move: MealMove, names: MoveNames, context: ChangeContext): Phrase {
  const swapped = names.swapped === null ? null : { name: names.swapped, when: momentIn(context.today, move.from.day, move.from.meal) }
  return takeOutPhrase(consequences, context) ?? texts.meal.moved(names.moved, momentIn(context.today, move.to.day, move.to.meal), swapped)
}

/** Celui qui a changé ces repas avant moi, d'après la semaine relue : l'autre membre ; de ma main (un autre appareil), personne à nommer. */
function changedBy(refusal: MealRefused, touched: Touched, context: ChangeContext): string | null {
  const guests = new Set(touched.personIds)
  const slots = touched.meals.flatMap(
    ({ day, meal }) => refusal.weekPatch?.days.find((candidate) => candidate.day === day)?.meals.find((candidate) => candidate.meal === meal)?.slots ?? [],
  )
  const author = slots.find((slot) => guests.has(slot.person_id) && slot.set_by !== null && slot.set_by !== context.me)?.set_by
  return (refusal.weekPatch?.people ?? context.people).find((person) => person.person_id === author)?.first_name ?? null
}

/** Ce que Popote dit d'un changement ou d'un déplacement refusé (§ 5.2) : le serveur n'a rien écrit. */
export function refusalPhrase(refusal: MealRefused, touched: Touched, context: ChangeContext): Phrase {
  const names = namesOf(refusal.personIds, context)
  switch (refusal.refusal) {
    case 'semaine_changee':
      return texts.meal.changedBy(changedBy(refusal, touched, context))
    case 'repas_note':
      return names.length === 0 ? texts.meal.impossible : texts.meal.notPossibleFor(names)
    case 'plus_de_part':
      return names.length === 0 ? texts.meal.impossible : texts.meal.noneLeft(refusal.dishId === null ? null : (context.dishNames.get(refusal.dishId) ?? null), names)
    case 'trop_tard':
      return refusal.dueOn === null
        ? texts.meal.impossible
        : texts.meal.tooLate(refusal.dishId === null ? null : (context.dishNames.get(refusal.dishId) ?? null), dayIn(context.today, refusal.dueOn))
    case 'repas_passe':
      return texts.meal.passed
    case 'cible_impossible':
      return texts.meal.impossible
  }
}
