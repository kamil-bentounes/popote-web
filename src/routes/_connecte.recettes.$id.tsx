import { createFileRoute, notFound } from '@tanstack/react-router'
import { recipeSheetOptions } from '../api/ressources/recipes'
import { ErreurRoute } from '../etats/ErreurRoute'
import { readSheetAddress, RECIPE_ID } from '../recipes/address'
import { RecipeSheetScreen } from '../recipes/RecipeSheetScreen'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/recettes/$id')({
  validateSearch: readSheetAddress,
  loaderDeps: ({ search }) => ({ servings: search.servings }),
  // Une adresse qui ne nomme pas une recette n'est pas demandée à l'API.
  beforeLoad: ({ params }) => {
    if (!RECIPE_ID.test(params.id)) throw notFound()
  },
  // Sans attendre, comme la liste : les parts changées gardent la fiche d'avant à l'écran pendant qu'elles se lisent.
  loader: ({ context, params, deps }) => {
    void context.queryClient.prefetchQuery(recipeSheetOptions(params.id, deps.servings))
  },
  component: RecipeSheetScreen,
  head: () => ({ meta: [{ title: navigation.titreRecette }] }),
  errorComponent: ErreurRoute,
})
