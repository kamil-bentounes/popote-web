import { keepPreviousData, queryOptions } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { components } from '../schema'

/** Un aliment du référentiel commun : celui qu'une ligne de recette peut désigner. */
export type FoodReference = components['schemas']['FoodReference']

/** Moins, l'API trouverait trop d'aliments pour qu'on y voie le sien. */
export const FOOD_SEARCH_MIN = 2
const FOOD_SEARCH_LIMIT = 8

/** Les aliments dont le nom contient chaque mot tapé ; le navigateur garde une heure chaque recherche. */
export const foodReferencesOptions = (search: string) =>
  queryOptions({
    queryKey: ['aliments', 'referentiel', search],
    queryFn: ({ signal }) =>
      lit(
        client.GET('/api/v1/food-references', {
          params: { query: { q: search, limit: FOOD_SEARCH_LIMIT } },
          signal,
        }),
      ),
    enabled: search.length >= FOOD_SEARCH_MIN,
    // Les résultats d'avant restent le temps de la recherche suivante : la liste ne clignote pas à chaque lettre.
    placeholderData: keepPreviousData,
    staleTime: 60 * 60 * 1000,
  })
