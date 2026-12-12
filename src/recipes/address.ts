import { QUERY_MAX_LENGTH, RECIPE_FILTERS, type RecipeFilter, type RecipeSearch } from '../api/ressources/recipes'

/** Ce que l'adresse de `/recettes` garde de la liste : revenir d'une fiche retrouve la même recherche et les mêmes filtres. */
export interface RecipesAddress {
  q?: string
  filters?: RecipeFilter[]
}

/**
 * Le validateur de l'adresse : la recherche, sans espaces autour et bornée comme l'API la borne ; les filtres connus seulement, sans
 * doublon et dans l'ordre de l'écran. Un paramètre vide n'est pas écrit : l'adresse de la liste entière reste `/recettes`.
 */
export function readRecipesAddress(search: Record<string, unknown>): RecipesAddress {
  const q = typeof search.q === 'string' ? search.q.trim().slice(0, QUERY_MAX_LENGTH) : ''
  const asked: unknown[] = Array.isArray(search.filters) ? search.filters : []
  const filters = RECIPE_FILTERS.filter((filter) => asked.includes(filter))
  return { ...(q === '' ? {} : { q }), ...(filters.length === 0 ? {} : { filters }) }
}

export const toRecipeSearch = ({ q = '', filters = [] }: RecipesAddress): RecipeSearch => ({ q, filters })
