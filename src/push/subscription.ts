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

/** Libère l'abonnement de ce navigateur, à la déconnexion ; sans effet là où il n'y en a pas. */
export async function unsubscribeThisDevice(): Promise<void> {
  if (!('serviceWorker' in navigator)) return
  const registration = await navigator.serviceWorker.getRegistration()
  const subscription = await registration?.pushManager.getSubscription()
  await subscription?.unsubscribe()
}
