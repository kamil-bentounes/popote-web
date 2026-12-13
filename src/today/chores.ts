import type { Chore, ResolvableChore, Today } from '../api/ressources/today'
import { daysBetween, formatFirstDay, formatWeekday, formatWeekdayName } from '../budget/calendar'
import { portionChorePhrase } from '../fridge/phrases'
import type { Phrase } from '../textes/budget'
import { today as texts } from '../textes/today'
import type { EtatMarmite } from '../ui/etatsMarmite'
import type { ChoreStep, useChore } from './useChore'

// Les phrases de la chose à faire et l'humeur de la marmite qui la dit (spec, § 4.2), écrites à partir des jours de P1 : l'API ne
// rend aucun texte, et l'écran ne lit jamais l'horloge de l'appareil.
type Chores = ReturnType<typeof useChore>
type TakeOut = Extract<Chore, { kind: 'take_out' }>

/** Le repas pour lequel sortir les parts, vu du jour de P1 : « ce soir », « demain midi », « jeudi soir », puis « jeudi 26 midi ». */
function whenFor({ day, meal }: TakeOut['for'], today: string): string {
  const words = texts.chore
  const days = daysBetween(today, day)
  if (days <= 0) return words.moment(meal)
  if (days === 1) return words.tomorrow(meal)
  return words.weekday(days < 7 ? formatWeekdayName(day) : formatWeekday(day), meal)
}

export function chorePhrase(chore: Chore, today: string): Phrase {
  const count = chore.portion_ids.length
  switch (chore.kind) {
    case 'discard_thawed':
      return texts.chore.discard(count, chore.dish_short_name, formatFirstDay(chore.thawed_on))
    case 'take_out':
      return texts.chore.takeOut(count, chore.dish_short_name, whenFor(chore.for, today))
    default:
      return portionChorePhrase(chore, today)
  }
}

/** La confirmation, au compte des parts que le serveur a réglées : l'autre membre a pu en régler une partie. */
export function resolvedPhrase(chore: ResolvableChore, count: number, today: string): Phrase {
  return chore.kind === 'discard_thawed' ? texts.chore.discarded : texts.chore.takenOut(count, whenFor(chore.for, today))
}

/** L'invitation à cuisiner : seulement quand la tuile Cuisiner la propose, c'est-à-dire plus rien de prévu et aucune session en cours. */
export function invitationPhrase(kitchen: Today['worlds']['kitchen'], today: string): Phrase | null {
  if (kitchen.state !== 'suggest') return null
  return texts.chore.invitation(kitchen.suggested_day === today ? texts.chore.today : formatWeekdayName(kitchen.suggested_day))
}

/**
 * Ce que dit la bulle quand la chose à faire a la parole : l'écriture en cours, sinon la chose que montre P1, sinon l'invitation à
 * cuisiner ; `null` laisse la salutation. `arrived` : la salutation a eu ses 1,5 s.
 */
export function choreSaid(state: Today, chores: Chores, arrived: boolean): Phrase | null {
  const { step, chore: touched } = chores
  if (step !== null && touched !== null) {
    switch (step.name) {
      case 'sending':
        return chores.write === 'undo' ? texts.chore.discarded : chorePhrase(touched, state.day)
      case 'pending':
        return texts.chore.pending
      case 'checking':
        return texts.chore.checking
      case 'uncertain':
        return texts.chore.unsure
      case 'unverified':
        return texts.chore.unreachable
      case 'refused':
        return texts.chore.refused
      case 'resolved':
        return resolvedPhrase(touched, step.count, state.day)
      case 'undone':
        return texts.chore.undone
      case 'too-late':
        return texts.chore.tooLate
    }
  }
  if (!arrived) return null
  return state.chore === null ? invitationPhrase(state.worlds.kitchen, state.day) : chorePhrase(state.chore, state.day)
}

export const choreMood = (step: ChoreStep | null): EtatMarmite =>
  step !== null && ['checking', 'uncertain', 'unverified', 'refused', 'too-late'].includes(step.name) ? 'inquiet' : 'repos'
