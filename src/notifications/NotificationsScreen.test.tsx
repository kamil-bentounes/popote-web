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
import { plain } from '../test/plain'
import { SERVER_KEY } from '../test/push'
import { erreurs } from '../textes/erreurs'
import { notifications as textes } from '../textes/notifications'
import { MotionProvider } from '../ui/MotionProvider'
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

// Dans l'ordre de l'API d'avant la PR #639 : l'écran les range lui-même
const ALL_ON = [
  { world: 'budget', enabled: true },
  { world: 'fridge', enabled: true },
  { world: 'week', enabled: true },
  { world: 'household', enabled: true },
]

function fakeServer({
  enabled = true,
  known = false,
  settings = ALL_ON,
  deliveries = [] as { sent_at: string; subject: string }[],
}: { enabled?: boolean; known?: boolean; settings?: { world: string; enabled: boolean }[]; deliveries?: { sent_at: string; subject: string }[] } = {}) {
  serverDevices = known ? [DEVICE] : []
  serveur.use(
    http.get(`${API}/me/push-subscriptions/:id/deliveries`, ({ params }) =>
      params.id === DEVICE.id ? HttpResponse.json({ items: deliveries }) : problem(404, 'abonnement_push_introuvable'),
    ),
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
      return HttpResponse.json({ world: params.world, ...(requests.at(-1)?.body as object), patch: { cards: [] } })
    }),
  )
}

