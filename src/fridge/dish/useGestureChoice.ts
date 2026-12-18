import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { dishKey, selectionOptions, type ChosenPortion, type Correction, type DishDetail, type DishPortion, type Gesture } from '../../api/ressources/dish'

/** Ce que « Corriger » change d'une part. */
export type CorrectedField = 'cooked_on' | 'for_person_id'

/** Ce que « Corriger quoi ? » offre : le jour de cuisson, pour qui, ou « Il y en a moins ». */
export type CorrectionOption = { gesture: 'correct'; field: CorrectedField } | { gesture: 'remove' }

/** Ce qui ouvre « Combien ? » : un geste de la grille, ou une option de « Corriger quoi ? ». */
export type CountedOpening = { gesture: 'eat' | 'take_out' | 'freeze' | 'discard' } | CorrectionOption

/** Ce qui ouvre une étape : « Combien ? », ou « Je l'ai mangée », qui demande quand pour une part à la fois. */
export type Opening = CountedOpening | { gesture: 'ate_expired' }

/** Le bouton qui ouvre une étape, que le focus retrouve au retour : un geste, ou ce que « Corriger » change. */
export type GestureButton = Gesture | CorrectedField

export const buttonOf = (opening: Opening): GestureButton => (opening.gesture === 'correct' ? opening.field : opening.gesture)

/** Ce que la part permet, tel que le serveur le dit : l'écran ne déduit rien de l'état ni de la date (§ 9). */
export const allows = (portion: DishPortion, gesture: Gesture) => (gesture === 'freeze' ? portion.allowed.freeze !== 'no' : portion.allowed[gesture])

/**
 * Ce que « Congèle-les » de la semaine fait congeler (§ 5) : les parts libres du plat. D'une proposition pas encore acceptée (§ 5.1),
 * `wontLast` ne garde que les `count` parts qui ne tiendront pas jusqu'à `dueOn` : celles qu'elle place (`placed`) sont encore libres
 * pour le serveur, et les congeler viderait les repas qu'elle propose.
 */
export type FreezeFree = { wontLast: { dueOn: string; count: number; placed: readonly string[] } | null }

const sameCorrection = (left: Correction, right: Correction) =>
  'cooked_on' in left ? 'cooked_on' in right && left.cooked_on === right.cooked_on : 'for_person_id' in right && left.for_person_id === right.for_person_id

const chosenOf = (portions: readonly DishPortion[]): ChosenPortion[] => portions.map(({ portion_id, version }) => ({ portion_id, version }))

/**
 * « Combien ? » (§ 9) : le nombre de parts, et les parts que le serveur prendrait pour ce nombre. Toucher un jeton change le choix ;
 * changer le nombre rend le choix au serveur. Les versions envoyées sont celles de la fiche : une part changée depuis fait refuser le geste.
 * « Corriger » passe d'abord par « Corriger quoi ? », et ne part qu'une fois choisi ce qu'il change. `freezeFree` (« Congèle-les » de la
 * semaine, § 5) ouvre « Congeler » sur les parts libres : la bulle les compte, et le serveur pourrait en prendre une prévue.
 */
