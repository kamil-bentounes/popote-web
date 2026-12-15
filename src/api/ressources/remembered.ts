import { infiniteQueryOptions, queryOptions, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { lit, litVide } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import { optionsEcriture, reessaie } from '../reprises'
import type { components } from '../schema'

type Schemas = components['schemas']

// L'API peut apprendre un genre avant l'écran (une énumération qui s'élargit ne casse pas le contrat) : l'écran laisse de côté ceux qu'il
// ne sait pas montrer.
const KNOWN_GENRES = ['unit_weight', 'ingredient_word', 'step_duration', 'aisle_order'] as const satisfies readonly Schemas['RememberedGenre']['genre'][]
const KNOWN: ReadonlySet<string> = new Set(KNOWN_GENRES)

/** Un genre que l'écran sait montrer. */
export type RememberedGenre = (typeof KNOWN_GENRES)[number]
/** Un poids d'unité, l'aliment d'un mot des recettes, les durées des gestes (une seule ligne) ou l'ordre des rayons d'un magasin ; les
 * noms sont écrits par le foyer : du texte, jamais du HTML. */
export type RememberedItem = Extract<Schemas['RememberedPage']['items'][number], { genre: RememberedGenre }>

export const isKnownGenre = (genre: string): genre is RememberedGenre => KNOWN.has(genre)

// Le plus que l'API rend d'un coup : un foyer retient rarement plus de choses d'un même genre.
const PAGE_SIZE = 100

/** Le nombre de choses retenues et leurs genres. Sous `['moi', 'retenu']` : un oubli relit le résumé et chaque genre. */
export const rememberedOptions = queryOptions({
  queryKey: ['moi', 'retenu'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/me/remembered', { signal })),
})

/** Les choses d'un genre, dans l'ordre de l'API. */
export const rememberedGenreOptions = (genre: RememberedGenre) =>
  infiniteQueryOptions({
    queryKey: ['moi', 'retenu', genre],
    queryFn: async ({ pageParam, signal }) => {
      const page = await lit(
        client.GET('/api/v1/me/remembered/{genre}', {
          params: { path: { genre }, query: pageParam === null ? { limit: PAGE_SIZE } : { limit: PAGE_SIZE, cursor: pageParam } },
          signal,
        }),
      )
      return { ...page, items: page.items.filter((item): item is RememberedItem => isKnownGenre(item.genre)) }
    },
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
  })

/**
 * Relit le résumé et chaque genre déjà lu, même ceux que l'écran ne montre plus : un genre oublié en entier puis remis revient avec
 * ses lignes, pas avec la page vide qu'il avait laissée.
 */
const reread = (queryClient: QueryClient) => queryClient.invalidateQueries({ queryKey: rememberedOptions.queryKey, refetchType: 'all' })

export interface ForgetVariables {
  /** L'oubli, nommé par l'écran : c'est lui qu'« Annuler » remet. */
  id: string
  genre: RememberedGenre
  /** `null` : tout le genre. */
  itemId: string | null
  cle: CleIdempotence
}

/** Oublie une chose, ou tout un genre. Ce qui est retenu est relu, que l'oubli ait pris ou non, avant que l'écriture rende la main. */
export function useForget() {
  const queryClient = useQueryClient()
  return useMutation({
    ...optionsEcriture(({ id, genre, itemId, cle }: ForgetVariables) =>
      lit(client.POST('/api/v1/me/forgettings', { params: { header: { 'Idempotency-Key': cle } }, body: { id, genre, item_id: itemId } })),
    ),
    onSettled: () => reread(queryClient),
  })
}

/**
 * « Tout oublier de moi » : les faits et les habitudes de la personne, jamais ce qui est au foyer, tout ou rien. `id` est choisi par
 * l'écran : une reprise rejoue le même, avec la même clé.
 */
export const forgetAboutMe = ({ id, cle }: { id: string; cle: CleIdempotence }) =>
  lit(client.POST('/api/v1/me/forgettings/about-me', { params: { header: { 'Idempotency-Key': cle } }, body: { id } }))

/** Remet ce qu'un oubli a retiré, dans ses 10 secondes. Sans clé : l'annulation rejouée est sans effet (l'API le garantit). */
export function useUndoForget() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (forgettingId: string) => litVide(client.DELETE('/api/v1/me/forgettings/{forgetting_id}', { params: { path: { forgetting_id: forgettingId } } })),
    retry: reessaie,
    onSettled: () => reread(queryClient),
  })
}
