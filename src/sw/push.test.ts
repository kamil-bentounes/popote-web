// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installPush, readNotification, safePath } from './push'
import { registerSubscription } from './push-api'

vi.mock('./push-api', () => ({ registerSubscription: vi.fn<typeof registerSubscription>() }))

const ORIGIN = 'https://exemple.test'
const FALLBACK = {
  title: 'Popote',
  options: { body: 'Popote a quelque chose à te montrer.', lang: 'fr', dir: 'ltr', silent: false, icon: '/icone-192.png', data: { navigate: '/' } },
}

const notification = (fields: Record<string, unknown> = {}) => ({
  web_push: 8030,
  notification: { title: 'Budget', body: 'Le mois est posé.', navigate: `${ORIGIN}/budget?mois=2026-11`, lang: 'fr', dir: 'ltr', silent: false, ...fields },
})

describe('safePath', () => {
  it.each([
    ['/budget', '/budget'],
    [`${ORIGIN}/budget?mois=2026-11#haut`, '/budget?mois=2026-11'],
    ['reglages/notifications', '/reglages/notifications'],
    ['/%2F%2Fevil.test/x', '/%2F%2Fevil.test/x'],
  ])('garde « %s » dans l’appli : %s', (navigate, path) => {
    expect(safePath(navigate, ORIGIN)).toBe(path)
  })

  it.each([
    ['une autre origine', 'https://evil.test/budget'],
    ['un autre schéma de la même machine', 'http://exemple.test/budget'],
    ['une adresse sans schéma', '//evil.test/x'],
    ['une adresse sans schéma précédée d’un blanc', ' //evil.test/x'],
    ['une tabulation qui forme //', '/\t/evil.test/x'],
    ['une contre-barre', '/\\evil.test/x'],
    ['javascript:', 'javascript:alert(1)'],
    ['data:', 'data:text/html,<p>x</p>'],
    // Même origine, mais le chemin rendu, relu comme une adresse, mènerait ailleurs.
    ['un chemin qui commence par //', `${ORIGIN}//evil.test/x`],
    ['un chemin qui remonte jusqu’à //', '/..//evil.test/x'],
    ['plus de 512 caractères', `/${'a'.repeat(512)}`],
    ['un nombre', 42],
    ['rien', undefined],
  ])('refuse %s', (_name, navigate) => {
    expect(safePath(navigate, ORIGIN)).toBeNull()
  })
})

describe('readNotification', () => {
  it('affiche le message reçu, et non une phrase écrite en dur', () => {
    expect(readNotification(notification(), ORIGIN)).toEqual({
      title: 'Budget',
      options: { body: 'Le mois est posé.', lang: 'fr', dir: 'ltr', silent: false, icon: '/icone-192.png', data: { navigate: '/budget?mois=2026-11' } },
    })
  })

  it('complète un message sans texte, sans langue ni sens d’écriture, et garde ceux qu’il donne', () => {
    expect(readNotification(notification({ body: undefined, lang: undefined, dir: undefined }), ORIGIN).options).toMatchObject({ body: '', lang: 'fr', dir: 'ltr' })
    expect(readNotification(notification({ lang: 'ar-MA', dir: 'rtl' }), ORIGIN).options).toMatchObject({ lang: 'ar-MA', dir: 'rtl' })
  })

  it('n’est jamais silencieuse, même quand le message le demande (WebKit révoque l’abonnement)', () => {
    expect(readNotification(notification({ silent: true }), ORIGIN).options.silent).toBe(false)
  })

  it.each([
    ['rien', null],
    ['une chaîne', 'Popote'],
    ['un tableau', [notification()]],
    ['un message sans 8030', { notification: notification().notification }],
    ['un autre nombre magique', { ...notification(), web_push: 8031 }],
    ['« 8030 » en texte', { ...notification(), web_push: '8030' }],
    ['un message sans notification', { web_push: 8030 }],
    ['une notification qui n’est pas un objet', { web_push: 8030, notification: 'Budget' }],
    ['un titre absent', notification({ title: undefined })],
    ['un titre vide', notification({ title: '' })],
    ['un titre fait de blancs', notification({ title: '   ' })],
    ['un titre de plus de 100 caractères', notification({ title: 'a'.repeat(101) })],
    ['un titre qui n’est pas un texte', notification({ title: 42 })],
    ['un texte de plus de 200 caractères', notification({ body: 'a'.repeat(201) })],
    ['un texte qui n’est pas un texte', notification({ body: { html: '<b>x</b>' } })],
    ['une langue mal formée', notification({ lang: 'français' })],
    ['une langue trop longue', notification({ lang: `fr${'-abcdefgh'.repeat(4)}` })],
    ['un sens d’écriture inconnu', notification({ dir: 'ttb' })],
    ['une page absente', notification({ navigate: undefined })],
    ['une page d’une autre origine', notification({ navigate: 'https://evil.test/budget' })],
    ['une page en javascript:', notification({ navigate: 'javascript:alert(1)' })],
    ['une page sans schéma', notification({ navigate: '//evil.test/x' })],
  ])('rend le repli complet pour %s, jamais un mélange', (_name, data) => {
    expect(readNotification(data, ORIGIN)).toEqual(FALLBACK)
  })

  it('accepte les limites exactes', () => {
    const display = readNotification(notification({ title: 'a'.repeat(100), body: 'b'.repeat(200), navigate: `/${'c'.repeat(511)}` }), ORIGIN)
    expect(display.title).toHaveLength(100)
    expect(display.options.body).toHaveLength(200)
    expect(display.options.data.navigate).toHaveLength(512)
  })
})

