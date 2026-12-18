import type { MealCard, MealSlot, Week, WeekMeal } from '../api/ressources/week'
import { week as texts } from '../textes/week'
import { formatWeekdayNumber } from './days'
import { labelText, planName } from './phrases'

type Member = Week['people'][number]

/** Ce qu'une ligne d'un repas montre : une carte (un plat, « Resto »), ou les membres dont le repas est vide, « pas là » ou « rien ». */
export interface MealEntry {
  key: string
  kind: 'dish' | 'empty' | 'away' | 'nothing'
  /** Ce qu'on mange (« lasagnes », « Resto ») ou l'état du repas (« rien de prévu ») ; la vignette d'une carte en prend l'initiale. */
  name: string
  /** Le texte de la ligne : `name`, ou « pas noté : lasagnes »… */
  text: string
  /** Un repas passé qui attend sa note : la ligne le dit en mots, et sa couleur le redit. */
  notNoted: boolean
  /** Ceux dont c'est le repas, quand les dire apprend quelque chose : vide sinon. */
  eaters: readonly Member[]
  /** Les membres montrés que la ligne regroupe : ceux que touche un changement de ce repas. */
  personIds: readonly string[]
  /** La carte de la ligne, nulle pour un repas vide, « pas là » ou « rien ». */
  card: MealCard | null
  /** Ce qui suit le nom, en petit : « part de Léa », « à sortir lundi soir ». */
  details: readonly string[]
  eaten: boolean
  /** Ce qu'un lecteur d'écran lit de la ligne (§ 16) : « mercredi 18, soir : curry, pour Sam et Léa, à sortir mardi soir ». */
  sentence: string
}

export interface MealView {
  today: string
  day: string
  people: readonly Member[]
  /** Les membres montrés : tous, ou moi seul (« Moi seulement »). */
  shown: ReadonlySet<string>
}

/** Ce qui retrouve le bouton d'une ligne (`[data-entry="…"]`), pour lui rendre le focus. */
export const entryId = (day: string, meal: WeekMeal['meal'], entryKey: string) => `${day} ${meal} ${entryKey}`

/** Ce qui distingue une carte des autres cartes de son repas : l'API n'en pose qu'une par plat et par étiquette. */
export const cardKey = (card: MealCard) => `${card.kind}-${card.kind === 'portion' ? card.dish_id : card.text}-${card.label?.code ?? ''}`

const NOTED: readonly MealSlot['state'][] = ['eaten', 'eaten_other', 'nothing_eaten']

type DotState = Parameters<typeof texts.dot>[1]

/**
 * « Je ne sais plus » (§ 4.4) retire le repas du rattrapage sans le noter : l'API ne le dit plus à noter, mais il reste « pas noté »
 * (elle efface `skipped` dès que la case est notée).
 */
const awaitsNote = (slot: MealSlot) => slot.needs_noting || slot.skipped

/**
 * Le point d'un repas sur le bandeau (§ 5) : plein dès qu'un membre montré a un repas prévu ou noté. « Pas là » n'est pas un repas
 * prévu. Son nom dit « pas noté », comme la liste, dès que le repas passé d'un membre montré attend sa note, même noté par l'autre ;
 * sinon « noté » quand tous ceux qui ont un repas l'ont noté ; « pas là » quand aucun membre montré n'est là (S1 : un état à part,
 * jamais « rien de prévu »), mais « rien de prévu » quand l'un n'est pas là et l'autre n'a rien.
 */
export function mealDot(meal: WeekMeal, shown: ReadonlySet<string>): { filled: boolean; state: DotState } {
  const slots = meal.slots.filter((slot) => shown.has(slot.person_id))
  const filled = slots.filter((slot) => slot.state !== 'nothing_planned' && slot.state !== 'away')
  return { filled: filled.length > 0, state: dotState(slots, filled) }
}

function dotState(slots: readonly MealSlot[], filled: readonly MealSlot[]): DotState {
  if (slots.some(awaitsNote)) return 'unnoted'
  if (filled.length === 0) return slots.length > 0 && slots.every((slot) => slot.state === 'away') ? 'away' : 'empty'
  return filled.every((slot) => NOTED.includes(slot.state)) ? 'noted' : 'planned'
}

