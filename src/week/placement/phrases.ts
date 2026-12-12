import type { PlacementProposal } from '../../api/ressources/placement'
import type { Week } from '../../api/ressources/week'
import type { Phrase } from '../../textes/budget'
import { week as texts } from '../../textes/week'
import { formatWeekdayIn, offsetFrom } from '../days'
import { inEatingOrder } from './plan'
import type { PlacementStep } from './usePlacement'

/** « Vos dîners jusqu'à jeudi. Le frigo d'abord, le congélateur ensuite. Ça te va ? » */
export function recapPhrase(proposal: PlacementProposal, { today, people }: Week): Phrase {
  const placed = inEatingOrder(proposal)
  const meals = new Set(placed.map((assignment) => assignment.meal))
  const last = placed.at(-1)?.day ?? today
  const fromFreezer = placed.some((assignment) => assignment.portion_state === 'freezer')
  const fromFridge = placed.some((assignment) => assignment.portion_state !== 'freezer')
  return texts.placement.recap(
    meals.size === 2 ? 'both' : meals.has('lunch') ? 'lunch' : 'dinner',
    people.length <= 1,
    texts.dayWord(offsetFrom(today, last), formatWeekdayIn(today, last)),
    fromFridge && fromFreezer,
  )
}

/** Ce que la proposition dit en plus (§ 5.1) : les soirs remplis par défaut, ce qui reste libre, ce qui ne tiendra pas. */
export function proposalNotes(proposal: PlacementProposal): string[] {
  return [
    ...proposal.defaults_for.map((member) => texts.placement.defaultsFor(member.first_name)),
    ...proposal.left_free.map((free) => texts.placement.leftFree(free.count, free.dish.short_name, free.state)),
    ...proposal.wont_last.map(({ count, dish, freezable }) => {
      const line = texts.placement.wontLast(count, dish.short_name)
      return freezable === 'no' ? `${line} ${texts.placement.notFreezable}` : line
    }),
  ]
}

/** Le plat qu'il faudra sortir le premier : « Je te dirai quand sortir les parts de curry. » */
export const firstToTakeOut = (proposal: PlacementProposal): string | null =>
  inEatingOrder(proposal).find((assignment) => assignment.portion_state === 'freezer')?.dish.short_name ?? null

/** Ce que dit la bulle pendant le placement ; `null` hors du placement : la bulle de la semaine reprend. */
export function placementPhrase(step: PlacementStep, week: Week): Phrase | null {
  switch (step.kind) {
    case 'idle':
      return null
    case 'asking':
      return { strong: texts.placement.fillMeals.title }
    case 'reading':
      return { strong: texts.placement.reading }
    case 'unread':
      return { strong: texts.placement.unread }
    case 'proposing': {
      const recap = recapPhrase(step.proposal, week)
      if (!step.changed) return recap
      const { strong, after } = texts.placement.weekChanged
      return { strong, after: `${after} ${recap.strong}${recap.after ?? ''}` }
    }
    case 'empty':
      return { strong: texts.placement.nothing }
    case 'done':
      return texts.placement.done(firstToTakeOut(step.proposal))
  }
}
