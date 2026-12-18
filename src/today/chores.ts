import type { Chore, ResolvableChore, Today } from '../api/ressources/today'
import { daysBetween, formatWeekday, formatWeekdayName } from '../budget/calendar'
import { pauseDay } from '../cooking/phrases'
import { portionChorePhrase, type Reader } from '../fridge/phrases'
import type { Phrase } from '../textes/budget'
import { today as texts } from '../textes/today'
import type { EtatMarmite } from '../ui/etatsMarmite'
import type { ChoreStep, useChore } from './useChore'
import { cookingDayIn } from './worlds'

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

export function chorePhrase(chore: Chore, today: string, reader: Reader): Phrase {
  switch (chore.kind) {
    case 'take_out':
      return texts.chore.takeOut(chore.portion_ids.length, chore.dish_short_name, whenFor(chore.for, today))
    case 'to_store':
      return texts.chore.toStore(chore.portions)
    case 'paused':
      return texts.chore.paused(pauseDay(chore.since, today))
    default:
      return portionChorePhrase(chore, today, reader)
  }
}

/**
 * La confirmation, au compte des parts que le serveur a réglées : l'autre membre a pu en régler une partie. `toDiscard` : les parts
 * encore à jeter après ce règlement.
 */
export function resolvedPhrase(chore: ResolvableChore, count: number, today: string, toDiscard: number): Phrase {
  return chore.kind === 'discard' ? texts.chore.discarded(toDiscard) : texts.chore.takenOut(count, whenFor(chore.for, today))
}

/**
 * L'invitation à cuisiner : seulement quand la tuile Cuisiner est mise en avant, c'est-à-dire plus rien de prévu et aucune session.
 * `resting` : Popote se repose, on ne peut plus le lui dire.
 */
export function invitationPhrase(kitchen: Today['worlds']['kitchen'], today: string, resting: boolean): Phrase | null {
  if (kitchen.state !== 'new_session' || !kitchen.highlight) return null
  return texts.chore.invitation(cookingDayIn(kitchen.suggested_day, today), resting)
}

/**
 * Ce que dit la bulle quand la chose à faire a la parole : l'écriture en cours, sinon la chose que montre P1, sinon l'invitation à
 * cuisiner ; `null` laisse la salutation. `arrived` : la salutation a eu ses 1,5 s ; `resting` : Popote se repose.
 */
export function choreSaid(state: Today, chores: Chores, arrived: boolean, resting: boolean, reader: Reader): Phrase | null {
  const { step, chore: touched } = chores
  const toDiscard = state.worlds.fridge.to_discard
  if (step !== null && touched !== null) {
    switch (step.name) {
      case 'sending':
        return chores.write === 'undo' ? texts.chore.discarded(toDiscard) : chorePhrase(touched, state.day, reader)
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
        return resolvedPhrase(touched, step.count, state.day, toDiscard)
      case 'undone':
        return texts.chore.undone
      case 'too-late':
        return texts.chore.tooLate
    }
  }
  if (!arrived) return null
  return state.chore === null ? invitationPhrase(state.worlds.kitchen, state.day, resting) : chorePhrase(state.chore, state.day, reader)
}

export const choreMood = (step: ChoreStep | null): EtatMarmite =>
  step !== null && ['checking', 'uncertain', 'unverified', 'refused', 'too-late'].includes(step.name) ? 'inquiet' : 'repos'
