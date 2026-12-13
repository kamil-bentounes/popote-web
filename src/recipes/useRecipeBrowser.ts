import { useEffect, useRef, useState } from 'react'
import { useRecipes, type RecipeFilter, type RecipeSearch } from '../api/ressources/recipes'
import { phraseDErreur } from '../etats/phrase-erreur'

/** Une recherche par mot, pas une par lettre : elle part quand la personne a cessé de taper. */
const SETTLE_MS = 250
export const PAGE_SIZE = 10

export type ShowRecipes = (next: { q?: string; filters?: readonly RecipeFilter[] }) => void

/**
 * La liste des recettes (spec du monde Cuisiner, § 7.1), là où elle se montre (`/recettes`, le menu) : la recherche et les filtres
 * vivent dans l'adresse de l'écran, que `show` remplace ; l'API cherche, filtre, ordonne et pagine, l'écran montre ce qu'elle rend.
 */
export function useRecipeBrowser(search: RecipeSearch, show: ShowRecipes) {
  const recipes = useRecipes(search)
  const [typed, setTyped] = useState(search.q)
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(settle.current), [])

  const items = recipes.data?.pages.flatMap((page) => page.items) ?? []
  return {
    search,
    show,
    recipes,
    items,
    typed,
    type: (value: string) => {
      setTyped(value)
      clearTimeout(settle.current)
      settle.current = setTimeout(() => show({ q: value }), SETTLE_MS)
    },
    nothing: recipes.isSuccess && !recipes.isPlaceholderData && items.length === 0,
    failure: recipes.isFetchNextPageError ? phraseDErreur(recipes.error).phrase : null,
  }
}

export type RecipeBrowser = ReturnType<typeof useRecipeBrowser>
