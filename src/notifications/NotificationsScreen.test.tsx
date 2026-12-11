import { QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { Suspense } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { creeQueryClient } from '../api/query-client'
import type { Platform } from '../push/platform'
import { keyBytes } from '../push/subscription'
import { verifieAxe } from '../test/axe'
import { SERVER_KEY } from '../test/push'
import { notifications as textes } from '../textes/notifications'
import { NotificationsScreen } from './NotificationsScreen'

const ANDROID: Platform = { ios: false, installed: false, supported: true }
const IPHONE_TAB: Platform = { ios: true, installed: false, supported: false }
const IPHONE_HOME: Platform = { ios: true, installed: true, supported: true }
const OLD_BROWSER: Platform = { ios: false, installed: false, supported: false }

const device = vi.hoisted(() => ({ platform: undefined as unknown as Platform }))
vi.mock('../push/platform', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../push/platform')>()),
  readPlatform: () => device.platform,
}))

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterAll(() => serveur.close())

const API = 'http://localhost:3000/api/v1'
const PROBLEME = { 'Content-Type': 'application/problem+json' }
const DEVICE = { id: '0b8f6a52-1c84-4a8e-9a43-3f7f8e0d2c11', browser: 'chrome', os: 'android', created_at: '2026-11-14T08:00:00Z', current: true }
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc'
const IDEMPOTENCY_KEY = /^"[0-9a-f-]{36}"$/

const problem = (status: number, code: string, headers: Record<string, string> = {}) =>
  HttpResponse.json({ title: 'x', status, code, type: `https://notre-popote.fr/problemes/${code}` }, { status, headers: { ...PROBLEME, ...headers } })

/** Ce qui se passe dans le navigateur et sur le serveur, dans l'ordre. */
let calls: string[]
let requests: { method: string; path: string; headers: Headers; body: unknown }[]
let serverDevices: (typeof DEVICE)[]
/**
 * Vrai pendant la distribution d'un clic : ouvert à la capture sur `window` (avant React), fermé à la remontée (après). C'est
 * l'activation passagère de Safari : une demande de permission faite après un `await` tombe hors du geste, et il la refuse.
 */
let inClick: boolean
let listeners: AbortController

beforeEach(() => {
  calls = []
  requests = []
  inClick = false
  listeners = new AbortController()
  window.addEventListener('click', () => (inClick = true), { capture: true, signal: listeners.signal })
  window.addEventListener('click', () => (inClick = false), { signal: listeners.signal })
})

afterEach(() => {
  listeners.abort()
  serveur.resetHandlers()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'serviceWorker')
})

/** `grant` : la réponse de la personne à la demande de permission. */
function fakeBrowser({ permission, subscribed, grant = 'granted' }: { permission: NotificationPermission; subscribed: boolean; grant?: NotificationPermission }) {
  const makeSubscription = () => ({
    options: { applicationServerKey: keyBytes(SERVER_KEY).buffer },
    toJSON: () => ({ endpoint: ENDPOINT, expirationTime: null, keys: { p256dh: 'BNc', auth: 'tBH' } }),
    unsubscribe: async () => {
      calls.push('unsubscribe')
      current = null
      return true
    },
  })
  let current: ReturnType<typeof makeSubscription> | null = subscribed ? makeSubscription() : null
  const registration = {
    pushManager: {
      // Le navigateur répond depuis un autre processus : après une tâche, pas dans la même file de microtâches
      getSubscription: () => new Promise((resolve) => setTimeout(() => resolve(current))),
      subscribe: async () => {
        calls.push('subscribe')
        current = makeSubscription()
        return current
      },
    },
  }
  const notification = {
    permission,
    requestPermission: vi.fn<() => Promise<NotificationPermission>>(async () => {
      calls.push(inClick ? 'requestPermission' : 'requestPermission hors du geste')
      notification.permission = grant
      return grant
    }),
  }
  vi.stubGlobal('Notification', notification)
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      get ready() {
        calls.push('ready')
        return Promise.resolve(registration)
      },
      getRegistration: async () => registration,
    },
  })
  return notification
}

async function record(request: Request, path: string) {
  const text = await request.text()
  requests.push({ method: request.method, path, headers: request.headers, body: text === '' ? undefined : JSON.parse(text) })
  calls.push(`${request.method} ${path}`)
}

