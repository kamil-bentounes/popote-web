import type { CookingSession } from '../api/ressources/cooking'
import type { Kitchen, KitchenTimer, OtherCook, OtherCard } from '../api/ressources/cooking-kitchen'
import type { Foyer } from '../api/ressources/foyer'
import { formatDuration } from '../recipes/format'
import type { Phrase } from '../textes/budget'
import { kitchen as texts } from '../textes/kitchen'
import { plan as planTexts } from '../textes/plan'
import { recipes as recipeTexts } from '../textes/recipes'
import { memberName } from './phrases'

type SessionRecipe = CookingSession['recipes'][number]

// Les mots de l'écran de cuisine, écrits à partir de ce que rend l'API : des codes, des identifiants, jamais une phrase.

/** Ce que dit une carte : le nom d'une étape ajoutée par le plan, sinon le texte de la recette, brut. */
export const gestureOf = ({ label_code, text }: Pick<OtherCard, 'label_code' | 'text'>) =>
  label_code === null ? (text ?? texts.untitledStep) : planTexts.timeline.added[label_code]

/** Ce que dit une place sans carte : sans réseau, qu'il n'en reste plus d'avance (§ 19) ; sinon, ce qu'elle attend. */
export const noCardPhrase = (online: boolean, kitchen: Kitchen, nothing: Phrase) =>
  !online && kitchen.current !== null ? texts.noCardOffline : nothing

/** Le titre d'une recette de la session, d'après son identifiant. */
export const titleIn = (recipes: readonly Pick<SessionRecipe, 'recipe_id' | 'title'>[]) => (recipeId: string) =>
  recipes.find((recipe) => recipe.recipe_id === recipeId)?.title ?? recipeTexts.untitled

/** Un minuteur se nomme par son appareil et ses recettes : « Four · Lasagnes », ou « Minuteur » quand il n'a ni l'un ni les autres. */
export const timerName = (timer: KitchenTimer, titleOf: (recipeId: string) => string) =>
  texts.timerName(
    timer.appliance === null ? texts.timerWithoutAppliance : planTexts.timeline.appliance(timer.appliance),
    timer.recipe_ids.map(titleOf),
  )

/**
 * Ce que dit l'alarme d'un minuteur (§ 11.3) : le geste qui arrête ses recettes sur leur appareil, l'appareil chaud d'un
 * préchauffage, ou le temps écoulé d'une étape sans appareil ; un minuteur à la demande n'a pas d'étape.
 */
export function alarmPhrase(
  timer: Pick<KitchenTimer, 'step_id' | 'appliance' | 'label_code' | 'recipe_ids'>,
  titleOf: (recipeId: string) => string,
): string {
  const titles = timer.recipe_ids.map(titleOf)
  if (timer.step_id === null) return texts.alarm.onDemand
  if (timer.appliance === null) return titles.length > 0 ? texts.alarm.timeUp(titles) : texts.alarm.rang
  if (timer.label_code === 'preheat') return texts.alarm.hot(timer.appliance)
  return titles.length > 0 ? texts.alarm.stop(titles, timer.appliance) : texts.alarm.applianceDone(timer.appliance)
}

/**
 * Le mot du bouton qui arrête une alarme (geste `out`) : le geste fait sur l'appareil (« Sorti », « Retiré »…), « Vu » quand il n'y a
 * rien à y faire.
 */
export function alarmAnswer(timer: KitchenTimer): string {
  return timer.appliance === null || timer.label_code === 'preheat' ? texts.alarm.seen : texts.alarm.stopped(timer.appliance)
}

/**
 * Un cuisinier : le prénom d'un membre du foyer, celui d'un cuisinier sans compte, ou « quelqu’un ». Dans la cuisine rouverte sans
 * réseau, aucun prénom n'est gardé ni lu : « l’autre cuisinier » (§ 19). Sans majuscule : une phrase qui commence par lui la met.
 */
export function cookName(cook: OtherCook, foyer: Foyer | undefined) {
  if (foyer === undefined) return cook.name ?? texts.otherCook
  const member = foyer.members.find((each) => each.id === cook.person_id)
  return member === undefined ? (cook.name ?? texts.someone) : memberName(member)
}

/** La première chose que la prochaine étape attend : un minuteur qui tourne ou sonne, l'étape d'un autre cuisinier, ou rien de dit. */
export function waitingPhrase(kitchen: Kitchen, titleOf: (recipeId: string) => string, nameOf: (cook: OtherCook) => string): Phrase {
  if (kitchen.my_cook_id === null) return texts.waiting.away
  const awaited = kitchen.waiting_for[0]
  if (awaited === undefined) return texts.waiting.alone
  if (awaited.ready_in_min !== null) {
    const titles = kitchen.timers.find((timer) => timer.step_id === awaited.step_id)?.recipe_ids.map(titleOf) ?? []
    if (titles.length === 0) return texts.waiting.alone
    const title = titles.join(' + ')
    return awaited.ready_in_min === 0 ? texts.waiting.ringing(title) : texts.waiting.timer(title, formatDuration(awaited.ready_in_min))
  }
  const cook = kitchen.others.find((other) => other.current?.step_id === awaited.step_id)
  return cook === undefined ? texts.waiting.alone : texts.waiting.cook(nameOf(cook))
}
