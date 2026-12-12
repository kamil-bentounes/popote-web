import {
  QUERY_MAX_LENGTH,
  RECIPE_FILTERS,
  SERVINGS_MAX,
  SERVINGS_MIN,
  type RecipeFilter,
  type RecipeSearch,
} from '../api/ressources/recipes'

/** Ce que l'adresse de `/recettes` garde de la liste : revenir d'une fiche retrouve la même recherche et les mêmes filtres. */
export interface RecipesAddress {
  q?: string
  filters?: RecipeFilter[]
}

/**
 * Le validateur de l'adresse : la recherche, sans espaces autour et bornée comme l'API la borne ; les filtres connus seulement, sans
 * doublon et dans l'ordre de l'écran. Un paramètre vide ne s'écrit pas dans l'adresse : celle de la liste entière reste `/recettes`.
 */
export function readRecipesAddress(search: Record<string, unknown>): RecipesAddress {
  const q = typeof search.q === 'string' ? search.q.trim().slice(0, QUERY_MAX_LENGTH) : ''
  const asked: unknown[] = Array.isArray(search.filters) ? search.filters : []
  const filters = RECIPE_FILTERS.filter((filter) => asked.includes(filter))
  // Les clés restent écrites, vides : le routeur garderait sinon la valeur brute de l'adresse, qu'il ne retire pas de lui-même.
  return { q: q === '' ? undefined : q, filters: filters.length === 0 ? undefined : filters }
}

export const toRecipeSearch = ({ q = '', filters = [] }: RecipesAddress): RecipeSearch => ({ q, filters })

/** L'identifiant d'une recette : un UUID, comme l'API les tire. */
export const RECIPE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Ce que l'adresse d'une fiche garde : les parts choisies, absentes tant que ce sont celles de la recette. */
export interface SheetAddress {
  servings?: number
}

/** Les parts que l'API accepte (un entier de 1 à 20) ; d'autres sont ignorées, et la fiche s'ouvre aux parts de la recette. */
export function readSheetAddress(search: Record<string, unknown>): SheetAddress {
  const { servings } = search
  const valid = typeof servings === 'number' && Number.isInteger(servings) && servings >= SERVINGS_MIN && servings <= SERVINGS_MAX
  // Écrit même absent : le routeur garde sinon la valeur brute de l'adresse sous la clé validée.
  return { servings: valid ? servings : undefined }
}
