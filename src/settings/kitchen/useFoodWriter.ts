import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { estRefus } from '../../api/erreurs'
import { nouvelleCle } from '../../api/idempotence'
import { correctFood, foodsOptions, removeFood, StaleFood, type EditableFood, type FoodChange, type FoodCorrection } from '../../api/ressources/foods'
import { kitchenOptions } from '../../api/ressources/kitchen'
import { delaiDeReprise, optionsEcriture, reessaie } from '../../api/reprises'
import { isUncertain } from '../../today/uncertain'

type Attempt = Omit<FoodCorrection, 'signal'>

export interface CorrectionOutcome {
  onCorrected: (food: EditableFood) => void
  /** L'autre a retiré le produit entre-temps : rien n'est écrit, la liste est relue. */
  onGone: () => void
}

const sameChange = (one: FoodChange, other: FoodChange) => JSON.stringify(one) === JSON.stringify(other)

/**
 * Les écritures de « Nos produits », une à la fois. Une correction est un produit, sa version lue, ce qui change et une clé : après une
 * réponse incertaine, « Enregistrer » la rejoue telle quelle et l'API la reconnaît si elle était passée ; un refus l'oublie. La liste ne
 * change qu'à la réponse, ou au produit à jour d'un `412`.
 */
export function useFoodWriter() {
  const queryClient = useQueryClient()
  const correction = useMutation({ ...optionsEcriture(correctFood), retryDelay: delaiDeReprise })
  const removal = useMutation({ mutationFn: removeFood, retry: reessaie, retryDelay: delaiDeReprise })
  const attempt = useRef<Attempt>(undefined)
  // L'état d'une mutation n'est vu qu'au rendu suivant : deux appuis dans la même image passeraient tous deux sans cette garde.
  const busy = useRef(false)
  const [failure, setFailure] = useState<{ foodId: string; error: Error }>()

  const setFoods = (update: (foods: EditableFood[]) => EditableFood[]) => queryClient.setQueryData(foodsOptions.queryKey, (foods) => foods && update(foods))
  const replace = (food: EditableFood) => setFoods((foods) => foods.map((one) => (one.id === food.id ? food : one)))
  const refreshKitchen = () => void queryClient.invalidateQueries({ queryKey: kitchenOptions.queryKey })

  const start = () => {
    if (busy.current) return false
    busy.current = true
    setFailure(undefined)
    return true
  }

  const fail = (foodId: string, error: Error) => {
    if (error instanceof StaleFood) replace(error.current)
    setFailure({ foodId, error })
  }

  const correct = (food: EditableFood, change: FoodChange, { onCorrected, onGone }: CorrectionOutcome) => {
    if (!start()) return
    const previous = attempt.current
    const sent =
      previous?.id === food.id && previous.version === food.version && sameChange(previous.change, change)
        ? previous
        : { id: food.id, version: food.version, change, cle: nouvelleCle() }
    attempt.current = sent
    correction.mutate(sent, {
      onSuccess: (corrected) => {
        attempt.current = undefined
        busy.current = false
        replace(corrected)
        // La cuisine garde une copie du nom et des protéines de son complément.
        if (queryClient.getQueryData(kitchenOptions.queryKey)?.supplement?.food_id === corrected.id) refreshKitchen()
        onCorrected(corrected)
      },
      onError: (error) => {
        if (!isUncertain(error)) attempt.current = undefined
        busy.current = false
        if (estRefus(error, 404, 'produit_introuvable')) {
          void queryClient.invalidateQueries({ queryKey: foodsOptions.queryKey })
          onGone()
        } else fail(food.id, error)
      },
    })
  }

  const remove = (food: EditableFood, onRemoved: () => void) => {
    if (!start()) return
    removal.mutate(
      { id: food.id, version: food.version },
      {
        onSuccess: () => {
          busy.current = false
          setFoods((foods) => foods.filter((one) => one.id !== food.id))
          onRemoved()
        },
        onError: (error) => {
          busy.current = false
          // Devenu le complément entre-temps : la cuisine relue le montre.
          if (estRefus(error, 409, 'produit_complement')) refreshKitchen()
          fail(food.id, error)
        },
      },
    )
  }

  return {
    correct,
    remove,
    /** Le produit dont la correction part, sans réponse encore. */
    correcting: correction.isPending ? correction.variables.id : undefined,
    /** Le produit dont le retrait part, sans réponse encore. */
    removing: removal.isPending ? removal.variables.id : undefined,
    /** Le dernier refus, s'il est celui de ce produit. */
    failureOf: (foodId: string) => (failure?.foodId === foodId ? failure.error : undefined),
    dismiss: () => setFailure(undefined),
  }
}

export type FoodWriter = ReturnType<typeof useFoodWriter>
