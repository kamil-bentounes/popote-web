import { queryOptions, useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { subscriptionBody } from '../../push/subscription-body'
import { lit, litVide } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components, paths } from '../push-schema'
import { optionsEcriture } from '../reprises'

/*
 * Les notifications push : la configuration du serveur, les appareils abonnés, les réglages par monde. Ces routes ne sont pas encore dans
 * le contrat épinglé : leurs types viennent de `push-schema.d.ts`, et ce transtypage disparaît au `contrat:sync` qui les apporte. D'ici
 * là, elles ne sont pas non plus dans `routes-protegees.ts` : une 401 sur l'une d'elles n'ouvre pas « session expirée ».
 */
const pushClient = client as unknown as Client<paths>

export type PushWorld = components['schemas']['Monde']
type PushSettings = components['schemas']['ReglagesPush']

export const pushConfigOptions = queryOptions({
  queryKey: ['push', 'config'],
  queryFn: ({ signal }) => lit(pushClient.GET('/api/v1/push-config', { signal })),
  staleTime: 60_000,
})

// Cinq appareils par personne au plus : la première page (vingt lignes) les contient tous
export const pushSubscriptionsOptions = queryOptions({
  queryKey: ['push', 'subscriptions'],
  queryFn: ({ signal }) => lit(pushClient.GET('/api/v1/me/push-subscriptions', { signal })),
})

export const pushSettingsOptions = queryOptions({
  queryKey: ['push', 'settings'],
  queryFn: ({ signal }) => lit(pushClient.GET('/api/v1/me/push-settings', { signal })),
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
  return lit(pushClient.POST('/api/v1/me/push-subscriptions', { body, params: { header: { 'Idempotency-Key': cle } } }))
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
    mutationFn: (id: string) => litVide(pushClient.DELETE('/api/v1/me/push-subscriptions/{id}', { params: { path: { id } } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: pushSubscriptionsOptions.queryKey }),
  })
}

export function useSetPushSetting() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ world, enabled }: { world: PushWorld; enabled: boolean }) =>
      lit(pushClient.PUT('/api/v1/me/push-settings/{world}', { params: { path: { world } }, body: { enabled } })),
    // La réponse est le réglage posé : il remplace son monde sans relire la liste
    onSuccess: (setting) =>
      queryClient.setQueryData<PushSettings>(pushSettingsOptions.queryKey, (settings) =>
        settings && { items: settings.items.map((item) => (item.world === setting.world ? setting : item)) },
      ),
  })
}

export const sendTestNotification = ({ cle, id }: { cle: CleIdempotence; id: string }) =>
  lit(pushClient.POST('/api/v1/me/push-subscriptions/{id}/test-notifications', { params: { path: { id }, header: { 'Idempotency-Key': cle } } }))

export const useSendTestNotification = () => useMutation(optionsEcriture(sendTestNotification))
