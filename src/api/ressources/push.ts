import { queryOptions, useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { subscriptionBody } from '../../push/subscription-body'
import { lit, litVide } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'
import { optionsEcriture } from '../reprises'

/* Les notifications push : la configuration du serveur, les appareils abonnés, les réglages par monde. */

export type PushWorld = components['schemas']['Monde']
type PushSettings = components['schemas']['ReglagesPush']

export const pushConfigOptions = queryOptions({
  queryKey: ['push', 'config'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/push-config', { signal })),
  staleTime: 60_000,
})

// Cinq appareils par personne au plus : la première page (vingt lignes) les contient tous
export const pushSubscriptionsOptions = queryOptions({
  queryKey: ['push', 'subscriptions'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/me/push-subscriptions', { signal })),
})

export const pushSettingsOptions = queryOptions({
  queryKey: ['push', 'settings'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/me/push-settings', { signal })),
})

export const usePushConfig = () => useSuspenseQuery(pushConfigOptions)
export const usePushSubscriptions = () => useSuspenseQuery(pushSubscriptionsOptions)
export const usePushSettings = () => useSuspenseQuery(pushSettingsOptions)

export interface SubscriptionToRegister {
  cle: CleIdempotence
  subscription: PushSubscriptionJSON
}

/** Enregistre l'abonnement du navigateur pour la session ; le serveur est idempotent (même triplet, même ligne). */
export async function registerSubscription({ cle, subscription }: SubscriptionToRegister) {
  const body = subscriptionBody(subscription)
  if (!body) throw new TypeError('abonnement incomplet : ni adresse ni clés à enregistrer')
  return lit(client.POST('/api/v1/me/push-subscriptions', { body, params: { header: { 'Idempotency-Key': cle } } }))
}

export function useRegisterSubscription() {
  const queryClient = useQueryClient()
  return useMutation({
    ...optionsEcriture(registerSubscription),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: pushSubscriptionsOptions.queryKey }),
  })
}

// Sans clé d'idempotence (le contrat n'en demande pas, le retrait est idempotent), donc jamais rejoué seul
export function useRemoveSubscription() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => litVide(client.DELETE('/api/v1/me/push-subscriptions/{id}', { params: { path: { id } } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: pushSubscriptionsOptions.queryKey }),
  })
}

export interface PushSettingVariables {
  world: PushWorld
  enabled: boolean
  /** « Annuler » abandonne l'attente : l'API a pu écrire, l'écran relit alors les réglages. */
  signal?: AbortSignal
}

// Sans clé d'idempotence (le contrat n'en demande pas) : poser deux fois la même valeur rend le même résultat
export function useSetPushSetting() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ world, enabled, signal }: PushSettingVariables) =>
      lit(client.PUT('/api/v1/me/push-settings/{world}', { params: { path: { world } }, body: { enabled }, signal })),
    // La réponse est le réglage posé : il remplace son monde sans relire la liste
    onSuccess: (setting) =>
      queryClient.setQueryData<PushSettings>(pushSettingsOptions.queryKey, (settings) =>
        settings && { items: settings.items.map((item) => (item.world === setting.world ? setting : item)) },
      ),
  })
}

export const sendTestNotification = ({ cle, id }: { cle: CleIdempotence; id: string }) =>
  lit(client.POST('/api/v1/me/push-subscriptions/{id}/test-notifications', { params: { path: { id }, header: { 'Idempotency-Key': cle } } }))

export const useSendTestNotification = () => useMutation(optionsEcriture(sendTestNotification))

/** Les envois réussis de ces trois derniers jours sur un appareil, le plus récent d'abord : le jour, l'heure et le sujet, jamais le texte. */
export const pushDeliveriesOptions = (id: string) =>
  queryOptions({
    queryKey: ['push', 'deliveries', id],
    queryFn: ({ signal }) => lit(client.GET('/api/v1/me/push-subscriptions/{id}/deliveries', { params: { path: { id } }, signal })),
  })