type Listener = (event: Record<string, unknown>) => void

function fakeWindow(calls: string[]) {
  return {
    focus: vi.fn<() => Promise<void>>(async () => void calls.push('focus')),
    navigate: vi.fn<(url: string) => Promise<void>>(async (url) => void calls.push(`navigate ${url}`)),
  }
}

/** Une portée de service worker réduite à ce que `installPush` touche ; `dispatch` attend ce que l'écouteur confie à `waitUntil`. */
function fakeScope({ windows = [] as Array<ReturnType<typeof fakeWindow>> } = {}) {
  const listeners = new Map<string, Listener>()
  const calls: string[] = []
  const scope = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    registration: {
      showNotification: vi.fn<ServiceWorkerRegistration['showNotification']>(async () => {}),
      pushManager: { subscribe: vi.fn<(options: PushSubscriptionOptionsInit) => Promise<unknown>>() },
    },
    clients: {
      matchAll: vi.fn<(options: ClientQueryOptions) => Promise<typeof windows>>(async () => windows),
      openWindow: vi.fn<(url: string) => Promise<null>>(async (url) => (calls.push(`openWindow ${url}`), null)),
    },
  }
  installPush(scope as unknown as ServiceWorkerGlobalScope)
  async function dispatch(type: string, fields: Record<string, unknown>) {
    const pending: Array<Promise<unknown>> = []
    const listener = listeners.get(type)
    if (!listener) throw new Error(`aucun écouteur « ${type} »`)
    listener({ ...fields, waitUntil: (promise: Promise<unknown>) => pending.push(promise) })
    expect(pending).toHaveLength(1)
    await Promise.all(pending)
  }
  return { scope, calls, dispatch }
}

const pushData = (message: unknown) => ({ json: () => message })

describe('push', () => {
  it('montre le message reçu et le confie à waitUntil', async () => {
    const { scope, dispatch } = fakeScope()
    await dispatch('push', { data: pushData(notification()) })
    expect(scope.registration.showNotification).toHaveBeenCalledExactlyOnceWith('Budget', readNotification(notification(), ORIGIN).options)
  })

  it.each([
    ['sans données', null],
    ['un JSON illisible', { json: () => JSON.parse('{') as unknown }],
    ['un message invalide', pushData(notification({ navigate: 'https://evil.test/' }))],
  ])('montre le repli complet pour un push %s : jamais de push silencieux', async (_name, data) => {
    const { scope, dispatch } = fakeScope()
    await dispatch('push', { data })
    expect(scope.registration.showNotification).toHaveBeenCalledExactlyOnceWith(FALLBACK.title, FALLBACK.options)
  })
})