async function show(platform: Platform = ANDROID) {
  device.platform = platform
  const user = userEvent.setup()
  const rendered = render(
    <QueryClientProvider client={creeQueryClient()}>
      <MotionProvider>
        <Suspense fallback={null}>
          <NotificationsScreen />
        </Suspense>
      </MotionProvider>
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
const subjects = () => screen.getByRole('region', { name: textes.subjectsHeading })
// La bulle « Reçu ? » est elle aussi une région `status` : celle de l'écran est la dernière
const status = () => screen.getAllByRole('status').at(-1) as HTMLElement
const idle = (name: string) => waitFor(() => expect(screen.getByRole('button', { name })).not.toHaveAttribute('aria-busy'))
const deviceSwitch = () => screen.getByRole('switch', { name: textes.activeHere })
const howTo = () => screen.getByRole('dialog', { name: textes.howTo })

describe('la carte de cet appareil, un état à la fois', () => {
  it('iPhone dans un onglet : « installe d’abord Popote », et « Comment faire » donne les trois étapes', async () => {
    const notification = fakeBrowser({ permission: 'default', subscribed: false })
    fakeServer()
    const { user, container } = await show(IPHONE_TAB)

    expect(within(block()).getByText(textes.installFirst)).toBeInTheDocument()
    expect(within(block()).queryByRole('switch')).toBeNull()
    expect(await verifieAxe(container)).toEqual([])

    await user.click(within(block()).getByRole('button', { name: textes.howTo }))

    const steps = within(howTo()).getAllByRole('listitem')
    expect(steps.map((step) => step.textContent)).toEqual([...textes.howToSheet.installSteps])
    expect(steps[0]?.closest('ol')).not.toBeNull()
    expect(within(howTo()).getByText(plain(textes.howToSheet.notInSafari))).toBeInTheDocument()
    expect(notification.requestPermission).not.toHaveBeenCalled()
  })

  it('navigateur sans notifications : il le dit, et la carte n’a aucun bouton', async () => {
    fakeBrowser({ permission: 'default', subscribed: false })
    fakeServer()
    await show(OLD_BROWSER)

    expect(within(block()).getByText(textes.unsupported)).toBeInTheDocument()
    expect(within(block()).queryByRole('button')).toBeNull()
  })

  it('notifications coupées côté serveur : « pas encore disponibles », sans bouton', async () => {
    fakeBrowser({ permission: 'default', subscribed: false })
    fakeServer({ enabled: false })
    await show()

    expect(within(block()).getByText(textes.unavailable)).toBeInTheDocument()
    expect(within(block()).queryByRole('button')).toBeNull()
  })

  it.each([
    ['sur iPhone, le téléphone et le chemin des Réglages d’iOS', IPHONE_HOME, textes.deniedIos, textes.howToSheet.deniedIos],
    ['ailleurs, le navigateur et ses réglages', ANDROID, textes.denied, textes.howToSheet.denied],
  ])('refusé %s, sans rien redemander', async (_case, platform, refusal, sentence) => {
    const notification = fakeBrowser({ permission: 'denied', subscribed: false })
    fakeServer()
    const { user } = await show(platform)
    expect(within(block()).getByText(refusal)).toBeInTheDocument()

    await user.click(within(block()).getByRole('button', { name: textes.howTo }))

    expect(within(howTo()).getByText(sentence)).toBeInTheDocument()
    expect(within(howTo()).getByText(plain(textes.howToSheet.comeBack))).toBeInTheDocument()
    expect(notification.requestPermission).not.toHaveBeenCalled()
  })

  it('refusé, puis autorisé dans les réglages : au retour sur la page, la carte propose d’activer', async () => {
    const notification = fakeBrowser({ permission: 'denied', subscribed: false })
    fakeServer()
    await show()

    notification.permission = 'granted'
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })

    expect(screen.getByRole('button', { name: textes.enable })).toBeInTheDocument()
  })

  it.each([
    ['iPhone installé', IPHONE_HOME],
    ['un PC avec Chrome ou Firefox', ANDROID],
  ])('« Je te préviens ici ? » sur %s : la permission d’abord, puis l’appareil, et le focus reste sur le geste suivant', async (_case, platform) => {
    fakeBrowser({ permission: 'default', subscribed: false })
    fakeServer()
    const { user, container } = await show(platform)
    expect(block()).toHaveTextContent(plain(textes.ask.strong + textes.ask.rest))
    expect(screen.queryByText(textes.noDeviceLeft.strong)).toBeNull()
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
    expect(deviceSwitch()).toBeChecked()
    expect(testButton).toHaveFocus()
    expect(status()).toHaveTextContent(plain(textes.activeHere))
  })

  it('pendant l’activation, « Activer » tourne et la carte ne passe par aucun état intermédiaire avant « activées »', async () => {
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
    // Les appareils relus avant l'abonnement du navigateur diraient « à réactiver » un instant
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

  it('une clé neuve à chaque activation réussie : réactiver après avoir coupé n’est pas un rejeu', async () => {
    fakeBrowser({ permission: 'default', subscribed: false })
    fakeServer()
    const { user } = await show()

    await user.click(screen.getByRole('button', { name: textes.enable }))
    await user.click(await screen.findByRole('switch', { name: textes.activeHere }))
    await user.click(await screen.findByRole('button', { name: textes.enable }))
    await screen.findByRole('switch', { name: textes.activeHere })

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

  it('le refus pendant la demande montre aussitôt la phrase du refus, et le focus va à « Comment faire »', async () => {
    fakeBrowser({ permission: 'default', subscribed: false, grant: 'denied' })
    fakeServer()
    const { user } = await show()

    await user.click(screen.getByRole('button', { name: textes.enable }))

    expect(await within(block()).findByText(textes.denied)).toBeInTheDocument()
    expect(requests).toEqual([])
    await waitFor(() => expect(within(block()).getByRole('button', { name: textes.howTo })).toHaveFocus())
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

  it('l’abonnement refusé par le service (404, 410) et retiré : « À réactiver » et « Plus d’appareil activé. », sans repli par mail', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: false })
    const { user } = await show()
    expect(within(block()).getByText(textes.repair)).toBeInTheDocument()
    expect(block()).toHaveTextContent(textes.noDeviceLeft.strong + textes.noDeviceLeft.rest)
    expect(screen.queryByText(/mail/i)).toBeNull()

    await user.click(screen.getByRole('button', { name: textes.reenable }))

    expect(await screen.findByRole('button', { name: textes.test })).toHaveFocus()
    expect(calls).toEqual(['requestPermission', 'ready', 'POST /me/push-subscriptions'])
    expect(screen.queryByText(textes.noDeviceLeft.strong)).toBeNull()
  })

  it('coupé ici mais actif sur un autre téléphone du même membre : rien ne dit « Plus d’appareil activé. »', async () => {
    fakeBrowser({ permission: 'granted', subscribed: false })
    fakeServer()
    serverDevices = [{ ...DEVICE, id: '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f', current: false }]
    await show()

    expect(block()).toHaveTextContent(plain(textes.ask.strong))
    expect(screen.queryByText(textes.noDeviceLeft.strong)).toBeNull()
  })
})

describe('activées ici', () => {
  it('l’interrupteur coupe : le navigateur d’abord, puis l’appareil du serveur ; « Plus d’appareil activé. » et le focus à « Activer »', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true })
    const { user, container } = await show()
    expect(deviceSwitch()).toBeChecked()
    expect(await verifieAxe(container)).toEqual([])

    await user.click(deviceSwitch())

    await waitFor(() => expect(screen.getByRole('button', { name: textes.enable })).toHaveFocus())
    expect(calls).toEqual(['unsubscribe', `DELETE /me/push-subscriptions/${DEVICE.id}`])
    expect(block()).toHaveTextContent(textes.noDeviceLeft.strong + textes.noDeviceLeft.rest)
    expect(status()).toHaveTextContent(textes.disabled)
  })

  it('pendant la coupure, l’interrupteur dit « En attente. » sans « Annuler », et l’essai attend : un clic dessus n’envoie rien', async () => {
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

    await user.click(deviceSwitch())
    await waitFor(() => expect(requests).toHaveLength(1))
    expect(deviceSwitch()).toHaveAttribute('aria-disabled', 'true')
    expect(deviceSwitch()).toHaveAccessibleDescription(/En attente\./)
    expect(within(block()).queryByRole('button', { name: 'Annuler' })).toBeNull()
    const testButton = screen.getByRole('button', { name: textes.test })
    expect(testButton).toHaveAttribute('aria-disabled', 'true')
    await user.click(testButton)
    release()

    await waitFor(() => expect(screen.getByRole('button', { name: textes.enable })).toHaveFocus())
    expect(calls).toEqual(['unsubscribe', `DELETE /me/push-subscriptions/${DEVICE.id}`])
  })

  it('« Envoyer un essai » part pour cet appareil ; Popote demande « Reçu ? », et « Oui » la fait taire', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true })
    const { user, container } = await show()
    expect(status()).toBeEmptyDOMElement()
    expect(screen.queryByText(plain(textes.received))).toBeNull()

    await user.click(screen.getByRole('button', { name: textes.test }))

    await waitFor(() => expect(status()).toHaveTextContent(textes.testSent))
    expect(requests.map(({ method, path }) => `${method} ${path}`)).toEqual([`POST /me/push-subscriptions/${DEVICE.id}/test-notifications`])
    expect(requests[0]?.headers.get('Idempotency-Key')).toMatch(IDEMPOTENCY_KEY)
    expect(screen.getByText(plain(textes.received))).toBeInTheDocument()
    expect(await verifieAxe(container)).toEqual([])

    await user.click(screen.getByRole('button', { name: textes.receivedYes }))

    expect(screen.queryByText(plain(textes.received))).toBeNull()
    expect(screen.getByRole('button', { name: textes.test })).toHaveFocus()
  })

  it('« Non, rien » ouvre « Comment faire » au cas du mode Concentration', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true })
    const { user } = await show()
    await user.click(screen.getByRole('button', { name: textes.test }))

    await user.click(await screen.findByRole('button', { name: textes.receivedNo }))

    expect(within(howTo()).getByText(textes.howToSheet.focus)).toBeInTheDocument()
    await user.click(within(howTo()).getByRole('button', { name: textes.howToSheet.close }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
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

  it('le sixième essai de l’heure (429) : « Tu as déjà fait cinq essais cette heure-ci. », et ni « envoyé » ni « Reçu ? »', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true })
    serveur.use(http.post(`${API}/me/push-subscriptions/:id/test-notifications`, () => problem(429, 'quota_notifications_essai', { 'Retry-After': '600' })))
    const { user } = await show()

    await user.click(screen.getByRole('button', { name: textes.test }))

    expect(await screen.findByRole('alert')).toHaveTextContent(textes.testLimit)
    expect(status()).not.toHaveTextContent(textes.testSent)
    expect(screen.queryByText(plain(textes.received))).toBeNull()
  })

  it('l’appareil retiré côté serveur depuis l’ouverture : l’essai refusé (404) relit l’état, et la carte passe à « À réactiver »', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true })
    serveur.use(
      http.post(`${API}/me/push-subscriptions/:id/test-notifications`, () => {
        serverDevices = []
        return problem(404, 'abonnement_push_introuvable')
      }),
    )
    const { user } = await show()

    await user.click(screen.getByRole('button', { name: textes.test }))

    expect(await within(block()).findByText(textes.repair)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: textes.reenable })).toHaveFocus()
    expect(screen.queryByRole('switch', { name: textes.activeHere })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(status()).toHaveTextContent(textes.repair)
  })

  it('le réseau coupé pendant un essai : la phrase du réseau, et le même essai peut repartir', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true })
    serveur.use(http.post(`${API}/me/push-subscriptions/:id/test-notifications`, () => HttpResponse.error()))
    const { user } = await show()

    await user.click(screen.getByRole('button', { name: textes.test }))

    expect(await screen.findByRole('alert', {}, { timeout: 6000 })).toHaveTextContent(erreurs.reseau)
    expect(screen.queryByText(plain(textes.received))).toBeNull()
    expect(screen.getByRole('button', { name: textes.test })).not.toHaveAttribute('aria-disabled')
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

  it('au clavier : l’appareil, l’essai, puis les quatre sujets dans l’ordre de l’écran, et rien d’autre à régler', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true })
    const { user } = await show()

    await user.tab()
    expect(deviceSwitch()).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: textes.test })).toHaveFocus()
    for (const world of ['fridge', 'week', 'budget', 'household'] as const) {
      await user.tab()
      expect(screen.getByRole('switch', { name: textes.subjects[world].label })).toHaveFocus()
    }
    // Ni « Cuisine », ni « Par mail », ni « Montrer le prénom » : l'appareil et les quatre sujets, rien d'autre
    expect(screen.getAllByRole('switch')).toHaveLength(5)
  })
})

