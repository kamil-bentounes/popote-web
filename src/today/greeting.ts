import type { Today } from '../api/ressources/today'
import type { Phrase } from '../textes/budget'
import { today as texts } from '../textes/today'

/**
 * La salutation de l'arrivée (spec, § 4.2) : « Bonjour » ou « Bonsoir », le midi ou le soir, tels que P1 les dit. Un repas déjà noté
 * ne s'annonce plus : la ligne du repas le dit.
 */
export function greetingPhrase(state: Today): Phrase {
  const hello = texts.greeting.hello[state.greeting]
  const name = state.person.first_name
  const { dish, other_ate_planned: other, state: planned, label } = state.meal_row
  if (planned === 'eaten' || planned === 'other_noted') return texts.greeting.noted(hello, name)
  if (planned === 'away') return texts.greeting.away(hello, name, state.meal)
  if (planned === 'other_planned' && label !== null) return texts.greeting.planned(hello, name, state.meal, label)
  if (dish === null) return texts.greeting.nothingPlanned(hello, name, state.meal)
  if (other !== null) return texts.greeting.otherAte(hello, name, state.meal, dish.short_name, other.first_name)
  return texts.greeting.planned(hello, name, state.meal, dish.short_name)
}
