import { queryOptions, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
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

/** « Mains libres », réglage de cet appareil (de la session qui écrit) : la valeur écrite par l'API remplace celle de l'écran. */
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
      changeDevice(queryClient, { hands_free: enabled })
      tellOtherTabs({ hands_free: enabled })
    },
  })
}

type DevicePreferences = Preferences['device']

/**
 * Les onglets d'un navigateur partagent sa session de connexion, donc ses réglages d'appareil : celui qui en écrit un le dit aux autres,
 * qui sinon ne le reliraient qu'au retour au premier plan, le micro ouvert entre-temps.
 */
export const DEVICE_PREFERENCES_CHANNEL = 'popote:preferences-de-l-appareil'

/** Reprend dans cet onglet les réglages d'appareil que les autres onglets de ce navigateur écrivent. Sans `BroadcastChannel` (Safari avant 15.4), rien. */
export function useDevicePreferencesOfOtherTabs() {
  const queryClient = useQueryClient()
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return
    const channel = new BroadcastChannel(DEVICE_PREFERENCES_CHANNEL)
    channel.addEventListener('message', ({ data }: MessageEvent<Partial<DevicePreferences>>) => changeDevice(queryClient, data))
    return () => channel.close()
  }, [queryClient])
}

function tellOtherTabs(change: Partial<DevicePreferences>) {
  if (typeof BroadcastChannel === 'undefined') return
  const channel = new BroadcastChannel(DEVICE_PREFERENCES_CHANNEL)
  channel.postMessage(change)
  channel.close()
}

const changeDevice = (queryClient: QueryClient, change: Partial<DevicePreferences>) =>
  queryClient.setQueryData(preferencesOptions.queryKey, (read) => (read === undefined ? read : { ...read, device: { ...read.device, ...change } }))
