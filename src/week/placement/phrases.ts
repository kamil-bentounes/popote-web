import type { PlacementProposal } from '../../api/ressources/placement'
import type { Week } from '../../api/ressources/week'
import type { Phrase } from '../../textes/budget'
import { week as texts, type Who } from '../../textes/week'
import { formatWeekdayIn, offsetFrom } from '../days'
import { momentIn } from '../meal/phrases'
import { inEatingOrder } from './plan'
import type { PlacementStep } from './usePlacement'

const dayIn = (today: string, day: string) => texts.dayWord(offsetFrom(today, day), formatWeekdayIn(today, day))

/**
 * « Vos dîners jusqu'à jeudi. Le frigo d'abord, le congélateur ensuite. Ça te va ? » ; un seul repas se dit tel quel : « Ce soir,
 * gratin pour vous deux. Ça te va ? ».
 */
export function recapPhrase(proposal: PlacementProposal, week: Week): Phrase {
  const { today } = week
  const placed = inEatingOrder(proposal)
  const last = placed.at(-1)
  if (last === undefined) return { strong: texts.placement.nothing }
  if (placed.every((assignment) => assignment.day === last.day && assignment.meal === last.meal)) {
    const eatersByDish = new Map<string, string[]>()
    for (const { dish, person_id } of placed) eatersByDish.set(dish.short_name, [...(eatersByDish.get(dish.short_name) ?? []), person_id])
    const alone = week.people.length <= 1
    const servings = [...eatersByDish].map(([dish, eaters]) => ({ dish, who: alone ? null : whoOf(eaters, week) }))
    return texts.placement.recapOneMeal(momentIn(today, last.day, last.meal), servings)
  }
  const meals = new Set(placed.map((assignment) => assignment.meal))
  const fromFreezer = placed.some((assignment) => assignment.portion_state === 'freezer')
  const fromFridge = placed.some((assignment) => assignment.portion_state !== 'freezer')
  return texts.placement.recap(
    meals.size === 2 ? 'both' : meals.has('lunch') ? 'lunch' : 'dinner',
    whoOf([...new Set(placed.map((assignment) => assignment.person_id))], week),
    last.day === today ? momentIn(today, last.day, last.meal) : dayIn(today, last.day),
    fromFridge && fromFreezer,
  )
}

/** Qui reçoit les parts : moi, l'autre membre, ou nous deux ; un ancien membre, sans nom à dire, compte avec le foyer. */
function whoOf(personIds: readonly string[], { me, people }: Week): Who {
  if (personIds.length !== 1) return { kind: 'both' }
  if (personIds[0] === me) return { kind: 'me' }
  const firstName = people.find((person) => person.person_id === personIds[0])?.first_name
  return firstName === undefined ? { kind: 'both' } : { kind: 'other', firstName }
}

type WontLast = PlacementProposal['wont_last'][number]

/**
 * Une note de la proposition ; `freeze` : des parts qui ne tiendront pas et que « Congeler » permet, d'où « Je les congèle ? ». Sinon, la
 * note dit pourquoi : la recette ne se congèle pas, les parts ont cuit il y a plus de deux jours, ou elles sont sorties du congélateur.
 */
export type ProposalNote = { text: string; freeze: WontLast | null }

/**
 * Ce que la proposition dit en plus (§ 5.1) : les soirs remplis par défaut, ce qui reste libre, ce qui ne tiendra pas. Un membre
 * par défaut ne se dit que s'il reçoit une part : sinon, ses soirs ne sont pas remplis.
 */
export function proposalNotes(proposal: PlacementProposal): ProposalNote[] {
  const served = new Set(proposal.assignments.map((assignment) => assignment.person_id))
  const said = (text: string): ProposalNote => ({ text, freeze: null })
  return [
    ...proposal.defaults_for.filter((member) => served.has(member.person_id)).map((member) => said(texts.placement.defaultsFor(member.first_name))),
    ...lastingFree(proposal).map((free) => said(texts.placement.leftFree(free.count, free.dish.short_name, free.state))),
    ...proposal.wont_last.map((wont) => {
      const line = texts.placement.wontLast(wont.count, wont.dish.short_name)
      if (wont.freezable === 'no') return said(`${line} ${texts.placement.notFreezable}`)
      if (wont.freezable === 'too_late') return said(`${line} ${texts.placement.tooLateToFreeze(wont.count)}`)
      if (wont.freezable === 'taken_out') return said(`${line} ${texts.placement.takenOut(wont.count)}`)
      return { text: line, freeze: wont }
    }),
  ]
}

type FreePortions = PlacementProposal['left_free'][number]

const SOONEST_GONE: readonly FreePortions['state'][] = ['taken_out', 'fridge', 'freezer']

/**
 * Les parts libres qui tiendront : `wont_last` est pris dans `left_free` (« parmi elles », dit le contrat), le compter dans « Il
 * reste » aussi dirait deux fois les mêmes parts. Celles qui ne tiendront pas sont retirées d'abord des sorties, puis du frigo.
 */
function lastingFree({ left_free, wont_last }: PlacementProposal): FreePortions[] {
  const spoiling = new Map<string, number>()
  for (const { dish, count } of wont_last) spoiling.set(dish.dish_id, (spoiling.get(dish.dish_id) ?? 0) + count)
  const lasting = new Map<FreePortions, number>()
  for (const free of [...left_free].sort((a, b) => SOONEST_GONE.indexOf(a.state) - SOONEST_GONE.indexOf(b.state))) {
    const due = spoiling.get(free.dish.dish_id) ?? 0
    const removed = Math.min(free.count, due)
    spoiling.set(free.dish.dish_id, due - removed)
    lasting.set(free, free.count - removed)
  }
  return left_free.flatMap((free) => {
    const count = lasting.get(free) ?? 0
    return count > 0 ? [{ ...free, count }] : []
  })
}

/** Le plat qu'il faudra sortir le premier, et combien de ses parts congelées sont posées : « Je te dirai quand sortir les parts de curry. » */
export function firstToTakeOut(proposal: PlacementProposal): { dish: string; count: number } | null {
  const frozen = inEatingOrder(proposal).filter((assignment) => assignment.portion_state === 'freezer')
  const first = frozen[0]
  if (first === undefined) return null
  return { dish: first.dish.short_name, count: frozen.filter((assignment) => assignment.dish.dish_id === first.dish.dish_id).length }
}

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
    case 'empty': {
      if (step.proposal.left_free.length === 0) return { strong: texts.placement.nothing }
      if (lastingFree(step.proposal).length > 0) return texts.placement.noRoom(dayIn(week.today, step.proposal.horizon))
      // Toutes tournent avant l'horizon : aucun repas à remplir de libre avant la date de la dernière, sinon elle y serait.
      const latest = step.proposal.wont_last.reduce((last, { due_on }) => (due_on > last ? due_on : last), week.today)
      return texts.placement.noRoomBefore(dayIn(week.today, latest))
    }
    case 'done':
      return texts.placement.done(firstToTakeOut(step.proposal))
  }
}
