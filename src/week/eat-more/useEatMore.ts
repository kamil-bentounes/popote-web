import { useMutation, useMutationState, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi, ErreurReseau } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import { daysKey } from '../../api/ressources/day'
import { dishKey, dishOptions, selectionOptions, type DishDetail, type DishPortion } from '../../api/ressources/dish'
import { fridgeKey, fridgeOptions, type FridgeDish } from '../../api/ressources/fridge'
import { changeMeal, MealRefused, type MealChange, type MealConsequence } from '../../api/ressources/meals'
import { MealConflict, postMealEntry, todayOptions, type NewMealEntry, type ReplacementOffer } from '../../api/ressources/today'
import { weekOptions, type Week, type WeekMeal } from '../../api/ressources/week'
import { reessaie } from '../../api/reprises'
import { useEnLigne } from '../../etats/reseau'
import type { Phrase } from '../../textes/budget'
import { week as texts } from '../../textes/week'
import { momentIn, refusalPhrase, takeOutPhrase, touchedByChange, type ChangeContext } from '../meal/phrases'

export type Place = 'fridge' | 'freezer'
type Dish = DishDetail['dish']

/** Le repas où je mange en plus, et ce qu'il faut pour dire à qui il manquera une part : aujourd'hui, moi, les membres. */
export interface EatMoreTarget {
  today: string
  me: string
  people: Week['people']
  day: string
  meal: WeekMeal['meal']
}

/** Une part que je prends : son plat, son étagère, et la version que la sélection vient de rendre. */
interface Chosen {
  dish: Dish
  place: Place
  portion: DishPortion
  version: number
}

/**
 * Un plat d'une étagère et son compteur. Le plus que j'en peux prendre est ce que l'étagère annonce tant que ses parts ne sont pas lues,
 * puis les parts que la sélection permet ; elles se lisent dès la première prise (`loading`), et peuvent ne pas se lire (`unread`).
 */
export interface ShelfDish {
  key: string
  place: Place
  dish: FridgeDish
  /** Les parts que l'étagère annonce : celles de la carte, ou, sur un repas passé, celles qu'on peut prendre. */
  portions: number
  count: number
  max: number
  loading: boolean
  unread: boolean
  retry: () => void
}

/** Les compteurs, le récapitulatif avant « Noter », puis, la saisie notée, les remplacements proposés pour mes repas, un à un. */
export type EatMoreStep = { kind: 'pick' } | { kind: 'recap' } | { kind: 'offer'; offers: readonly ReplacementOffer[] }

/** Une écriture de la feuille. Son identifiant et sa clé naissent au toucher et se gardent d'un essai à l'autre. */
type EatMoreWrite =
  | { kind: 'entry'; entry: NewMealEntry; dishIds: readonly string[]; key: CleIdempotence }
  | { kind: 'offer'; change: MealChange; offers: readonly ReplacementOffer[]; key: CleIdempotence }

/** Une écriture pas encore notée : son issue est inconnue (à rejouer à l'identique), ou elle est refusée sans raison à dire. */
export type EatMoreFailure = { status: 'uncertain' | 'refused'; write: EatMoreWrite }

// Une seule clé pour toutes les écritures de la feuille : rouverte, elle sait qu'une écriture part encore (hors ligne, par exemple).
const EAT_MORE_KEY = ['eat-more'] as const
// Le plus de parts qu'une sélection rend (`count`, 1 à 50) : au-delà, les dernières ne se proposent pas.
const SELECTION_MAX = 50
const PART_CODES = new Set(['parts_changees', 'part_plus_disponible', 'part_non_eligible'])

// Le serveur traite encore la même clé : l'issue n'est pas connue, et rejouer la même clé ne fera pas l'écriture deux fois.
const unknownOutcome = (error: Error) => error instanceof ErreurReseau || (error instanceof ErreurApi && error.code === 'requete_en_cours')

