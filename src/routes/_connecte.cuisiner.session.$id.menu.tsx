import { createFileRoute } from '@tanstack/react-router'
import { recipesOptions } from '../api/ressources/recipes'
import { MenuStep } from '../cooking/MenuStep'
import { ErreurRoute } from '../etats/ErreurRoute'
import { readRecipesAddress, toRecipeSearch } from '../recipes/address'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/cuisiner/session/$id/menu')({
  validateSearch: readRecipesAddress,
  loaderDeps: ({ search }) => toRecipeSearch(search),
  // Sans attendre, comme la liste des recettes : le compteur, le champ et les filtres s'affichent avant les vignettes.
  loader: ({ context, deps }) => {
    void context.queryClient.prefetchInfiniteQuery(recipesOptions(deps))
  },
  component: MenuStep,
  head: () => ({ meta: [{ title: navigation.titreMenu }] }),
  errorComponent: ErreurRoute,
})