describe('« Les derniers envois »', () => {
  it('ceux de cet appareil : le jour, l’heure et le sujet, jamais le texte', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({
      known: true,
      deliveries: [
        { sent_at: '2026-11-16T18:00:00Z', subject: 'fridge' },
        { sent_at: '2026-11-16T07:05:00Z', subject: 'kitchen' },
        { sent_at: '2026-11-16T06:00:00Z', subject: 'assistant' },
        { sent_at: '2026-11-15T09:30:00Z', subject: 'test' },
      ],
    })
    await show()

    const list = await screen.findByRole('list', { name: textes.deliveriesHeading })
    expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'lundi 16 novembre à 19:00 · Frigo',
      'lundi 16 novembre à 08:05 · Cuisine',
      // Le rapport de la semaine de Popote, qui mène à « Popote et moi ».
      'lundi 16 novembre à 07:00 · Popote et moi',
      'dimanche 15 novembre à 10:30 · Essai',
    ])
    expect(within(list).getAllByRole('time').map((time) => time.getAttribute('datetime'))).toEqual([
      '2026-11-16T18:00:00Z',
      '2026-11-16T07:05:00Z',
      '2026-11-16T06:00:00Z',
      '2026-11-15T09:30:00Z',
    ])
  })

  it('aucun : « Rien ces trois derniers jours. »', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true })
    await show()

    const section = screen.getByRole('region', { name: textes.deliveriesHeading })
    expect(await within(section).findByText(textes.noDeliveries)).toBeInTheDocument()
  })

  it('pas d’appareil activé ici : pas de liste', async () => {
    fakeBrowser({ permission: 'default', subscribed: false })
    fakeServer()
    await show()

    expect(screen.queryByRole('region', { name: textes.deliveriesHeading })).toBeNull()
  })

  it('une personne sans foyer active, envoie un essai et lit ses envois : rien d’autre que ses routes à elle n’est lu', async () => {
    fakeBrowser({ permission: 'default', subscribed: false })
    fakeServer({ deliveries: [{ sent_at: '2026-11-16T18:00:00Z', subject: 'test' }] })
    const read: string[] = []
    serveur.events.on('request:start', ({ request }) => void read.push(new URL(request.url).pathname))
    const { user } = await show()

    await user.click(screen.getByRole('button', { name: textes.enable }))
    await user.click(await screen.findByRole('button', { name: textes.test }))

    const list = await screen.findByRole('list', { name: textes.deliveriesHeading })
    expect(list).toHaveTextContent('lundi 16 novembre à 19:00 · Essai')
    serveur.events.removeAllListeners()
    expect(read.filter((path) => !/^\/api\/v1\/(me\/|push-config$)/.test(path))).toEqual([])
  })
})

