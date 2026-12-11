import { notifications } from '../textes/notifications'
import { registerSubscription } from './push-api'

// L'API envoie à tous les navigateurs le message déclaratif de WebKit (iOS 18.4) : `{ web_push: 8030, notification: { title, navigate, … } }`.
const DECLARATIVE_PUSH = 8030
const LANGUAGE_TAG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/

export interface Display {
  title: string
  options: { body: string; lang: string; dir: NotificationDirection; silent: false; icon: string; data: { navigate: string } }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isDirection = (value: unknown): value is NotificationDirection => value === 'auto' || value === 'ltr' || value === 'rtl'

function display(title: string, body: string, lang: string, dir: NotificationDirection, navigate: string): Display {
  // Jamais silencieuse : WebKit révoque l'abonnement d'un push qui ne se montre pas.
  return { title, options: { body, lang, dir, silent: false, icon: '/icone-192.png', data: { navigate } } }
}

const FALLBACK = display(notifications.fallbackTitle, notifications.fallbackBody, 'fr', 'ltr', '/')

/** Le chemin (et la requête) d'une page de l'appli, ou `null` : une notification n'ouvre jamais une autre origine (redirection ouverte). */
export function safePath(navigate: unknown, origin: string): string | null {
  if (typeof navigate !== 'string' || navigate.length > 512) return null
  let url: URL
  try {
    url = new URL(navigate, origin)
  } catch {
    return null
  }
  // `https://appli//ailleurs` (ou `/..//ailleurs`) reste sur l'origine, mais le chemin `//ailleurs`, relu comme une adresse, mène ailleurs.
  if (url.origin !== origin || url.pathname.startsWith('//')) return null
  return `${url.pathname}${url.search}`
}

/** Ce que montre un push : le message reçu s'il est valide en entier, sinon le repli entier, jamais un mélange des deux. */
export function readNotification(data: unknown, origin: string): Display {
  if (!isRecord(data) || data['web_push'] !== DECLARATIVE_PUSH || !isRecord(data['notification'])) return FALLBACK
  const { title, body = '', lang = 'fr', dir = 'ltr', navigate } = data['notification']
  const path = safePath(navigate, origin)
  if (typeof title !== 'string' || title.trim() === '' || title.length > 100 || path === null) return FALLBACK
  if (typeof body !== 'string' || body.length > 200) return FALLBACK
  if (typeof lang !== 'string' || lang.length > 35 || !LANGUAGE_TAG.test(lang) || !isDirection(dir)) return FALLBACK
  return display(title, body, lang, dir, path)
}

function readPushData(event: PushEvent): unknown {
  try {
    return event.data?.json() ?? null
  } catch {
    return null
  }
}

async function openPage(scope: ServiceWorkerGlobalScope, url: string): Promise<void> {
  // Les seules fenêtres que ce service worker contrôle (le défaut de `matchAll`) : `navigate` est refusé sur les autres.
  const [client] = await scope.clients.matchAll({ type: 'window' })
  if (client) {
    await client.focus()
    await client.navigate(url)
  } else {
    await scope.clients.openWindow(url)
  }
}

async function renewSubscription(scope: ServiceWorkerGlobalScope, { oldSubscription, newSubscription }: PushSubscriptionChangeEvent): Promise<void> {
  const applicationServerKey = oldSubscription?.options.applicationServerKey
  const subscription =
    newSubscription ?? (applicationServerKey ? await scope.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey }) : null)
  if (subscription) await registerSubscription(subscription)
}

export function installPush(scope: ServiceWorkerGlobalScope): void {
  const origin = scope.location.origin
  scope.addEventListener('push', (event) => {
    const { title, options } = readNotification(readPushData(event), origin)
    event.waitUntil(scope.registration.showNotification(title, options))
  })
  scope.addEventListener('notificationclick', (event) => {
    event.notification.close()
    const data: unknown = event.notification.data
    const path = safePath(isRecord(data) ? data['navigate'] : undefined, origin) ?? '/'
    event.waitUntil(openPage(scope, new URL(path, origin).href))
  })
  scope.addEventListener('pushsubscriptionchange', (event) => {
    event.waitUntil(
      renewSubscription(scope, event).catch(() => {
        // Rien à montrer : l'appli compare son abonnement à celui de l'API à sa prochaine ouverture.
      }),
    )
  })
}