export function useGestureChoice(detail: DishDetail, freezeFree: FreezeFree | null = null) {
  const free = freeToFreeze(detail.portions, freezeFree)
  const [correcting, setCorrecting] = useState(false)
  const [choice, setChoice] = useState<(Opening & { count: number }) | null>(free.length === 0 ? null : { gesture: 'freeze', count: free.length })
  const [override, setOverride] = useState<readonly ChosenPortion[] | null>(free.length === 0 ? null : chosenOf(free))
  // « Congeler » des parts prévues demande d'abord s'il faut vider leurs repas.
  const [asking, setAsking] = useState(false)
  const [correction, setCorrection] = useState<Correction | null>(null)
  const dishId = detail.dish.dish_id
  const counted = choice?.gesture === 'ate_expired' ? null : choice
  const selection = useQuery({ ...selectionOptions(dishId, counted?.gesture ?? 'discard', counted?.count ?? 1), enabled: counted !== null })
  // Le serveur ne prendrait plus aucune part : la fiche lue est en retard sur lui, elle se relit.
  const queryClient = useQueryClient()
  const noneLeft = selection.data?.portions.length === 0
  useEffect(() => {
    if (noneLeft) void queryClient.invalidateQueries({ queryKey: dishKey(dishId), exact: true })
  }, [noneLeft, queryClient, dishId])

  const eligibleTo = (gesture: Gesture) => detail.portions.filter((portion) => allows(portion, gesture))
  const eligible = choice === null ? [] : eligibleTo(choice.gesture)
  const chosen = override ?? selection.data?.portions
  const chosenIds = new Set(chosen?.map((portion) => portion.portion_id))
  const count = chosen?.length ?? choice?.count ?? 0

  const recount = (next: number) => {
    if (choice === null || next < 1 || next > eligible.length) return
    setChoice({ ...choice, count: next })
    setOverride(null)
    setAsking(false)
  }

  return {
    correcting,
    choice,
    selection,
    chosen,
    count,
    max: eligible.length,
    asking,
    /** Ce que « Corriger » changera ; rien tant que la personne ne l'a pas choisi. */
    correction,
    isCorrection: (candidate: Correction) => correction !== null && sameCorrection(correction, candidate),
    /** Les parts choisies, telles que la fiche les montre : leurs repas prévus se disent avant le geste. */
    chosenPortions: detail.portions.filter((portion) => chosenIds.has(portion.portion_id)),
    isChosen: (portion: DishPortion) => chosenIds.has(portion.portion_id),
    isEligible: (portion: DishPortion) => choice !== null && allows(portion, choice.gesture),
    correct: () => setCorrecting(true),
    open: (opening: Opening) => {
      // Le jour de cuisson est celui du plat : la correction prend d'abord toutes les parts qui se corrigent.
      const all = opening.gesture === 'correct' && opening.field === 'cooked_on'
      setChoice({ ...opening, count: all ? eligibleTo('correct').length : 1 })
      // « Je l'ai mangée » ne demande pas au serveur quelle part prendre : la première à jeter de la fiche, qu'un jeton change.
      const first = opening.gesture === 'ate_expired' ? eligibleTo('ate_expired')[0] : undefined
      setOverride(first === undefined ? null : [{ portion_id: first.portion_id, version: first.version }])
      setAsking(false)
      setCorrection(null)
    },
    /** Une étape en arrière : de « Combien ? » au choix d'avant, de « Corriger quoi ? » aux gestes. */
    back: () => (choice === null ? setCorrecting(false) : setChoice(null)),
    /** Le geste fait ou refusé : retour aux gestes. */
    close: () => {
      setChoice(null)
      setCorrecting(false)
    },
    less: () => recount(count - 1),
    more: () => recount(count + 1),
    /** Un geste prend au moins une part : la dernière choisie le reste. « Je l'ai mangée » n'en prend qu'une : le jeton touché. */
    toggle: (portion: DishPortion) => {
      if (choice?.gesture === 'ate_expired') {
        setOverride([{ portion_id: portion.portion_id, version: portion.version }])
        return
      }
      if (chosen === undefined || (chosenIds.has(portion.portion_id) && chosenIds.size === 1)) return
      const next = new Set(chosenIds)
      if (!next.delete(portion.portion_id)) next.add(portion.portion_id)
      setOverride(chosenOf(eligible.filter((part) => next.has(part.portion_id))))
      setAsking(false)
    },
    ask: () => setAsking(true),
    choose: setCorrection,
  }
}

export type GestureChoice = ReturnType<typeof useGestureChoice>

function freeToFreeze(portions: readonly DishPortion[], freezeFree: FreezeFree | null): DishPortion[] {
  if (freezeFree === null) return []
  const free = portions.filter((portion) => portion.planned_on === null && allows(portion, 'freeze'))
  const { wontLast } = freezeFree
  if (wontLast === null) return free
  const placed = new Set(wontLast.placed)
  return free.filter((portion) => portion.due_on === wontLast.dueOn && !placed.has(portion.portion_id)).slice(0, wontLast.count)
}