function fakeServer({ enabled = true, known = false, settings = [] as { world: string; enabled: boolean }[] } = {}) {
  serverDevices = known ? [DEVICE] : []
  serveur.use(
    http.get(`${API}/push-config`, () => HttpResponse.json({ enabled, public_key: enabled ? SERVER_KEY : null })),
    http.get(`${API}/me/push-subscriptions`, () => HttpResponse.json({ items: serverDevices, next_cursor: null })),
    http.get(`${API}/me/push-settings`, () => HttpResponse.json({ items: settings })),
    http.post(`${API}/me/push-subscriptions`, async ({ request }) => {
      await record(request, '/me/push-subscriptions')
      serverDevices = [DEVICE]
      return HttpResponse.json({ id: DEVICE.id }, { status: 201 })
    }),
    http.delete(`${API}/me/push-subscriptions/:id`, async ({ request, params }) => {
      await record(request, `/me/push-subscriptions/${String(params.id)}`)
      serverDevices = []
      return new HttpResponse(null, { status: 204 })
    }),
    http.post(`${API}/me/push-subscriptions/:id/test-notifications`, async ({ request, params }) => {
      await record(request, `/me/push-subscriptions/${String(params.id)}/test-notifications`)
      return HttpResponse.json({ state: 'queued' }, { status: 202 })
    }),
    http.put(`${API}/me/push-settings/:world`, async ({ request, params }) => {
      await record(request, `/me/push-settings/${String(params.world)}`)
      return HttpResponse.json({ world: params.world, ...(requests.at(-1)?.body as object) })
    }),
  )
}

async function show(platform: Platform = ANDROID) {
  device.platform = platform
  const user = userEvent.setup()
  const rendered = render(
    <QueryClientProvider client={creeQueryClient()}>
      <Suspense fallback={null}>
        <NotificationsScreen />
      </Suspense>
    </QueryClientProvider>,
  )
  await screen.findByRole('heading', { name: textes.heading, level: 1 })
  return { user, ...rendered }
}

/** Une réponse du serveur retenue jusqu'à `release` : de quoi regarder l'écran pendant un geste. */
function held() {
  let release = () => {}
  const gate = new Promise<void>((resolve) => (release = resolve))
  return { gate, release }
}

const block = () => screen.getByRole('region', { name: textes.heading })
const status = () => screen.getByRole('status')
const idle = (name: string) => waitFor(() => expect(screen.getByRole('button', { name })).not.toHaveAttribute('aria-busy'))

