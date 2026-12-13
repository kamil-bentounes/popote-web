import type { PlanPhrase, PlanTimeline } from '../api/ressources/plan'
import { formatDuration } from '../recipes/format'
import type { Phrase } from '../textes/budget'
import { plan as texts } from '../textes/plan'

// Les phrases du plan préparé (§ 10.2), écrites à partir de ce que rend l'API : des codes, des minutes, des identifiants.

/** La comparaison « au lieu de » n'est dite que si le plan gagne au moins 10 minutes. */
const COMPARED_GAIN_MIN = 10
/** Trois phrases au plus disent ce que le plan a gagné. */
const GAINED_MAX = 3

/** Le temps « l'une après l'autre », s'il vaut d'être comparé à celui du plan ; `null` sinon. */
export function comparedMinutes({ sequential_min, leave_min }: PlanTimeline): number | null {
  return sequential_min !== null && sequential_min - leave_min >= COMPARED_GAIN_MIN ? sequential_min : null
}

/** « **1 h 50 à deux**, au lieu de 3 h 05 l'une après l'autre. » */
export function headlineOf(timeline: PlanTimeline): Phrase {
  const compared = comparedMinutes(timeline)
  return texts.headline(formatDuration(timeline.leave_min), timeline.cooks.length, compared === null ? null : formatDuration(compared))
}

interface GainedNames {
  titleOf: (recipeId: string) => string
  /** Le nom d'un cuisinier dans une phrase : « toi » pour soi. */
  cookOf: (ref: number) => string
}

/**
 * Ce que le plan a gagné, trois phrases au plus. Une phrase d'un code que l'écran ne connaît pas encore (une API plus récente), ou
 * à laquelle il manque de quoi l'écrire, se tait : la liste est fermée.
 */
export function gainedPhrases(phrases: readonly PlanPhrase[], names: GainedNames): string[] {
  return phrases.flatMap((phrase) => gainedPhrase(phrase, names) ?? []).slice(0, GAINED_MAX)
}

function gainedPhrase(phrase: PlanPhrase, { titleOf, cookOf }: GainedNames): string | undefined {
  const words = texts.gained
  switch (phrase.code) {
    case 'merged':
      return phrase.gesture.trim() === '' ? undefined : words.merged(phrase.gesture.trim(), phrase.recipe_ids.map(titleOf))
    case 'oven_chain':
      return words.ovenChain(phrase.recipe_ids.map(titleOf))
    case 'during_cooking':
      return words.duringCooking(titleOf(phrase.cooking_recipe_id), titleOf(phrase.working_recipe_id))
    case 'shared_work':
      if (phrase.cook_refs.length !== phrase.minutes.length) return undefined
      return words.sharedWork(
        phrase.cook_refs.map((ref, rank) => {
          const minutes = phrase.minutes[rank]!
          return { duration: rank > 0 && minutes < 60 ? String(minutes) : formatDuration(minutes), who: cookOf(ref) }
        }),
      )
    case 'longest_first':
      return words.longestFirst(titleOf(phrase.recipe_id))
    default:
      return undefined
  }
}
