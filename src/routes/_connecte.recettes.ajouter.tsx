import { createFileRoute } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { AddRecipeScreen } from '../recipes/AddRecipeScreen'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/recettes/ajouter')({
  component: AddRecipeScreen,
  head: () => ({ meta: [{ title: navigation.titreAjouterRecette }] }),
  errorComponent: ErreurRoute,
})