describe('l’écran des notifications, un état à la fois', () => {
  it('iPhone dans un onglet : les trois étapes pour installer Popote, et rien à activer', async () => {
    const notification = fakeBrowser({ permission: 'default', subscribed: false })
    fakeServer()
    const { container } = await show(IPHONE_TAB)

    expect(within(block()).getByText(textes.installFirst)).toBeInTheDocument()
    const steps = within(block()).getAllByRole('listitem')
    expect(steps.map((step) => step.textContent)).toEqual([...textes.installSteps])
    expect(steps[0]?.closest('ol')).not.toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    expect(notification.requestPermission).not.toHaveBeenCalled()
    expect(await verifieAxe(container)).toEqual([])
  })

  it('navigateur sans push : il le dit, sans bouton', async () => {
    fakeBrowser({ permission: 'default', subscribed: false })
    fakeServer()
    await show(OLD_BROWSER)

    expect(within(block()).getByText(textes.unsupported)).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('push coupé côté serveur : « pas encore disponibles », sans bouton', async () => {
    fakeBrowser({ permission: 'default', subscribed: false })
    fakeServer({ enabled: false })
    await show()

    expect(within(block()).getByText(textes.unavailable)).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it.each([
    ['sur iPhone, le chemin des Réglages d’iOS', IPHONE_HOME, textes.deniedIos],
    ['ailleurs, les réglages du navigateur', ANDROID, textes.denied],
  ])('refusé %s, sans rien redemander', async (_case, platform, sentence) => {
    const notification = fakeBrowser({ permission: 'denied', subscribed: false })
    fakeServer()
    await show(platform)

    expect(within(block()).getByText(sentence)).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
    expect(notification.requestPermission).not.toHaveBeenCalled()
  })

  it('refusé, puis autorisé dans les réglages : au retour sur la page, l’écran propose d’activer', async () => {
    const notification = fakeBrowser({ permission: 'denied', subscribed: false })
    fakeServer()
    await show()

    notification.permission = 'granted'
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })

    expect(screen.getByRole('button', { name: textes.enable })).toBeInTheDocument()
  })

  it('à demander : le clic demande la permission d’abord, puis enregistre l’appareil, et le focus reste sur le geste suivant', async () => {
    fakeBrowser({ permission: 'default', subscribed: false })
    fakeServer()
    const { user, container } = await show(IPHONE_HOME)
    expect(within(block()).getByText(textes.ask)).toBeInTheDocument()
    // La région existe vide dès le premier rendu : c'est ce qui fait annoncer ce qui y arrive ensuite
    expect(status()).toBeEmptyDOMElement()
    expect(await verifieAxe(container)).toEqual([])

    await user.click(screen.getByRole('button', { name: textes.enable }))

    const testButton = await screen.findByRole('button', { name: textes.test })
    expect(calls).toEqual(['requestPermission', 'ready', 'subscribe', 'POST /me/push-subscriptions'])
    const [post] = requests
    expect(post?.headers.get('Idempotency-Key')).toMatch(IDEMPOTENCY_KEY)
    expect(post?.headers.get('X-Popote-Client')).toBe('web')
    expect(post?.body).toEqual({ endpoint: ENDPOINT, keys: { p256dh: 'BNc', auth: 'tBH' } })
    expect(within(block()).getByText(textes.activeHere)).toBeInTheDocument()
    expect(testButton).toHaveFocus()
    expect(status()).toHaveTextContent(textes.activeHere)
  })

  it('pendant l’activation, « Activer » tourne et l’écran ne passe par aucun état intermédiaire avant « actives »', async () => {
    fakeBrowser({ permission: 'default', subscribed: false })
    fakeServer()
    const { gate, release } = held()
    serveur.use(
      http.post(`${API}/me/push-subscriptions`, async ({ request }) => {
        await record(request, '/me/push-subscriptions')
        await gate
        serverDevices = [DEVICE]
        return HttpResponse.json({ id: DEVICE.id }, { status: 201 })
      }),
    )
    const { user, container } = await show()
    // Les appareils relus avant l'abonnement du navigateur diraient « à réparer » un instant
    const seen = new Set<string>()
    const observer = new MutationObserver(() => seen.add(block().textContent ?? ''))
    observer.observe(container, { subtree: true, childList: true, characterData: true })

    await user.click(screen.getByRole('button', { name: textes.enable }))
    await waitFor(() => expect(requests).toHaveLength(1))
    expect(screen.getByRole('button', { name: textes.enable })).toHaveAttribute('aria-busy', 'true')
    release()

    await screen.findByRole('button', { name: textes.test })
    observer.disconnect()
    expect([...seen].filter((text) => text.includes(textes.repair) || text.includes(textes.reenable))).toEqual([])
  })

  it('une clé neuve à chaque activation réussie : réactiver après avoir désactivé n’est pas un rejeu', async () => {
    fakeBrowser({ permission: 'default', subscribed: false })
    fakeServer()
    const { user } = await show()

    await user.click(screen.getByRole('button', { name: textes.enable }))
    await user.click(await screen.findByRole('button', { name: textes.disable }))
    await user.click(await screen.findByRole('button', { name: textes.enable }))
    await screen.findByRole('button', { name: textes.disable })

    const [first, second] = requests.filter(({ method }) => method === 'POST').map((request) => request.headers.get('Idempotency-Key'))
    expect(second).toMatch(IDEMPOTENCY_KEY)
    expect(second).not.toBe(first)
  })

  it('la demande laissée sans réponse : rien n’est enregistré, rien n’est reproché, on peut redemander', async () => {
    fakeBrowser({ permission: 'default', subscribed: false, grant: 'default' })
    fakeServer()
    const { user } = await show()

    await user.click(screen.getByRole('button', { name: textes.enable }))

    await idle(textes.enable)
    expect(requests).toEqual([])
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('le refus pendant la demande montre aussitôt la phrase du refus', async () => {
    fakeBrowser({ permission: 'default', subscribed: false, grant: 'denied' })
    fakeServer()
    const { user } = await show()

    await user.click(screen.getByRole('button', { name: textes.enable }))

    expect(await within(block()).findByText(textes.denied)).toBeInTheDocument()
    expect(requests).toEqual([])
    // Le bouton disparaît avec la permission : le focus va au titre plutôt que se perdre, et la phrase du refus est annoncée
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()
    expect(status()).toHaveTextContent(textes.denied)
  })

  it('409 trop_d_abonnements_push à l’activation : il le dit, et on reste à « Activer »', async () => {
    fakeBrowser({ permission: 'default', subscribed: false })
    fakeServer()
    serveur.use(http.post(`${API}/me/push-subscriptions`, () => problem(409, 'trop_d_abonnements_push')))
    const { user } = await show()

    await user.click(screen.getByRole('button', { name: textes.enable }))

    expect(await screen.findByRole('alert')).toHaveTextContent(textes.tooManyDevices)
    expect(screen.getByRole('button', { name: textes.enable })).toBeInTheDocument()
  })

  it('503 push_indisponible à l’activation : « pas encore disponibles », et l’écran relit la configuration', async () => {
    fakeBrowser({ permission: 'default', subscribed: false })
    fakeServer()
    const { user } = await show()
    serveur.use(
      http.post(`${API}/me/push-subscriptions`, () => problem(503, 'push_indisponible', { 'Retry-After': '1' })),
      http.get(`${API}/push-config`, () => HttpResponse.json({ enabled: false, public_key: null })),
    )

    await user.click(screen.getByRole('button', { name: textes.enable }))

    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toHaveTextContent(textes.unavailable)
    await waitFor(() => expect(screen.queryByRole('button', { name: textes.enable })).toBeNull())
  })

  it('à réparer : « Réactiver » reprend l’abonnement du navigateur et l’enregistre', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: false })
    const { user } = await show()
    expect(within(block()).getByText(textes.repair)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: textes.reenable }))

    expect(await screen.findByRole('button', { name: textes.test })).toHaveFocus()
    expect(calls).toEqual(['requestPermission', 'ready', 'POST /me/push-subscriptions'])
  })
})