/** « Si j'ai bien compris : 2 parts de gratin et 1 part de curry (à décongeler), ≈ 1 450 kcal, 70 g de protéines. » */
function recapPhrase(shelves: readonly { shelf: ShelfDish; parts: readonly Chosen[] }[]): Phrase {
  const items = shelves
    .filter(({ shelf }) => shelf.count > 0)
    .map(({ shelf, parts }) =>
      texts.eatMore.item(shelf.count, shelf.dish.short_name, { thaw: shelf.place === 'freezer', unknown: parts.some(({ portion }) => portion.values_unknown) }),
    )
  // Une part aux valeurs inconnues vaut 0 pour l'API : la compter dirait un total juste qui ne l'est pas.
  const chosen = shelves.flatMap(({ parts }) => parts)
  const known = chosen.filter(({ portion }) => !portion.values_unknown)
  if (known.length === 0) return texts.eatMore.recap(items, null)
  const kcal = known.reduce((sum, { portion }) => sum + portion.kcal, 0)
  const protein = known.reduce((sum, { portion }) => sum + portion.protein_g, 0)
  return texts.eatMore.recap(items, { kcal: Math.round(kcal), protein: Math.round(protein), partial: known.length < chosen.length })
}

/** « Il t'en manquera une lundi soir. », une fois par repas à venir dont une part prise était prévue. */
function missingPhrases(target: EatMoreTarget, chosen: readonly Chosen[]): Phrase[] {
  const meals = new Map<string, Phrase>()
  for (const { portion } of chosen) {
    const planned = portion.planned_on
    if (planned === null || planned.day < target.today) continue
    const name = planned.person_id === target.me ? null : (target.people.find((person) => person.person_id === planned.person_id)?.first_name ?? texts.bubble.someone)
    meals.set(`${planned.day} ${planned.meal} ${planned.person_id}`, texts.eatMore.missing(momentIn(target.today, planned.day, planned.meal), name))
  }
  return [...meals.values()]
}

/**
 * « + Manger autre chose en plus » (§ 6.1) : des parts du frigo et du congélateur, notées sur le repas visé en plus de ce qui y est,
 * après un récapitulatif. Les parts prises sont celles que le serveur choisit pour « manger », dans son ordre : l'écran ne trie rien ;
 * la part prévue de ce repas pour moi n'en est jamais une. Notée, la saisie vide les repas prévus de ces parts, et Popote propose de
 * remplacer les miens. Un seul envoi à la fois, même sous un double appui ; fermée, la feuille laisse partir l'écriture, et les
 * lectures se refont.
 */