/** Les lignes d'un repas, dans l'ordre de l'API pour les cartes, puis les repas vides, « pas là » et « rien ». */
export function mealEntries(meal: WeekMeal, view: MealView): MealEntry[] {
  const { people, shown } = view
  const slotOf = (personId: string) => meal.slots.find((slot) => slot.person_id === personId)
  const member = (personId: string) => people.find((person) => person.person_id === personId)
  const members = (ids: readonly string[]) => ids.flatMap((id) => member(id) ?? [])
  const sentence = (parts: readonly (string | null)[]) =>
    texts.mealSentence(formatWeekdayNumber(view.day), meal.meal, parts.filter((part): part is string => part !== null))
  // À deux, dire qui mange : « pour Sam et Léa ». Seul montré (seul au foyer, ou « Moi seulement »), la ligne n'a personne à désigner.
  const together = shown.size > 1
  const forWhom = (ids: readonly string[]) => (together ? texts.forPeople(members(ids).map((person) => person.first_name)) : null)
  const shownIn = (ids: readonly string[]) => ids.filter((id) => shown.has(id))

  const cards = meal.cards.flatMap((card): MealEntry[] => {
    const eaters = shownIn(card.person_ids)
    if (eaters.length === 0) return []
    // La carte ne porte pas le nom du plat : il se lit sur la case de l'un de ceux qui le mangent.
    const plan = eaters.map((id) => slotOf(id)?.plan).find((candidate) => candidate != null)
    const name = card.kind === 'other' ? card.text : plan ? planName(plan) : null
    if (name === null) return []
    const notNoted = meal.slots.some((slot) => eaters.includes(slot.person_id) && awaitsNote(slot))
    const text = notNoted ? texts.notNotedDish(name) : name
    const owner = card.kind === 'portion' && shownIn(card.from_other).length > 0 && plan?.kind === 'portion' && plan.for_person_id !== null ? member(plan.for_person_id) : undefined
    const partOf = owner ? texts.partOf(owner.first_name) : null
    const eaten = card.label?.code === 'eaten'
    const label = card.label && !eaten ? labelText(card.label, view.today) : null
    return [
      {
        key: cardKey(card),
        kind: 'dish',
        name,
        text,
        notNoted,
        eaters: together ? members(eaters) : [],
        personIds: eaters,
        card,
        details: [partOf, label].filter((detail): detail is string => detail !== null),
        eaten,
        sentence: sentence([text, forWhom(eaters), partOf, label, eaten ? texts.label.eaten : null]),
      },
    ]
  })

  // Une case prévue ou mangée a toujours son plan, donc sa carte : seuls les repas vides, « pas là » et « rien » restent à dire.
  const groups = (['nothing_planned', 'away', 'nothing_eaten'] as const).flatMap((state) =>
    [false, true].flatMap((notNoted): MealEntry[] => {
      const ids = meal.slots.filter((slot) => shown.has(slot.person_id) && slot.state === state && slot.plan === null && awaitsNote(slot) === notNoted).map((slot) => slot.person_id)
      if (ids.length === 0) return []
      const kind = state === 'nothing_planned' ? 'empty' : state === 'away' ? 'away' : 'nothing'
      const text = kind === 'empty' && notNoted ? texts.notNoted : texts.slot[state]
      const details = kind === 'away' && notNoted ? [texts.notNoted] : []
      const everyone = ids.length === shown.size
      const eaten = kind === 'nothing'
      return [
        {
          key: `${state}-${notNoted}`,
          kind,
          name: texts.slot[state],
          text,
          notNoted,
          eaters: together && !everyone ? members(ids) : [],
          personIds: ids,
          card: null,
          details,
          eaten,
          sentence: sentence([text, together && !everyone ? forWhom(ids) : null, ...details, eaten ? texts.noted : null]),
        },
      ]
    }),
  )
  return [...cards, ...groups]
}