describe('actif ici', () => {
  it('l’essai part pour cet appareil, et la région de statut le dit', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true })
    const { user, container } = await show()
    expect(within(block()).getByText(textes.activeHere)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: textes.disable })).toBeInTheDocument()
    expect(status()).toBeEmptyDOMElement()
    expect(screen.queryByText(textes.testNothing)).toBeNull()

    await user.click(screen.getByRole('button', { name: textes.test }))

    await waitFor(() => expect(status()).toHaveTextContent(textes.testSent))
    expect(requests.map(({ method, path }) => `${method} ${path}`)).toEqual([`POST /me/push-subscriptions/${DEVICE.id}/test-notifications`])
    expect(requests[0]?.headers.get('Idempotency-Key')).toMatch(IDEMPOTENCY_KEY)
    expect(screen.getByText(textes.testNothing)).toBeInTheDocument()
    expect(await verifieAxe(container)).toEqual([])
  })

  it('une clé neuve après un essai réussi, la même après un refus (le serveur ne garde rien d’un échec)', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true })
    const { user } = await show()
    const send = async () => {
      await user.click(screen.getByRole('button', { name: textes.test }))
      await idle(textes.test)
    }

    await send()
    serveur.use(
      http.post(`${API}/me/push-subscriptions/:id/test-notifications`, async ({ request }) => {
        await record(request, 'essai refusé')
        return problem(429, 'quota_notifications_essai', { 'Retry-After': '600' })
      }),
    )
    await send()
    await send()

    const [first, refused, retried] = requests.map((request) => request.headers.get('Idempotency-Key'))
    expect(refused).not.toBe(first)
    expect(retried).toBe(refused)
  })

  it('429 quota_notifications_essai : l’alerte dit la limite, la région de statut ne dit pas « envoyée »', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true })
    serveur.use(http.post(`${API}/me/push-subscriptions/:id/test-notifications`, () => problem(429, 'quota_notifications_essai', { 'Retry-After': '600' })))
    const { user } = await show()

    await user.click(screen.getByRole('button', { name: textes.test }))

    expect(await screen.findByRole('alert')).toHaveTextContent(textes.testLimit)
    expect(status()).not.toHaveTextContent(textes.testSent)
  })

  it('« Désactiver » libère d’abord l’abonnement du navigateur, puis retire l’appareil du serveur ; le focus va à « Activer »', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true })
    const { user } = await show()

    await user.click(screen.getByRole('button', { name: textes.disable }))

    await waitFor(() => expect(screen.getByRole('button', { name: textes.enable })).toHaveFocus())
    expect(calls).toEqual(['unsubscribe', `DELETE /me/push-subscriptions/${DEVICE.id}`])
    expect(within(block()).getByText(textes.ask)).toBeInTheDocument()
    expect(status()).toHaveTextContent(textes.disabled)
  })

  it('un deuxième essai vide la région de statut avant de la remplir : la même phrase est annoncée de nouveau', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true })
    const { user } = await show()
    await user.click(screen.getByRole('button', { name: textes.test }))
    await waitFor(() => expect(status()).toHaveTextContent(textes.testSent))
    const { gate, release } = held()
    serveur.use(
      http.post(`${API}/me/push-subscriptions/:id/test-notifications`, async () => {
        await gate
        return HttpResponse.json({ state: 'queued' }, { status: 202 })
      }),
    )

    await user.click(screen.getByRole('button', { name: textes.test }))

    await waitFor(() => expect(status()).toBeEmptyDOMElement())
    release()
    await waitFor(() => expect(status()).toHaveTextContent(textes.testSent))
  })

  it('pendant la désactivation, « Désactiver » tourne et l’essai attend : un clic dessus n’envoie rien', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true })
    const { gate, release } = held()
    serveur.use(
      http.delete(`${API}/me/push-subscriptions/:id`, async ({ request, params }) => {
        await record(request, `/me/push-subscriptions/${String(params.id)}`)
        await gate
        serverDevices = []
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const { user } = await show()

    await user.click(screen.getByRole('button', { name: textes.disable }))
    await waitFor(() => expect(requests).toHaveLength(1))
    expect(screen.getByRole('button', { name: textes.disable })).toHaveAttribute('aria-busy', 'true')
    const testButton = screen.getByRole('button', { name: textes.test })
    expect(testButton).toHaveAttribute('aria-disabled', 'true')
    await user.click(testButton)
    release()

    await waitFor(() => expect(screen.getByRole('button', { name: textes.enable })).toHaveFocus())
    expect(calls).toEqual(['unsubscribe', `DELETE /me/push-subscriptions/${DEVICE.id}`])
  })

  it('au clavier : l’essai, la désactivation, puis les mondes, dans l’ordre de l’écran', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true, settings: [{ world: 'budget', enabled: true }] })
    const { user } = await show()

    await user.tab()
    expect(screen.getByRole('button', { name: textes.test })).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: textes.disable })).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('switch', { name: textes.worldLabels.budget })).toHaveFocus()
  })
})

