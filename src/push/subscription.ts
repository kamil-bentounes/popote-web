import { queryOptions } from '@tanstack/react-query'

export class PermissionDenied extends Error {
  constructor() {
    super('notifications refusées par le navigateur')
    this.name = 'PermissionDenied'
  }
}

export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))
}

const base64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** La clé avec laquelle le navigateur s'est abonné est-elle celle que le serveur signe aujourd'hui ? */
export function sameKey(subscription: { options: { applicationServerKey: ArrayBuffer | null } }, publicKey: string): boolean {
  const { applicationServerKey } = subscription.options
  // Comparée en texte, une clé du serveur mal formée ne lève pas : elle ne correspond simplement à rien
  return applicationServerKey !== null && base64url(new Uint8Array(applicationServerKey)) === publicKey.replace(/=+$/, '')
}

/**
 * À appeler directement dans le gestionnaire du clic : la demande de permission y est le premier appel, sans `await` avant elle,
 * sinon Safari d'iPhone ne la rattache plus au geste et la refuse.
 */
export async function activate(publicKey: string): Promise<PushSubscriptionJSON> {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new PermissionDenied()
  const registration = await navigator.serviceWorker.ready
  const existing = await registration.pushManager.getSubscription()
  if (existing && sameKey(existing, publicKey)) return existing.toJSON()
  // La clé du serveur a tourné : le navigateur refuse de s'abonner avec une autre clé tant que l'ancien abonnement existe
  await existing?.unsubscribe()
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) })
  return subscription.toJSON()
}

/**
 * L'abonnement de ce navigateur. `getRegistration` et non `ready`, qui attendrait sans fin un service worker absent (en `npm run dev`).
 * Dans un onglet, Safari d'iPhone enregistre le service worker sans lui donner de `pushManager` : rien à lire. Une navigation privée
 * ou un service worker interdit refusent la lecture : cet appareil n'a alors pas d'abonnement, et l'écran qui le lit s'ouvre quand même.
 */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!('serviceWorker' in navigator)) return null
  try {
    const registration = await navigator.serviceWorker.getRegistration()
    if (!registration?.pushManager) return null
    return await registration.pushManager.getSubscription()
  } catch {
    return null
  }
}

export const browserSubscriptionOptions = queryOptions({ queryKey: ['push', 'browser-subscription'], queryFn: currentSubscription })

/** Libère l'abonnement de ce navigateur, à la déconnexion ; sans effet là où il n'y en a pas. */
export async function unsubscribeThisDevice(): Promise<void> {
  await (await currentSubscription())?.unsubscribe()
}
