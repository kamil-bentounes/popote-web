import { infiniteQueryOptions, keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import type { components, paths } from '../recipes-schema'

/*
 * Les recettes du foyer (spec du monde Cuisiner, § 7). La route n'est pas encore dans le contrat épinglé : ses types viennent de
 * `recipes-schema.d.ts`, et ce transtypage disparaît au `contrat:sync` qui l'apporte. D'ici là, elle n'est pas non plus dans
 * `routes-protegees.ts` : une 401 sur elle n'ouvre pas « session expirée ».
 */
const recipesClient = client as unknown as Client<paths>

export type RecipeItem = components['schemas']['RecipeItem']
export type RecipeFilter = components['schemas']['Filter']

/** Les filtres, dans l'ordre de l'écran (§ 7.1). */
export const RECIPE_FILTERS = [
  'quick',
  'protein',
  'freezable',
  'with_fridge',
  'never_cooked',
  'liked',
  'mine',
] as const satisfies readonly RecipeFilter[]

/** La plus longue recherche que l'API accepte. */
export const QUERY_MAX_LENGTH = 100

export interface RecipeSearch {
  q: string
  /** Sans doublon, dans l'ordre de `RECIPE_FILTERS` : un même choix fait une même clé de cache. */
  filters: readonly RecipeFilter[]
}

/**
 * Les recettes, dix par page. La suivante se lit par le curseur que rend la précédente : une recette ajoutée entre deux lectures
 * n'en fait ni sauter ni doubler une. Une autre recherche ou d'autres filtres font une autre clé, donc repartent de la première page.
 */
export const recipesOptions = ({ q, filters }: RecipeSearch) =>
  infiniteQueryOptions({
    queryKey: ['recettes', 'liste', { q, filters }],
    queryFn: ({ signal, pageParam }) =>
      lit(
        recipesClient.GET('/api/v1/recipes', {
          params: {
            query: {
              ...(q === '' ? {} : { q }),
              ...(filters.length === 0 ? {} : { filters: [...filters] }),
              ...(pageParam === null ? {} : { cursor: pageParam }),
            },
          },
          signal,
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
  })

/**
 * Sans suspendre : le champ et les filtres restent à l'écran pendant la lecture, et la liste d'avant reste en place pendant que la
 * nouvelle se lit. La première lecture d'une recherche en panne remonte à la frontière d'erreur de la route ; une page suivante en
 * panne garde les pages déjà lues.
 */
export function useRecipes(search: RecipeSearch) {
  return useInfiniteQuery({
    ...recipesOptions(search),
    placeholderData: keepPreviousData,
    throwOnError: (_error, query) => query.state.data === undefined,
  })
}

/**
 * La photo d'une recette. Route absente du contrat : le relais `GET /api/v1/images/{id}` est prévu par l'API (sa doc de sécurité,
 * § 6.2) ; d'ici là l'image ne charge pas, et la vignette montre son carré de couleur.
 */
export const recipeImageUrl = (imageId: string) => `/api/v1/images/${encodeURIComponent(imageId)}`
