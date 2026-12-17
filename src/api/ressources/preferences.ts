import { type QueryClient, queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { lit } from '../appel'
import { client, clientReveilGere } from '../client'
import type { CleIdempotence } from '../idempotence'
import { optionsEcriture } from '../reprises'
import type { components } from '../schema'

/** Les préférences de la personne (`person`, sur tous ses appareils) et de la session qui lit (`device`). */
export type Preferences = components['schemas']['Preferences']

export const preferencesOptions = queryOptions({
  queryKey: ['moi', 'preferences'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/me/preferences', { signal })),
})

/** Les mêmes préférences, lues pour le mode vocal (« Popote parle ») : il dit lui-même le réveil de l'API. */
export const voicePreferencesOptions = queryOptions({
  ...preferencesOptions,
  queryFn: ({ signal }) => lit(clientReveilGere.GET('/api/v1/me/preferences', { signal })),
})

export interface SpeakRepliesVariables {
  enabled: boolean
  cle: CleIdempotence
  /** « Annuler » : l'écriture en cours est abandonnée (elle a pu passer : l'écran relit les préférences). */
  signal: AbortSignal
}

/** « Popote parle » : la valeur écrite par l'API remplace celle de l'écran, sans relire. */
export function useSpeakRepliesWrite() {
  const queryClient = useQueryClient()
  return useMutation({
    ...optionsEcriture(({ enabled, cle, signal }: SpeakRepliesVariables) =>
      lit(client.PUT('/api/v1/me/preferences/{key}', { params: { path: { key: 'speak_replies' }, header: { 'Idempotency-Key': cle } }, body: { enabled }, signal })),
    ),
    onSuccess: ({ enabled }) =>
      queryClient.setQueryData(preferencesOptions.queryKey, (read) => (read === undefined ? read : { ...read, person: { ...read.person, speak_replies: enabled } })),
  })
}

export interface HandsFreeVariables {
  enabled: boolean
  cle: CleIdempotence
}

/** Les onglets d'un navigateur partagent son appareil, donc « Mains libres » : celui qui l'écrit le dit aux autres sur ce canal. */
export const HANDS_FREE_CHANNEL = 'popote:mains-libres'

const setHandsFree = (queryClient: QueryClient, enabled: boolean) =>
  queryClient.setQueryData(preferencesOptions.queryKey, (read) => (read === undefined ? read : { ...read, device: { ...read.device, hands_free: enabled } }))

/**
 * « Mains libres », réglage de cet appareil (de la session qui écrit) : la valeur écrite par l'API remplace celle de l'écran, et celle
 * des autres onglets (`useHandsFreeOfOtherTabs`).
 */
export function useHandsFreeWrite() {
  const queryClient = useQueryClient()
  return useMutation({
    ...optionsEcriture(({ enabled, cle }: HandsFreeVariables) =>
      lit(
        client.PUT('/api/v1/me/device-preferences/{key}', {
          params: { path: { key: 'hands_free' }, header: { 'Idempotency-Key': cle } },
          body: { enabled },
        }),
      ),
    ),
    onSuccess: ({ enabled }) => {
      setHandsFree(queryClient, enabled)
      if (typeof BroadcastChannel === 'undefined') return
      const otherTabs = new BroadcastChannel(HANDS_FREE_CHANNEL)
      otherTabs.postMessage(enabled)
      otherTabs.close()
    },
  })
}

/**
 * « Mains libres » écrit dans un autre onglet de ce navigateur : sans lui, un onglet qui attend son tour d'écouter (`useHandsFreeLease`)
 * le prendrait, sur sa valeur d'avant, dès que l'autre le rend en l'éteignant.
 */
export function useHandsFreeOfOtherTabs() {
  const queryClient = useQueryClient()
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return
    const otherTabs = new BroadcastChannel(HANDS_FREE_CHANNEL)
    otherTabs.onmessage = ({ data }: MessageEvent<unknown>) => {
      if (typeof data === 'boolean') setHandsFree(queryClient, data)
    }
    return () => otherTabs.close()
  }, [queryClient])
}
