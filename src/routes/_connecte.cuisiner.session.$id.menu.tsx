import { createFileRoute } from '@tanstack/react-router'
import { recipesOptions } from '../api/ressources/recipes'
import { MenuStep } from '../cooking/MenuStep'
import { SessionRouteError } from '../cooking/SessionRouteError'
import { readRecipesAddress, toRecipeSearch, type RecipesAddress } from '../recipes/address'
import { navigation } from '../textes/navigation'

/** `propose` : le menu que Popote propose (§ 6.2) ; sans lui, celui qu'on choisit, et la recherche de sa liste de recettes. */
interface MenuAddress extends RecipesAddress {
  propose?: true
}

const readMenuAddress = (search: Record<string, unknown>): MenuAddress => ({
  ...readRecipesAddress(search),
  propose: search.propose === true ? true : undefined,
})

export const Route = createFileRoute('/_connecte/cuisiner/session/$id/menu')({
  validateSearch: readMenuAddress,
  loaderDeps: ({ search }) => ({ propose: search.propose, ...toRecipeSearch(search) }),
  // Sans attendre, comme la liste des recettes : le compteur, le champ et les filtres s'affichent avant les vignettes.
  loader: ({ context, deps: { propose, ...search } }) => {
    if (propose !== true) void context.queryClient.prefetchInfiniteQuery(recipesOptions(search))
  },
  component: MenuStep,
  head: () => ({ meta: [{ title: navigation.titreMenu }] }),
  errorComponent: SessionRouteError,
})