export function useEatMore({ target, onDone }: { target: EatMoreTarget; onDone: (phrase: Phrase) => void }) {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const fridge = useQuery(fridgeOptions(null))
  const [counts, setCounts] = useState<ReadonlyMap<string, number>>(new Map())
  const [step, setStep] = useState<EatMoreStep>({ kind: 'pick' })
  const [said, setSaid] = useState<Phrase | null>(null)
  const [failure, setFailure] = useState<EatMoreFailure | null>(null)

  // Une part ne se mange pas avant sa cuisson : sur un repas passé, celles cuites après ne se proposent pas (le serveur les refuse).
  const cookedAfter = (cookedOn: string | null) => cookedOn !== null && cookedOn > target.day
  const stocked = fridge.data === undefined ? [] : (['fridge', 'freezer'] as const).flatMap((place) =>
    fridge.data.places[place].dishes.filter((dish) => dish.portions > 0).map((dish) => ({ place, dish, key: `${place} ${dish.dish_id}` })),
  )
  const onShelves = stocked.filter(({ dish }) => !cookedAfter(dish.cooked_on))
  const wanted = [...new Set(onShelves.filter(({ key }) => (counts.get(key) ?? 0) > 0).map(({ dish }) => dish.dish_id))]
  // Sur un repas passé, la carte ne dit que le jour de la plus ancienne part du plat, même à jeter : ses parts se lisent d'emblée,
  // et l'étagère ne montre que celles qu'on peut prendre.
  const past = target.day < target.today
  const read = past ? [...new Set(onShelves.map(({ dish }) => dish.dish_id))] : wanted
  const details = useQueries({ queries: read.map((dishId) => dishOptions(dishId)) })
  const selections = useQueries({
    queries: read.map((dishId, index) => {
      const portions = details[index]?.data?.portions.length ?? 1
      return { ...selectionOptions(dishId, 'eat', Math.min(SELECTION_MAX, Math.max(1, portions))), enabled: details[index]?.data !== undefined }
    }),
  })

  const thisMeal = ({ planned_on: planned }: DishPortion) => planned?.day === target.day && planned.meal === target.meal && planned.person_id === target.me
  const partsOf = (dishId: string, place: Place): Chosen[] | undefined => {
    const index = read.indexOf(dishId)
    const detail = details[index]?.data
    const selection = selections[index]?.data
    if (detail === undefined || selection === undefined) return undefined
    const portions = new Map(detail.portions.map((portion) => [portion.portion_id, portion]))
    return selection.portions.flatMap(({ portion_id, version }) => {
      const portion = portions.get(portion_id)
      return portion !== undefined && portion.place === place && portion.allowed.eat && !thisMeal(portion) && !cookedAfter(portion.cooked_on)
        ? [{ dish: detail.dish, place, portion, version }]
        : []
    })
  }

  const shelves = onShelves.flatMap(({ place, dish, key }) => {
    const index = read.indexOf(dish.dish_id)
    const detail = details[index]
    const selection = selections[index]
    const parts = partsOf(dish.dish_id, place)
    if (past && parts?.length === 0) return []
    const max = parts?.length ?? dish.portions
    const unread = detail?.isError === true || selection?.isError === true
    const shelf: ShelfDish = {
      key,
      place,
      dish,
      portions: past ? max : dish.portions,
      count: Math.min(counts.get(key) ?? 0, max),
      max,
      loading: index >= 0 && parts === undefined && !unread,
      unread,
      retry: () => void (detail?.isError === true ? detail.refetch() : selection?.refetch()),
    }
    return [{ shelf, parts: parts?.slice(0, shelf.count) ?? [] }]
  })
  const chosen = shelves.flatMap(({ parts }) => parts)
  const counted = shelves.map(({ shelf }) => shelf)

  // Les écritures en cours, de cette feuille ou d'une précédente, refermée avant la réponse.
  const writes = useMutationState({ filters: { mutationKey: EAT_MORE_KEY, status: 'pending' }, select: (mutation) => mutation.state.isPaused })

  const reread = (dishIds: readonly string[], noted: boolean) => {
    for (const queryKey of [weekOptions.queryKey, todayOptions.queryKey, fridgeKey, daysKey]) void queryClient.invalidateQueries({ queryKey })
    // Notées, les parts prises ont quitté le frigo, et le plat avec, s'il n'en restait pas d'autre : ses fiches se relisent au prochain regard.
    for (const dishId of dishIds) void queryClient.invalidateQueries({ queryKey: dishKey(dishId), refetchType: noted ? 'none' : 'active' })
  }

  const mutation = useMutation({
    mutationKey: EAT_MORE_KEY,
    retry: reessaie,
    mutationFn: async (write: EatMoreWrite) => {
      if (write.kind === 'offer') return { offers: [], consequences: (await changeMeal(write.change, write.key)).consequences }
      return { offers: (await postMealEntry(write.entry, write.key)).replacement_offers, consequences: [] }
    },
    // Ce qui suit vaut même la feuille fermée : la semaine, le jour, le frigo et les plats touchés se relisent.
    onSettled: (_result, error, write) => {
      if (error === null || !unknownOutcome(error)) reread(write.kind === 'entry' ? write.dishIds : [], error === null)
    },
  })

  // L'état de la mutation ne se rend qu'après coup : deux appuis dans la même tâche (un double appui) le verraient libre tous les deux.
  // Le verrou ne se lève qu'à l'étape suivante ou sur un échec : la feuille qui se ferme garde son bouton le temps de partir.
  const sending = useRef(false)

  const settle = (phrase: Phrase | null, next: EatMoreStep) => {
    sending.current = false
    setFailure(null)
    setSaid(phrase)
    setStep(next)
  }

  /** Le remplacement suivant, ou la fin : Popote dit la dernière phrase, sinon « C'est noté. ». */
  const nextOffer = (offers: readonly ReplacementOffer[], phrase: Phrase | null) => {
    if (offers.length > 0) settle(phrase, { kind: 'offer', offers })
    else onDone(phrase ?? texts.eatMore.noted)
  }

  const offerContext = (offer: ReplacementOffer): ChangeContext => ({
    today: target.today,
    me: target.me,
    people: target.people,
    dishNames: new Map([[offer.dish_id, offer.short_name]]),
  })

  const succeeded = (offers: readonly ReplacementOffer[], consequences: readonly MealConsequence[], write: EatMoreWrite) => {
    if (write.kind === 'offer') {
      const [offer] = write.offers as [ReplacementOffer]
      const moved = texts.meal.moved(offer.short_name, momentIn(target.today, offer.day, offer.meal), null)
      nextOffer(write.offers.slice(1), takeOutPhrase(consequences, offerContext(offer)) ?? moved)
      return
    }
    // Les repas de l'autre membre, c'est sa bulle qui les propose.
    nextOffer(offers.filter((offer) => offer.person_id === target.me), null)
  }

  const failed = (error: Error, write: EatMoreWrite) => {
    sending.current = false
    if (unknownOutcome(error)) setFailure({ status: 'uncertain', write })
    else if (write.kind === 'entry' && error instanceof MealConflict) {
      // Une part a changé, ou le repas : rien n'est écrit, on revient aux compteurs, que les lectures refaites remettent à jour.
      settle(PART_CODES.has(error.code) ? texts.eatMore.changed : texts.meal.changedBy(null), { kind: 'pick' })
    } else if (write.kind === 'offer' && error instanceof MealRefused) {
      const [offer] = write.offers as [ReplacementOffer]
      nextOffer(write.offers.slice(1), refusalPhrase(error, touchedByChange(write.change), offerContext(offer)))
    } else setFailure({ status: 'refused', write })
  }

  const start = (write: EatMoreWrite) => {
    if (sending.current || writes.length > 0) return
    sending.current = true
    setFailure(null)
    mutation.mutate(write, {
      onSuccess: ({ offers, consequences }) => succeeded(offers, consequences, write),
      onError: (error) => failed(error, write),
    })
  }

  const setCount = (shelf: ShelfDish, count: number) => setCounts((current) => new Map(current).set(shelf.key, count))

  return {
    fridge,
    shelves: counted,
    /** Le frigo a des parts, mais aucune d'avant le repas visé qu'on puisse y prendre. */
    allCookedAfter: counted.length === 0 && stocked.length > 0,
    step,
    /** Ce que Popote dit de la dernière écriture : `null`, rien. */
    said,
    failure,
    recap: recapPhrase(shelves),
    missing: missingPhrases(target, chosen),
    /** Au moins une part prise, et toutes celles des compteurs lues. */
    ready: chosen.length > 0 && counted.every((shelf) => shelf.count === 0 || (!shelf.loading && !shelf.unread)),
    /** Des parts se lisent encore. */
    reading: counted.some((shelf) => shelf.loading),
    /** Hors ligne, l'écriture attend le réseau : seule l'absence de réseau fait dire « En attente. ». */
    pending: writes.some((paused) => paused) && !online,
    busy: writes.length > 0,
    more: (shelf: ShelfDish) => {
      if (!shelf.loading && shelf.count < shelf.max) setCount(shelf, shelf.count + 1)
    },
    less: (shelf: ShelfDish) => {
      if (shelf.count > 0) setCount(shelf, shelf.count - 1)
    },
    /** « C'est tout » : le récapitulatif, rien n'est écrit. */
    review: () => settle(null, { kind: 'recap' }),
    /** « Modifier » : retour aux compteurs, qui gardent leurs parts. */
    edit: () => settle(null, { kind: 'pick' }),
    /** « Noter » : les parts du récapitulatif, sur le repas visé, en plus de ce qui y est. */
    note: () => {
      const items = chosen.map(({ portion, version }) => ({ type: 'chosen_portion' as const, portion_id: portion.portion_id, portion_version: version, expired_ok: false }))
      const entry = { id: crypto.randomUUID(), day: target.day, meal: target.meal, items }
      start({ kind: 'entry', entry, dishIds: wanted, key: nouvelleCle() })
    },
    /** « Oui » : la part proposée va à mon repas, à la version lue de sa case. */
    accept: () => {
      if (step.kind !== 'offer') return
      const [offer] = step.offers as [ReplacementOffer]
      const plan = { kind: 'portion' as const, dish_id: offer.dish_id, portion_id: offer.portion_id }
      const change = { id: crypto.randomUUID(), day: offer.day, meal: offer.meal, persons: [{ person_id: offer.person_id, slot_version: offer.slot_version, plan }] }
      start({ kind: 'offer', change, offers: step.offers, key: nouvelleCle() })
    },
    /** « Je verrai » : le repas reste à remplir. */
    decline: () => {
      if (step.kind === 'offer') nextOffer(step.offers.slice(1), said)
    },
    /** Rejoue l'écriture à l'issue inconnue, même identifiant, même clé : le serveur ne la fera pas deux fois. */
    retry: (failed: EatMoreFailure) => start(failed.write),
  }
}

export type EatMoreState = ReturnType<typeof useEatMore>
