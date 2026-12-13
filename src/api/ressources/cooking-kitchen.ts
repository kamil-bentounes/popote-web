import { queryOptions } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { litSiChangee } from '../appel'
import { client } from '../client'
import type { components, paths } from '../cooking-kitchen-schema'

/*
 * L'écran de cuisine d'une session (spec du monde Cuisiner, § 11.1), tel que le voit un cuisinier : sa carte, ce qu'elle attend, les
 * autres, les minuteurs. Cette route n'est pas encore dans le contrat épinglé : ses types viennent de `cooking-kitchen-schema.d.ts`, et ce
 * transtypage disparaît au `contrat:sync` qui l'apporte. D'ici là, elle n'est pas non plus dans `routes-protegees.ts`.
 */
const kitchenClient = client as unknown as Client<paths>

type Schemas = components['schemas']
export type Kitchen = Schemas['CookingKitchen']
export type CurrentCard = Schemas['CurrentCard']
export type OtherCook = Schemas['OtherCook']
export type OtherCookCard = Schemas['OtherCookCard']
export type KitchenTimer = Schemas['KitchenTimer']

/** L'API demande de relire l'écran toutes les 3 s : la carte de l'autre, un minuteur qui sonne et la fin prévue changent sans nous. */
export const KITCHEN_POLL_MS = 3_000

export interface KitchenRead {
  kitchen: Kitchen
  /** L'`ETag` de cette version, renvoyé en `If-None-Match` : tant qu'elle ne change pas, l'API répond `304` sans corps. */
  etag: string | null
  /** L'avance de l'horloge du serveur sur celle de l'appareil : les minuteurs se décomptent à l'heure du serveur (§ 11.3). */
  clockOffsetMs: number
}

/**
 * L'écran d'un cuisinier : le sien (`cookId` nul), ou celui d'un cuisinier sans compte qu'on a ajouté. Chaque relecture renvoie l'étiquette
 * de la version gardée : une `304` la garde telle quelle, avec l'avance d'horloge lue avec elle (l'étiquette ne dépend pas de `server_now`).
 */
export const kitchenOptions = (id: string, cookId: string | null) =>
  queryOptions({
    queryKey: ['cuisiner', 'session', id, 'cuisine', cookId],
    queryFn: async ({ client: queryClient, queryKey, signal }): Promise<KitchenRead> => {
      const kept = queryClient.getQueryData<KitchenRead>(queryKey)
      const read = await litSiChangee(
        kitchenClient.GET('/api/v1/cooking-sessions/{id}/kitchen', {
          params: {
            path: { id },
            query: cookId === null ? {} : { cook_id: cookId },
            header: kept?.etag ? { 'If-None-Match': kept.etag } : {},
          },
          signal,
        }),
      )
      if (read === null) {
        if (kept === undefined) throw new Error('Une 304 sans version gardée : l’étiquette envoyée n’était pas la nôtre.')
        return kept
      }
      return { kitchen: read.data, etag: read.etag, clockOffsetMs: Date.parse(read.data.server_now) - Date.now() }
    },
    staleTime: 0,
    refetchInterval: KITCHEN_POLL_MS,
    refetchOnWindowFocus: 'always',
  })

/** Un cuisinier sans compte n'a de prénom que pour qui l'a ajouté (le contrat) : celui-là cuisine sur ce téléphone, avec sa propre carte. */
export const isMyGuest = (cook: OtherCook) => cook.person_id === null && cook.display_name !== null