describe('les réglages par monde', () => {
  it('aucun monde réglable aujourd’hui : « Rien à régler pour l’instant »', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true })
    await show()

    const worlds = screen.getByRole('region', { name: textes.worldsHeading })
    expect(within(worlds).getByText(textes.nothingToSet)).toBeInTheDocument()
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('un interrupteur par monde, qui pose le réglage et montre le nouvel état', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true, settings: [{ world: 'budget', enabled: true }, { world: 'fridge', enabled: false }] })
    const { user, container } = await show()

    const budget = screen.getByRole('switch', { name: textes.worldLabels.budget })
    expect(budget).toBeChecked()
    expect(screen.getByRole('switch', { name: textes.worldLabels.fridge })).not.toBeChecked()
    expect(await verifieAxe(container)).toEqual([])

    await user.click(budget)

    await waitFor(() => expect(budget).not.toBeChecked())
    expect(requests.map(({ method, path, body }) => [method, path, body])).toEqual([['PUT', '/me/push-settings/budget', { enabled: false }]])
  })

  it('un réglage refusé par l’API le dit dans l’alerte de l’écran, et l’interrupteur garde son état', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true, settings: [{ world: 'budget', enabled: true }] })
    serveur.use(http.put(`${API}/me/push-settings/:world`, () => problem(404, 'monde_push_introuvable')))
    const { user } = await show()

    await user.click(screen.getByRole('switch', { name: textes.worldLabels.budget }))

    expect(await screen.findByRole('alert')).not.toBeEmptyDOMElement()
    expect(screen.getByRole('switch', { name: textes.worldLabels.budget })).toBeChecked()
  })
})