describe('notificationclick', () => {
  const click = (data: unknown, calls: string[]) => ({ notification: { data, close: () => calls.push('close') } })

  it('ferme la notification, puis amène la fenêtre de l’appli à la page', async () => {
    const calls: string[] = []
    const window = fakeWindow(calls)
    const { scope, dispatch } = fakeScope({ windows: [window, fakeWindow(calls)] })
    await dispatch('notificationclick', click({ navigate: '/budget?mois=2026-11' }, calls))
    expect(calls).toEqual(['close', 'focus', `navigate ${ORIGIN}/budget?mois=2026-11`])
    // Seules les fenêtres que ce service worker contrôle : `navigate` est refusé sur les autres.
    expect(scope.clients.matchAll).toHaveBeenCalledWith({ type: 'window' })
    expect(scope.clients.openWindow).not.toHaveBeenCalled()
  })

  it('ouvre une fenêtre quand l’appli n’en a aucune', async () => {
    const { calls, dispatch } = fakeScope()
    await dispatch('notificationclick', click({ navigate: '/budget' }, calls))
    expect(calls).toEqual(['close', `openWindow ${ORIGIN}/budget`])
  })

  it.each([
    ['une autre origine', { navigate: 'https://evil.test/x' }],
    ['une adresse sans schéma', { navigate: '//evil.test/x' }],
    ['aucune page', {}],
    ['aucune donnée', null],
  ])('ouvre l’accueil de l’appli pour %s, jamais une autre origine', async (_name, data) => {
    const { calls, dispatch } = fakeScope()
    await dispatch('notificationclick', click(data, calls))
    expect(calls).toEqual(['close', `openWindow ${ORIGIN}/`])
  })
})

describe('pushsubscriptionchange', () => {
  const key = new Uint8Array([4, 1, 2]).buffer
  const renewed = { endpoint: 'https://push.exemple.test/nouveau' }

  beforeEach(() => {
    vi.mocked(registerSubscription).mockReset().mockResolvedValue(undefined)
  })

  it('se réabonne avec la clé de l’ancien abonnement, visible seulement, puis l’enregistre', async () => {
    const { scope, dispatch } = fakeScope()
    scope.registration.pushManager.subscribe.mockResolvedValue(renewed)
    await dispatch('pushsubscriptionchange', { oldSubscription: { options: { applicationServerKey: key } }, newSubscription: null })
    expect(scope.registration.pushManager.subscribe).toHaveBeenCalledExactlyOnceWith({ userVisibleOnly: true, applicationServerKey: key })
    expect(registerSubscription).toHaveBeenCalledExactlyOnceWith(renewed)
  })

  it('enregistre le nouvel abonnement quand le navigateur l’a déjà fait', async () => {
    const { scope, dispatch } = fakeScope()
    await dispatch('pushsubscriptionchange', { oldSubscription: null, newSubscription: renewed })
    expect(scope.registration.pushManager.subscribe).not.toHaveBeenCalled()
    expect(registerSubscription).toHaveBeenCalledExactlyOnceWith(renewed)
  })

  it.each([
    ['sans ancien abonnement', () => ({ oldSubscription: null, newSubscription: null })],
    ['sans clé dans l’ancien abonnement', () => ({ oldSubscription: { options: { applicationServerKey: null } }, newSubscription: null })],
  ])('ne fait rien %s : le front se réconcilie à l’ouverture', async (_name, fields) => {
    const { scope, dispatch } = fakeScope()
    await dispatch('pushsubscriptionchange', fields())
    expect(scope.registration.pushManager.subscribe).not.toHaveBeenCalled()
    expect(registerSubscription).not.toHaveBeenCalled()
  })

  it.each([
    ['le réabonnement', 'subscribe'],
    ['l’enregistrement', 'register'],
  ])('ne lève pas et ne montre rien quand %s échoue', async (_name, failing) => {
    const { scope, dispatch } = fakeScope()
    if (failing === 'subscribe') scope.registration.pushManager.subscribe.mockRejectedValue(new DOMException('refus', 'NotAllowedError'))
    else {
      scope.registration.pushManager.subscribe.mockResolvedValue(renewed)
      vi.mocked(registerSubscription).mockRejectedValue(new Error('refusé : 503'))
    }
    await dispatch('pushsubscriptionchange', { oldSubscription: { options: { applicationServerKey: key } }, newSubscription: null })
    expect(scope.registration.showNotification).not.toHaveBeenCalled()
  })
})
