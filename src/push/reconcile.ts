import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { ErreurApi } from '../api/erreurs'
import { nouvelleCle } from '../api/idempotence'
import { pushConfigOptions, pushSubscriptionsOptions, registerSubscription } from '../api/ressources/push'
import { browserSubscriptionOptions, keyBytes, sameKey } from './subscription'

interface Dependencies {
  config: () => Promise<{ enabled: boolean; public_key: string | null }>
  register: (subscription: PushSubscriptionJSON) => Promise<unknown>
}

// Une fois par chargement de la page : le drapeau est levé avant le premier `await`, donc deux appels rapprochés n'en font qu'un
let attempted = false

/**
 * Réenregistre l'abonnement de ce navigateur à chaque ouverture. Le serveur ne rend jamais l'adresse d'un abonnement : on ne peut pas
 * savoir si un navigateur l'a changée sans le dire, donc on renvoie toujours la sienne (le serveur est idempotent). Si la clé du serveur
 * a tourné, on se réabonne d'abord. Aucune demande de permission ici : il n'y a pas de geste.
 */
export async function reconcile({ config, register }: Dependencies): Promise<void> {
  if (attempted || !('serviceWorker' in navigator) || !('Notification' in globalThis) || Notification.permission !== 'granted') return
  attempted = true
  try {
    const registration = await navigator.serviceWorker.getRegistration()
    let subscription = await registration?.pushManager.getSubscription()
    if (!registration || !subscription) return
    const { enabled, public_key: publicKey } = await config()
    if (!enabled || publicKey === null) return
    if (!sameKey(subscription, publicKey)) {
      await subscription.unsubscribe()
      subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) })
    }
    await register(subscription.toJSON())
  } catch (error) {
    // Jamais l'erreur entière : son message pourrait citer l'adresse de l'abonnement, qui vaut un secret
    console.error('réconciliation des notifications impossible :', error instanceof ErreurApi ? (error.instance ?? error.message) : error instanceof Error ? error.name : 'erreur inconnue')
  }
}

/** Appelée par la coque connectée. */
export function usePushReconciliation(): void {
  const queryClient = useQueryClient()
  useEffect(() => {
    void reconcile({
      config: () => queryClient.fetchQuery(pushConfigOptions),
      // L'écran des notifications a pu lire les appareils, ou l'abonnement d'avant un réabonnement : il dirait « à réparer » à tort
      register: async (subscription) => {
        await registerSubscription({ cle: nouvelleCle(), subscription })
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: pushSubscriptionsOptions.queryKey }),
          queryClient.invalidateQueries({ queryKey: browserSubscriptionOptions.queryKey }),
        ])
      },
    })
  }, [queryClient])
}
