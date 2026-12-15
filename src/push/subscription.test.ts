import { afterEach, describe, expect, it, vi } from 'vitest'
import { OTHER_KEY, SERVER_KEY } from '../test/push'
import { activate, currentSubscription, keyBytes, PermissionDenied, sameKey, unsubscribeThisDevice } from './subscription'

interface FakeSubscription {
  options: { applicationServerKey: ArrayBuffer | null }
  unsubscribe: () => Promise<boolean>
  toJSON: () => PushSubscriptionJSON
}

const calls: string[] = []

function fakeSubscription(key: string, endpoint: string): FakeSubscription {
  return {
    options: { applicationServerKey: keyBytes(key).buffer },
    unsubscribe: vi.fn<() => Promise<boolean>>(async () => {
      calls.push(`unsubscribe ${endpoint}`)
      return true
    }),
    toJSON: () => ({ endpoint, keys: { p256dh: 'p256dh', auth: 'auth' } }),
  }
}

function fakeBrowser({ permission, existing }: { permission: NotificationPermission; existing: FakeSubscription | null }) {
  const created = fakeSubscription(SERVER_KEY, 'https://push.exemple.fr/nouveau')
  const subscribe = vi.fn<(options: PushSubscriptionOptionsInit) => Promise<FakeSubscription>>(async () => {
    calls.push('subscribe')
    return created
  })
  const pushManager = {
    getSubscription: async () => {
      calls.push('getSubscription')
      return existing
    },
    subscribe,
  }
  const requestPermission = vi.fn<() => Promise<NotificationPermission>>(async () => {
    calls.push('requestPermission')
    return permission
  })
  vi.stubGlobal('Notification', { requestPermission })
  vi.stubGlobal('navigator', {
    serviceWorker: {
      get ready() {
        calls.push('ready')
        return Promise.resolve({ pushManager })
      },
    },
  })
  return { requestPermission, subscribe }
}

afterEach(() => {
  calls.length = 0
  vi.unstubAllGlobals()
})

describe('keyBytes', () => {
  it('décode une clé base64url sans remplissage en un point P-256 non compressé', () => {
    const bytes = keyBytes(SERVER_KEY)

    expect(bytes).toHaveLength(65)
    expect(bytes[0]).toBe(0x04)
    expect(bytes.at(-1)).toBe(0xfb)
  })
})

describe('sameKey', () => {
  it('reconnaît la clé du serveur dans l’abonnement', () => {
    expect(sameKey({ options: { applicationServerKey: keyBytes(SERVER_KEY).buffer } }, SERVER_KEY)).toBe(true)
  })

  it('voit qu’elle a tourné', () => {
    expect(sameKey({ options: { applicationServerKey: keyBytes(OTHER_KEY).buffer } }, SERVER_KEY)).toBe(false)
  })

  it('ne confond pas un abonnement sans clé avec la clé du serveur', () => {
    expect(sameKey({ options: { applicationServerKey: null } }, SERVER_KEY)).toBe(false)
  })
})

describe('activate', () => {
  it('demande la permission avant tout autre appel, dans le geste même', async () => {
    fakeBrowser({ permission: 'granted', existing: null })

    const pending = activate(SERVER_KEY)

    expect(calls).toEqual(['requestPermission'])
    await pending
    expect(calls).toEqual(['requestPermission', 'ready', 'getSubscription', 'subscribe'])
  })

  it.each(['denied', 'default'] as const)('sur une permission « %s », lève PermissionDenied sans jamais s’abonner', async (permission) => {
    const { subscribe } = fakeBrowser({ permission, existing: null })

    await expect(activate(SERVER_KEY)).rejects.toBeInstanceOf(PermissionDenied)
    expect(subscribe).not.toHaveBeenCalled()
  })

  it('s’abonne en promettant des notifications visibles, avec la clé du serveur', async () => {
    const { subscribe } = fakeBrowser({ permission: 'granted', existing: null })

    const subscription = await activate(SERVER_KEY)

    expect(subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: keyBytes(SERVER_KEY) })
    expect(subscription.endpoint).toBe('https://push.exemple.fr/nouveau')
  })

  it('réutilise l’abonnement existant quand la clé n’a pas changé', async () => {
    const existing = fakeSubscription(SERVER_KEY, 'https://push.exemple.fr/existant')
    const { subscribe } = fakeBrowser({ permission: 'granted', existing })

    const subscription = await activate(SERVER_KEY)

    expect(subscription.endpoint).toBe('https://push.exemple.fr/existant')
    expect(subscribe).not.toHaveBeenCalled()
    expect(existing.unsubscribe).not.toHaveBeenCalled()
  })

  it('quand la clé du serveur a tourné, se désabonne avant de se réabonner', async () => {
    fakeBrowser({ permission: 'granted', existing: fakeSubscription(OTHER_KEY, 'https://push.exemple.fr/ancien') })

    const subscription = await activate(SERVER_KEY)

    expect(calls.slice(-2)).toEqual(['unsubscribe https://push.exemple.fr/ancien', 'subscribe'])
    expect(subscription.endpoint).toBe('https://push.exemple.fr/nouveau')
  })
})

describe('unsubscribeThisDevice', () => {
  it('désabonne le navigateur', async () => {
    const existing = fakeSubscription(SERVER_KEY, 'https://push.exemple.fr/existant')
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription: async () => existing } }) } })

    await unsubscribeThisDevice()

    expect(existing.unsubscribe).toHaveBeenCalledOnce()
  })

  it('ne lève pas sans abonnement', async () => {
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription: async () => null } }) } })

    await expect(unsubscribeThisDevice()).resolves.toBeUndefined()
  })

  it('ne lève pas sans service worker enregistré', async () => {
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => undefined } })

    await expect(unsubscribeThisDevice()).resolves.toBeUndefined()
  })

  it('ne lève pas dans un navigateur sans service worker', async () => {
    vi.stubGlobal('navigator', {})

    await expect(unsubscribeThisDevice()).resolves.toBeUndefined()
  })
  it('ne lève pas quand le navigateur refuse de lire son service worker (navigation privée, service worker interdit)', async () => {
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration: () => Promise.reject(new TypeError('Failed to get a ServiceWorkerRegistration')) } })

    await expect(currentSubscription()).resolves.toBeNull()
    await expect(unsubscribeThisDevice()).resolves.toBeUndefined()
  })

  it('ne lève pas quand le navigateur refuse de lire son abonnement', async () => {
    const getSubscription = () => Promise.reject(new DOMException('refusé', 'InvalidStateError'))
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription } }) } })

    await expect(currentSubscription()).resolves.toBeNull()
  })

  it('ne lève pas dans un onglet de Safari d’iPhone, dont le service worker n’a pas de pushManager', async () => {
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({}) } })

    await expect(currentSubscription()).resolves.toBeNull()
    await expect(unsubscribeThisDevice()).resolves.toBeUndefined()
  })
})
