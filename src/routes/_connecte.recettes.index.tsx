import { createFileRoute } from '@tanstack/react-router'
import { recipesOptions } from '../api/ressources/recipes'
import { ErreurRoute } from '../etats/ErreurRoute'
import { readRecipesAddress, toRecipeSearch } from '../recipes/address'
import { RecipesScreen } from '../recipes/RecipesScreen'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/recettes/')({
  validateSearch: readRecipesAddress,
  loaderDeps: ({ search }) => toRecipeSearch(search),
  // Sans attendre : le champ et les filtres s'affichent avant la réponse. « Réessayer » (qui recharge la route) relance la lecture.
  loader: ({ context, deps }) => {
    void context.queryClient.prefetchInfiniteQuery(recipesOptions(deps))
  },
  component: RecipesScreen,
  head: () => ({ meta: [{ title: navigation.titreRecettes }] }),
  errorComponent: ErreurRoute,
})
