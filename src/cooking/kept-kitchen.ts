import { hashKey, onlineManager, queryOptions, type QueryClient } from '@tanstack/react-query'
import { ErreurApi } from '../api/erreurs'
import { evenements, type Emetteur } from '../api/evenements'
import { routesProtegees } from '../api/routes-protegees'
import type { KitchenRead } from '../api/ressources/cooking-kitchen'
import { moiOptions } from '../api/ressources/moi'
import type { components } from '../api/schema'
import { forgetKitchens, isStale, keptKitchenOf, sameOwner, type KeptKitchen, type Owner } from './kitchen-store'

/*
 * Ce qui relie la cuisine gardée sur l'appareil (`kitchen-store.ts`) au reste de l'appli : sa lecture, la cuisine rouverte sans réseau,
 * et la purge (§ 19 ; K-C14).
 */

const PROTECTED: ReadonlySet<string> = new Set(routesProtegees)
const MOI_HASH = hashKey(moiOptions.queryKey)

/** Une session en cuisine, en cours ou en pause : hors de ces états, ce qui était gardé d'elle s'oublie. */
export const IN_KITCHEN: ReadonlySet<string> = new Set(['cooking', 'paused'])

/**
 * La cuisine gardée de cette session, lue une fois puis tenue à jour en mémoire par l'écran (`useKitchenGestures`) : elle porte la file
 * des gestes en attente. Lue sur l'appareil, elle n'attend pas le réseau. Un navigateur qui refuse IndexedDB (navigation privée) n'en
 * a pas : l'écran marche, sans rien garder pour un rechargement.
 * Sa clé est hors de celle de la session : relire la session (`rereadCooking`) la relirait sur l'appareil, qui peut avoir une écriture
 * de retard, et rendrait à la file un geste déjà parti.
 */
export const keptKitchenOptions = (id: string) =>
  queryOptions({
    queryKey: ['cuisiner', 'gardee', id] as const,
    queryFn: () => keptKitchenOf(id).catch(() => null),
    networkMode: 'always',
    staleTime: Infinity,
  })

/** La personne connectée, telle que la cuisine gardée la nomme ; `null` sans foyer. */
export const ownerOf = (moi: Pick<components['schemas']['Moi'], 'id' | 'household'>): Owner | null =>
  moi.household === null ? null : { household: moi.household.id, person: moi.id }

const KITCHEN_PATH = /^\/cuisiner\/session\/([^/]+)\/cuisine\/?$/i

/**
 * L'appli rouverte sans réseau sur l'écran de cuisine d'une session gardée (§ 19) : `moi` ne se lit pas, et la garde de session
 * attendrait le réseau. La cuisine s'ouvre alors seule, sous le compte qui l'a gardée ; ses gestes ne partiront qu'une fois `moi` relue,
 * et sous ce même compte (`useKitchenGestures`). Rend `null` hors de ce cas.
 */
export async function keptKitchenToReopen(queryClient: QueryClient, pathname: string): Promise<KeptKitchen | null> {
  if (onlineManager.isOnline() || queryClient.getQueryData(moiOptions.queryKey) !== undefined) return null
  const session = KITCHEN_PATH.exec(pathname)?.[1]
  return session === undefined ? null : queryClient.fetchQuery(keptKitchenOptions(session))
}

/** L'écran gardé, relu comme une lecture de l'API : le temps écoulé depuis sa lecture se mesure, une fois, à l'horloge de l'appareil. */
export const readOf = (kept: KeptKitchen): KitchenRead => ({
  kitchen: kept.kitchen,
  etag: null,
  readAt: performance.now() - Math.max(0, Date.now() - kept.readOn),
})

/** Oublie toute cuisine gardée : la déconnexion, la suppression du compte. Un navigateur qui refuse IndexedDB n'a rien gardé. */
export const forgetEveryKitchen = (): Promise<void> => forgetKitchens(() => true).catch(() => undefined)

/**
 * La purge (§ 19) : au démarrage, ce qui a plus de 24 heures ; à la réponse `401` d'une route protégée et à la fin du foyer, tout ; à
 * chaque lecture de `moi`, ce qu'un autre compte avait gardé ; quand la session quitte la cuisine (son état, ou une session qui ne se
 * lit plus), ce qui était gardé d'elle. La déconnexion et la suppression du compte appellent `forgetEveryKitchen` elles-mêmes. Rend la
 * fonction qui arrête l'écoute.
 */
export function watchKeptKitchens({ queryClient, emetteur = evenements }: { queryClient: QueryClient; emetteur?: Emetteur }): () => void {
  const forget = (which: (kept: KeptKitchen) => boolean) => void forgetKitchens(which).catch(() => undefined)
  const now = Date.now()
  forget((kept) => isStale(kept, now))
  const stopUnauthenticated = emetteur.sur('non-authentifie', ({ methode, chemin }) => {
    if (PROTECTED.has(`${methode} ${chemin}`)) void forgetEveryKitchen()
  })
  const stopHouseholdEnd = emetteur.sur('aucun-foyer', () => void forgetEveryKitchen())
  const stopQueries = queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated') return
    const { queryKey, queryHash, state } = event.query
    // `moi` elle-même : d'autres lectures (les objectifs, les préférences) se rangent sous la même racine.
    if (queryHash === MOI_HASH && event.action.type === 'success') {
      const owner = ownerOf(state.data as components['schemas']['Moi'])
      forget((kept) => owner === null || !sameOwner(kept, owner))
      return
    }
    // L'écran de cuisine de la personne : ['cuisiner', 'session', id, 'cuisine', null].
    if (queryKey[0] !== 'cuisiner' || queryKey[3] !== 'cuisine' || queryKey[4] !== null) return
    const session = String(queryKey[2])
    const left =
      event.action.type === 'success'
        ? !IN_KITCHEN.has((state.data as KitchenRead).kitchen.session_state)
        : event.action.type === 'error' && state.error instanceof ErreurApi && [403, 404].includes(state.error.status)
    if (!left) return
    forget((kept) => kept.session === session)
    queryClient.removeQueries({ queryKey: keptKitchenOptions(session).queryKey })
  })
  return () => {
    stopUnauthenticated()
    stopHouseholdEnd()
    stopQueries()
  }
}
