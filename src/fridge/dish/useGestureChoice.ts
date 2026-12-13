import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { dishKey, selectionOptions, type ChosenPortion, type DishDetail, type DishPortion, type Gesture } from '../../api/ressources/dish'

/** Ce que la part permet, tel que le serveur le dit : l'écran ne déduit rien de l'état ni de la date (§ 9). */
export const allows = (portion: DishPortion, gesture: Gesture) =>
  gesture === 'freeze' ? portion.allowed.freeze !== 'no' : gesture === 'take_out' ? portion.allowed.take_out : portion.allowed.discard

/**
 * « Combien ? » (§ 9) : le nombre de parts, et les parts que le serveur prendrait pour ce nombre. Toucher un jeton change le choix ;
 * changer le nombre rend le choix au serveur. Les versions envoyées sont celles de la fiche : une part changée depuis fait refuser le geste.
 */
export function useGestureChoice(detail: DishDetail) {
  const [choice, setChoice] = useState<{ gesture: Gesture; count: number } | null>(null)
  const [override, setOverride] = useState<readonly ChosenPortion[] | null>(null)
  // « Congeler » des parts prévues demande d'abord s'il faut vider leurs repas.
  const [asking, setAsking] = useState(false)
  const dishId = detail.dish.dish_id
  const selection = useQuery({ ...selectionOptions(dishId, choice?.gesture ?? 'discard', choice?.count ?? 1), enabled: choice !== null })
  // Le serveur ne prendrait plus aucune part : la fiche lue est en retard sur lui, elle se relit.
  const queryClient = useQueryClient()
  const noneLeft = selection.data?.portions.length === 0
  useEffect(() => {
    if (noneLeft) void queryClient.invalidateQueries({ queryKey: dishKey(dishId), exact: true })
  }, [noneLeft, queryClient, dishId])

  const eligible = choice === null ? [] : detail.portions.filter((portion) => allows(portion, choice.gesture))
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
    choice,
    selection,
    chosen,
    count,
    max: eligible.length,
    asking,
    /** Les parts choisies, telles que la fiche les montre : leurs repas prévus se disent avant le geste. */
    chosenPortions: detail.portions.filter((portion) => chosenIds.has(portion.portion_id)),
    isChosen: (portion: DishPortion) => chosenIds.has(portion.portion_id),
    isEligible: (portion: DishPortion) => choice !== null && allows(portion, choice.gesture),
    open: (gesture: Gesture) => {
      setChoice({ gesture, count: 1 })
      setOverride(null)
      setAsking(false)
    },
    close: () => setChoice(null),
    less: () => recount(count - 1),
    more: () => recount(count + 1),
    /** Un geste prend au moins une part : la dernière choisie le reste. */
    toggle: (portion: DishPortion) => {
      if (chosen === undefined || (chosenIds.has(portion.portion_id) && chosenIds.size === 1)) return
      const next = new Set(chosenIds)
      if (!next.delete(portion.portion_id)) next.add(portion.portion_id)
      setOverride(eligible.filter((part) => next.has(part.portion_id)).map(({ portion_id, version }) => ({ portion_id, version })))
      setAsking(false)
    },
    ask: () => setAsking(true),
  }
}

export type GestureChoice = ReturnType<typeof useGestureChoice>
