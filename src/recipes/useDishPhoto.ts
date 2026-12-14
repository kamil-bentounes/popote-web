import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { delaiDeReprise, reessaie } from '../api/reprises'
import { keepRecipePhoto, rereadRecipes, rereadSheet } from '../api/ressources/recipes'
import { dishPhotoOf, forgetDishPhoto } from './dishPhotoMemory'

/**
 * « Garder cette photo pour le plat » (spec § 8.6) : la première photo lue pour ce brouillon, proposée décochée. La recette gardée,
 * la photo part seulement si la case est cochée ; elle est oubliée dans tous les cas. Son envoi survit à l'écran : la fiche se relit
 * quand il aboutit.
 */
export function useDishPhoto(draftId: string) {
  const queryClient = useQueryClient()
  const [photo] = useState(() => dishPhotoOf(draftId))
  const [chosen, setChosen] = useState(false)
  const sending = useMutation({
    mutationFn: ({ recipeId, photo }: { recipeId: string; photo: Blob }) => keepRecipePhoto(recipeId, photo),
    retry: reessaie,
    retryDelay: delaiDeReprise,
    onSuccess: (_, { recipeId }) => {
      void rereadSheet(queryClient, recipeId)
      void rereadRecipes(queryClient)
    },
  })
  const kept = (recipeId: string) => {
    forgetDishPhoto(draftId)
    if (photo !== null && chosen) sending.mutate({ recipeId, photo })
  }
  const { variables } = sending
  return {
    photo,
    chosen,
    choose: setChosen,
    kept,
    sending: sending.isPending,
    retry: sending.isError && variables !== undefined ? () => sending.mutate(variables) : null,
  }
}
