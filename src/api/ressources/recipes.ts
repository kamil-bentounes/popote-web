import {
  infiniteQueryOptions,
  keepPreviousData,
  queryOptions,
  useInfiniteQuery,
  useQuery,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query'
import { lit, litVide } from '../appel'
import { client } from '../client'
import { ErreurApi } from '../erreurs'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

/* Les recettes du foyer (spec du monde Cuisiner, § 7). */

export type RecipeItem = components['schemas']['RecipeItem']
export type RecipeFilter = components['schemas']['Filter']
export type RecipeSheet = components['schemas']['RecipeSheet']
export type Preference = components['schemas']['Preference']
export type PreferenceKind = Preference['kind']
export type Amount = components['schemas']['Amount']
export type LineState = components['schemas']['LineState']
export type StepNature = components['schemas']['StepNature']
export type Appliance = NonNullable<RecipeSheet['steps'][number]['appliance_type']>
export type ValuesUnknownReason = components['schemas']['ValuesUnknown']['reason']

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
        client.GET('/api/v1/recipes', {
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
 * « Mes recettes » à l'entrée de Cuisiner (§ 5) : les dernières ajoutées ou cuisinées, la dernière d'abord. Sous la clé de la liste :
 * une recette ajoutée, corrigée ou supprimée les fait relire avec elle.
 */
export const recentRecipesOptions = queryOptions({
  queryKey: ['recettes', 'liste', 'recentes'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/recipes/recent', { signal })),
})

/**
 * La photo d'une recette (`GET /api/v1/images/{id}`) : une adresse pour `<img>`, hors du client. Une photo qui ne charge pas laisse
 * la vignette à son carré de couleur.
 */
export const recipeImageUrl = (imageId: string) => `/api/v1/images/${encodeURIComponent(imageId)}`

/** Les parts qu'on peut demander à la fiche. */
export const SERVINGS_MIN = 1
export const SERVINGS_MAX = 20

/** Plus de 3 fois la recette : les quantités et les durées d'une simple règle de trois ne tiennent plus (spec § 4.4). */
export const isTooMany = (servings: number, recipeServings: number) => servings > 3 * recipeServings

const SHEETS = ['recettes', 'fiche'] as const
/** Toutes les lectures d'une fiche, quelles que soient les parts : une écriture les met à jour ou les oublie ensemble. */
const sheetKey = (id: string) => [...SHEETS, id] as const

function readSheet(id: string, servings: number | undefined, signal: AbortSignal) {
  return lit(
    client.GET('/api/v1/recipes/{id}', { params: { path: { id }, query: servings === undefined ? {} : { servings } }, signal }),
  )
}

/**
 * La fiche, ses ingrédients et ses étapes à l'échelle de `servings` parts (absentes : celles de la recette). Une adresse gardée avec
 * des parts, pour une recette qui ne les écrit plus (`422 recette_sans_parts`), montre la fiche telle qu'elle est.
 */
export const recipeSheetOptions = (id: string, servings: number | undefined) =>
  queryOptions({
    queryKey: [...sheetKey(id), servings ?? null],
    queryFn: async ({ signal }) => {
      try {
        return await readSheet(id, servings, signal)
      } catch (error) {
        if (servings !== undefined && error instanceof ErreurApi && error.code === 'recette_sans_parts')
          return readSheet(id, undefined, signal)
        throw error
      }
    },
  })

/** Une recette supprimée, ou d'un autre foyer : un cas normal (un lien gardé, l'historique), que la fiche dit elle-même. */
export const isRecipeGone = (error: unknown) => error instanceof ErreurApi && error.status === 404

/**
 * Sans suspendre : pendant que d'autres parts se lisent, la fiche d'avant reste à l'écran. La première lecture en panne remonte à la
 * frontière d'erreur de la route, sauf une recette qui n'existe plus.
 */
export function useRecipeSheet(id: string, servings: number | undefined) {
  return useQuery({
    ...recipeSheetOptions(id, servings),
    // Les parts changées gardent la fiche d'avant à l'écran ; une autre recette, jamais (l'écran reste monté d'une fiche à l'autre).
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[2] === id ? previous : undefined),
    throwOnError: (error, query) => query.state.data === undefined && !isRecipeGone(error),
  })
}

/** Le goût posé, dans chaque lecture de la fiche : il ne dépend pas des parts. */
export function placePreference(queryClient: QueryClient, id: string, preference: Preference) {
  queryClient.setQueriesData<RecipeSheet>({ queryKey: sheetKey(id) }, (sheet) => sheet && { ...sheet, preference })
}

export const rereadSheet = (queryClient: QueryClient, id: string) => queryClient.invalidateQueries({ queryKey: sheetKey(id) })
/** Une correction gardée change une recette du foyer, ou en fait la copie d'une recette du catalogue : toutes les fiches se relisent. */
export const rereadSheets = (queryClient: QueryClient) => queryClient.invalidateQueries({ queryKey: SHEETS })
export const forgetSheet = (queryClient: QueryClient, id: string) => queryClient.removeQueries({ queryKey: sheetKey(id) })
export const rereadRecipes = (queryClient: QueryClient) => queryClient.invalidateQueries({ queryKey: ['recettes', 'liste'] })

// Sous la clé de la liste : les pages d'une recherche, ou « Mes recettes » d'un bloc.
type ListedRecipes = InfiniteData<{ items: RecipeItem[] }> | { items: RecipeItem[] }

/** Le titre d'une recette déjà lue dans une liste (une recherche, « Mes recettes ») : la fiche pas encore lue a au moins son nom. */
export function listedRecipeTitle(queryClient: QueryClient, id: string): string | null {
  for (const [, listed] of queryClient.getQueriesData<ListedRecipes>({ queryKey: ['recettes', 'liste'] })) {
    const items = listed === undefined ? [] : 'pages' in listed ? listed.pages.flatMap((page) => page.items) : listed.items
    const item = items.find((recipe) => recipe.id === id)
    if (item !== undefined) return item.title
  }
  return null
}

/** Le `412` d'un goût : un autre l'a changé depuis la lecture de la fiche, et l'API rend celui qui est posé. */
export class StalePreference extends Error {
  override readonly name = 'StalePreference'
  readonly current: Preference

  constructor(current: Preference) {
    super('goût périmé')
    this.current = current
  }
}

const ifMatch = (version: number) => `"v${version}"`

const currentOf = (error: unknown): Preference | undefined =>
  typeof error === 'object' && error !== null && 'current' in error ? (error.current as Preference) : undefined

/**
 * Pose « On aime » (`like`), « Plus jamais » (`never`), ou défait ce qui est posé (`null`), avec la clé d'idempotence de l'envoi voulu :
 * une reprise garde la même clé. Redemander le goût déjà posé rend `200` quelle que soit la version.
 */
export const putPreference = (id: string, kind: PreferenceKind, version: number, key: CleIdempotence) =>
  lit(
    client
      .PUT('/api/v1/recipes/{id}/preference', {
        params: { path: { id }, header: { 'If-Match': ifMatch(version), 'Idempotency-Key': key } },
        body: { kind },
      })
      .then((result) => {
        const current = result.response.status === 412 ? currentOf(result.error) : undefined
        if (current) throw new StalePreference(current)
        return result
      }),
  )

/**
 * « Garder cette photo pour le plat » : le corps est la photo elle-même, déjà réduite sur l'appareil, que l'API ré-encode à la place
 * de l'image de la recette. Rejouer la garde sous un nom neuf, sans autre effet : pas de clé d'idempotence.
 */
export const keepRecipePhoto = (id: string, photo: Blob) =>
  litVide(
    client.PUT('/api/v1/recipes/{id}/photo', {
      params: { path: { id } },
      // openapi-typescript type un corps binaire en chaîne : la photo passe telle quelle, sans être écrite en JSON.
      body: photo as unknown as string,
      bodySerializer: (body) => body,
      headers: { 'Content-Type': photo.type },
    }),
  )

/** Supprime une recette du foyer que rien n'a cuisinée, à la version lue. Rejouer rend `404`. */
export const deleteRecipe = (id: string, version: number) =>
  litVide(client.DELETE('/api/v1/recipes/{id}', { params: { path: { id }, header: { 'If-Match': ifMatch(version) } } }))