describe('les sujets', () => {
  it('Frigo, Semaine, Budget, Popote et le foyer, chacun avec ses exemples ; « Cuisine » dessous, sans interrupteur', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true })
    const { container } = await show()

    const worlds = ['fridge', 'week', 'budget', 'household'] as const
    expect(within(subjects()).getAllByRole('switch')).toEqual(worlds.map((world) => screen.getByRole('switch', { name: textes.subjects[world].label })))
    for (const world of worlds) {
      const control = screen.getByRole('switch', { name: textes.subjects[world].label })
      expect(control).toBeChecked()
      for (const example of textes.subjects[world].examples) {
        expect(control).toHaveAccessibleDescription(expect.stringContaining(example))
        // Un exemple par ligne, et des guillemets que l'espace insécable garde collés à leur phrase
        expect(within(subjects()).getByText(plain(example), { exact: false }).textContent).toBe(`«\u00a0${example}\u00a0»`)
      }
    }
    expect(subjects()).toHaveTextContent(plain(textes.kitchen.strong + textes.kitchen.rest))
    for (const example of textes.kitchen.examples) expect(within(subjects()).getByText(plain(example), { exact: false }).textContent).toBe(`«\u00a0${example}\u00a0»`)
    expect(screen.queryByRole('switch', { name: /cuisine/i })).toBeNull()
    expect(await verifieAxe(container)).toEqual([])
  })

  it('« Ne pas déranger » de 22 h à 8 h, dit en une ligne sans réglage, et le tableau rappel par rappel tel quel', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true })
    await show()

    expect(screen.getByText(plain(textes.quietHours))).toBeInTheDocument()
    const table = screen.getByRole('table', { name: textes.reminders.summary })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows.map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent))).toEqual(
      textes.reminders.rows.map(([reminder, atNight]) => [reminder, atNight]),
    )
  })

  it('Popote le dit en haut : « Jamais d’argent sur ton écran verrouillé », sans interrupteur', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true })
    await show()

    expect(screen.getByText(textes.noMoney.strong).closest('p')).toHaveTextContent(plain(textes.noMoney.strong + textes.noMoney.rest))
  })

  it('couper « Budget » : « En attente. » jusqu’à la réponse, puis éteint, avec la phrase de l’accès à la banque', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true })
    const { gate, release } = held()
    serveur.use(
      http.put(`${API}/me/push-settings/:world`, async ({ request, params }) => {
        await record(request, `/me/push-settings/${String(params.world)}`)
        await gate
        return HttpResponse.json({ world: params.world, enabled: false, patch: { cards: [] } })
      }),
    )
    const { user } = await show()
    const budget = screen.getByRole('switch', { name: textes.subjects.budget.label })
    expect(screen.queryByText(plain(textes.bankStillWarns))).toBeNull()

    await user.click(budget)
    await user.click(budget)

    await waitFor(() => expect(budget).toHaveAccessibleDescription(/En attente\./))
    expect(budget).toBeChecked()
    release()
    await waitFor(() => expect(budget).not.toBeChecked())
    expect(requests.map(({ method, path, body }) => [method, path, body])).toEqual([['PUT', '/me/push-settings/budget', { enabled: false }]])
    expect(budget).toHaveAccessibleDescription(expect.stringContaining(textes.bankStillWarns))
    expect(within(subjects()).getByText(plain(textes.bankStillWarns))).toBeInTheDocument()
  })

  it('« Annuler » abandonne l’attente et relit les réglages', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true })
    serveur.use(http.put(`${API}/me/push-settings/:world`, () => new Promise<never>(() => {})))
    const { user } = await show()
    const fridge = screen.getByRole('switch', { name: textes.subjects.fridge.label })
    const read = vi.fn<() => void>()
    serveur.events.on('request:start', ({ request }) => {
      if (request.method === 'GET' && new URL(request.url).pathname.endsWith('/me/push-settings')) read()
    })

    await user.click(fridge)
    await user.click(await within(subjects()).findByRole('button', { name: 'Annuler' }))

    await waitFor(() => expect(read).toHaveBeenCalled())
    serveur.events.removeAllListeners()
    expect(fridge).toHaveFocus()
    expect(fridge).not.toHaveAttribute('aria-disabled')
    expect(fridge).toBeChecked()
  })

  it('un réglage refusé par l’API le dit sous son sujet, et l’interrupteur garde son état', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    fakeServer({ known: true })
    serveur.use(http.put(`${API}/me/push-settings/:world`, () => problem(404, 'monde_push_introuvable')))
    const { user } = await show()

    await user.click(screen.getByRole('switch', { name: textes.subjects.week.label }))

    expect(await within(subjects()).findByRole('alert')).not.toBeEmptyDOMElement()
    expect(screen.getByRole('switch', { name: textes.subjects.week.label })).toBeChecked()
  })
})
