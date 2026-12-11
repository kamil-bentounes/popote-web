import { QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode, type ReactNode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { creeQueryClient } from '../api/query-client'
import { OTHER_KEY, SERVER_KEY } from '../test/push'
import { keyBytes } from './subscription'

const CONFIG = { enabled: true, public_key: SERVER_KEY }

const calls: string[] = []

function fakeSubscription(key: string, endpoint: string) {
  return {
    options: { applicationServerKey: keyBytes(key).buffer },
    unsubscribe: vi.fn<() => Promise<boolean>>(async () => {
      calls.push(`unsubscribe ${endpoint}`)
      return true
    }),
    toJSON: (): PushSubscriptionJSON => ({ endpoint, expirationTime: null, keys: { p256dh: 'BNc', auth: 'tBH' } }),
  }
}

function fakeBrowser({ permission, existing }: { permission: NotificationPermission; existing: ReturnType<typeof fakeSubscription> | null }) {
  const requestPermission = vi.fn<() => Promise<NotificationPermission>>()
  const created = fakeSubscription(SERVER_KEY, 'https://push.exemple.fr/nouveau')
  const subscribe = vi.fn<(options: PushSubscriptionOptionsInit) => Promise<typeof created>>(async () => {
    calls.push('subscribe')
    return created
  })
  const getRegistration = vi.fn<() => Promise<unknown>>(async () => ({ pushManager: { getSubscription: async () => existing, subscribe } }))
  vi.stubGlobal('Notification', { permission, requestPermission })
  vi.stubGlobal('navigator', { serviceWorker: { getRegistration } })
  return { requestPermission, subscribe, getRegistration }
}

function dependencies() {
  const config = vi.fn<() => Promise<typeof CONFIG>>(async () => CONFIG)
  const register = vi.fn<(subscription: PushSubscriptionJSON) => Promise<unknown>>(async (subscription) => {
    calls.push(`register ${subscription.endpoint}`)
  })
  return { config, register }
}

// Le drapeau « une fois par chargement » vit dans le module : chaque test charge le sien
async function loadReconcile() {
  vi.resetModules()
  return (await import('./reconcile')).reconcile
}

beforeEach(() => {
  calls.length = 0
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('reconcile', () => {
  it('réenregistre l’abonnement du navigateur tel qu’il est, adresse comprise, même si le serveur le connaît déjà', async () => {
    fakeBrowser({ permission: 'granted', existing: fakeSubscription(SERVER_KEY, 'https://push.exemple.fr/tournee') })
    const { config, register } = dependencies()
    const reconcile = await loadReconcile()

    await reconcile({ config, register })

    expect(register).toHaveBeenCalledExactlyOnceWith({ endpoint: 'https://push.exemple.fr/tournee', expirationTime: null, keys: { p256dh: 'BNc', auth: 'tBH' } })
  })

  it('quand la clé du serveur a tourné, se désabonne, se réabonne puis enregistre le nouvel abonnement', async () => {
    const { subscribe } = fakeBrowser({ permission: 'granted', existing: fakeSubscription(OTHER_KEY, 'https://push.exemple.fr/ancien') })
    const { config, register } = dependencies()
    const reconcile = await loadReconcile()

    await reconcile({ config, register })

    expect(calls).toEqual(['unsubscribe https://push.exemple.fr/ancien', 'subscribe', 'register https://push.exemple.fr/nouveau'])
    expect(subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: keyBytes(SERVER_KEY) })
  })

  it.each(['default', 'denied'] as const)('sur une permission « %s », n’enregistre rien et ne demande rien', async (permission) => {
    const { requestPermission, getRegistration } = fakeBrowser({ permission, existing: fakeSubscription(SERVER_KEY, 'https://push.exemple.fr/a') })
    const { config, register } = dependencies()
    const reconcile = await loadReconcile()

    await reconcile({ config, register })

    expect(register).not.toHaveBeenCalled()
    expect(requestPermission).not.toHaveBeenCalled()
    expect(getRegistration).not.toHaveBeenCalled()
  })

  it('sans abonnement du navigateur, ne lit même pas la configuration', async () => {
    fakeBrowser({ permission: 'granted', existing: null })
    const { config, register } = dependencies()
    const reconcile = await loadReconcile()

    await reconcile({ config, register })

    expect(config).not.toHaveBeenCalled()
    expect(register).not.toHaveBeenCalled()
  })

  it.each([
    ['coupé', { enabled: false, public_key: SERVER_KEY }],
    ['sans clé', { enabled: true, public_key: null }],
  ])('push %s côté serveur : n’enregistre rien et ne touche pas à l’abonnement', async (_case, serverConfig) => {
    const existing = fakeSubscription(OTHER_KEY, 'https://push.exemple.fr/a')
    const { subscribe } = fakeBrowser({ permission: 'granted', existing })
    const { register } = dependencies()
    const reconcile = await loadReconcile()

    await reconcile({ config: async () => serverConfig, register })

    expect(register).not.toHaveBeenCalled()
    expect(existing.unsubscribe).not.toHaveBeenCalled()
    expect(subscribe).not.toHaveBeenCalled()
  })

  it('ne fait rien dans un navigateur sans service worker ni Notification', async () => {
    vi.stubGlobal('navigator', {})
    const { config, register } = dependencies()
    const reconcile = await loadReconcile()

    await expect(reconcile({ config, register })).resolves.toBeUndefined()
    expect(register).not.toHaveBeenCalled()
  })

  it('n’enregistre qu’une fois par chargement, même appelée deux fois de suite', async () => {
    fakeBrowser({ permission: 'granted', existing: fakeSubscription(SERVER_KEY, 'https://push.exemple.fr/a') })
    const { config, register } = dependencies()
    const reconcile = await loadReconcile()

    await Promise.all([reconcile({ config, register }), reconcile({ config, register })])
    await reconcile({ config, register })

    expect(register).toHaveBeenCalledOnce()
  })

  it('échoue en silence, sans jamais écrire l’adresse de l’abonnement', async () => {
    fakeBrowser({ permission: 'granted', existing: fakeSubscription(SERVER_KEY, 'https://push.exemple.fr/secrete') })
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const reconcile = await loadReconcile()

    await expect(
      reconcile({
        config: async () => CONFIG,
        register: async () => {
          throw new TypeError('refus pour https://push.exemple.fr/secrete')
        },
      }),
    ).resolves.toBeUndefined()

    expect(error).toHaveBeenCalledOnce()
    expect(error.mock.calls.flat().map(String).join(' ')).not.toContain('push.exemple.fr')
  })
})

describe('usePushReconciliation', () => {
  const serveur = setupServer()
  beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
  afterEach(() => serveur.resetHandlers())
  afterAll(() => serveur.close())

  it('lit la configuration, poste l’abonnement une seule fois même sous StrictMode, puis périme les appareils et l’abonnement lu par l’écran', async () => {
    const posted: { body: unknown; key: string | null }[] = []
    serveur.use(
      http.get('http://localhost:3000/api/v1/push-config', () => HttpResponse.json(CONFIG)),
      http.post('http://localhost:3000/api/v1/me/push-subscriptions', async ({ request }) => {
        posted.push({ body: await request.json(), key: request.headers.get('Idempotency-Key') })
        return HttpResponse.json({ id: '0b8f6a52-1c84-4a8e-9a43-3f7f8e0d2c11' }, { status: 201 })
      }),
    )
    fakeBrowser({ permission: 'granted', existing: fakeSubscription(SERVER_KEY, 'https://push.exemple.fr/a') })
    vi.resetModules()
    const { usePushReconciliation } = await import('./reconcile')
    const queryClient = creeQueryClient()
    queryClient.setQueryData(['push', 'subscriptions'], { items: [], next_cursor: null })
    queryClient.setQueryData(['push', 'browser-subscription'], null)
    const wrapper = ({ children }: { children: ReactNode }) => (
      <StrictMode>
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      </StrictMode>
    )

    renderHook(() => usePushReconciliation(), { wrapper })

    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]).toEqual({ body: { endpoint: 'https://push.exemple.fr/a', keys: { p256dh: 'BNc', auth: 'tBH' } }, key: expect.stringMatching(/^"[0-9a-f-]{36}"$/) })
    await waitFor(() => expect(queryClient.getQueryState(['push', 'subscriptions'])?.isInvalidated).toBe(true))
    // L'écran des notifications a pu lire l'abonnement d'avant un réabonnement : il dirait « à réparer » à tort
    expect(queryClient.getQueryState(['push', 'browser-subscription'])?.isInvalidated).toBe(true)
  })
})
