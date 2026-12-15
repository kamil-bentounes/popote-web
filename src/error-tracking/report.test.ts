import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { createTracker, Tracker } from './tracker'

const createTrackerSpy = vi.hoisted(() => vi.fn<typeof createTracker>())
vi.mock('./tracker', () => ({ createTracker: createTrackerSpy }))

// A made-up key and made-up numbers: never the real project's.
const DSN = 'https://0123456789abcdef0123456789abcdef@o1.ingest.de.sentry.io/2'
const SETTINGS_URL = 'http://localhost:3000/suivi-des-erreurs.json'
const VERSION_URL = 'http://localhost:3000/version.json'
const REFERENCE = '0123456789abcdef0123456789abcdef'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterAll(() => server.close())

let settingsRequests = 0
const send = vi.fn<Tracker['send']>()

function serve(settings: () => Response = () => HttpResponse.json({ dsn: DSN, environment: 'essai' })) {
  server.use(
    http.get(SETTINGS_URL, () => {
      settingsRequests += 1
      return settings()
    }),
    http.get(VERSION_URL, () => HttpResponse.json({ version: '2026.12.14-b24b2d1' })),
  )
}

/**
 * The module as a new page loads it: its state (the loaded tracker, the in-memory counter) starts empty. The error classes come from the
 * same load, or `instanceof` would not know them.
 */
async function freshPage() {
  vi.resetModules()
  return { ...(await import('./report')), ...(await import('../api/erreurs')) }
}

/** An error thrown at its own line, as distinct errors are. */
function errorAt(line: number, name = 'TypeError') {
  const error = new Error('x')
  error.name = name
  error.stack = `${name}: x\n    at f (http://localhost:3000/assets/index-a.js:${line}:1)`
  return error
}

beforeEach(() => {
  settingsRequests = 0
  send.mockReset()
  createTrackerSpy.mockReset().mockReturnValue({ send })
  sessionStorage.clear()
})

afterEach(() => {
  server.resetHandlers()
  vi.restoreAllMocks()
})

describe('le signalement des erreurs du navigateur', () => {
  it('sans DSN (204), rien n’est chargé ni envoyé', async () => {
    serve(() => new HttpResponse(null, { status: 204 }))
    const { trackError } = await freshPage()

    trackError(errorAt(1), { mechanism: 'error-screen' })

    await vi.waitFor(() => expect(settingsRequests).toBe(1))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(createTrackerSpy).not.toHaveBeenCalled()
  })

  it.each([
    ['un DSN hors de l’Union européenne', () => HttpResponse.json({ dsn: DSN.replace('.de.', '.us.'), environment: 'essai' })],
    ['un environnement inconnu', () => HttpResponse.json({ dsn: DSN, environment: 'production' })],
    ['une page HTML (le serveur de développement)', () => new HttpResponse('<html>', { headers: { 'Content-Type': 'text/html' } })],
    ['une erreur du relais', () => new HttpResponse(null, { status: 500 })],
  ])('avec %s, rien n’est chargé ni envoyé', async (_cas, settings) => {
    serve(settings)
    const { trackError } = await freshPage()

    trackError(errorAt(1), { mechanism: 'error-screen' })

    await vi.waitFor(() => expect(settingsRequests).toBe(1))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(createTrackerSpy).not.toHaveBeenCalled()
  })

  it('la première erreur charge le suivi et l’envoie, avec la version, l’environnement, la route de l’écran et la référence', async () => {
    serve()
    const { trackError, startErrorTracking, ErreurApi } = await freshPage()
    startErrorTracking(window, () => '/recettes/$recipeId')
    const error = new ErreurApi({ status: 500, title: 'x', instance: REFERENCE })

    trackError(error, { mechanism: 'error-screen', reference: REFERENCE })

    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1))
    expect(createTrackerSpy).toHaveBeenCalledWith({ dsn: DSN, environment: 'essai', release: '2026.12.14-b24b2d1', origin: 'http://localhost:3000' })
    expect(send).toHaveBeenCalledWith(error, { route: '/recettes/$recipeId', reference: REFERENCE, mechanism: 'error-screen' })
  })

  it('la configuration n’est lue qu’une fois par page', async () => {
    serve()
    const { trackError } = await freshPage()

    trackError(errorAt(1), { mechanism: 'error-screen' })
    trackError(errorAt(2), { mechanism: 'error-screen' })

    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2))
    expect(settingsRequests).toBe(1)
    expect(createTrackerSpy).toHaveBeenCalledTimes(1)
  })

  type Page = Awaited<ReturnType<typeof freshPage>>
  it.each<[string, (page: Page) => unknown]>([
    ['un refus de l’API (4xx)', ({ ErreurApi }) => new ErreurApi({ status: 404, title: 'x' })],
    ['une limite de débit', ({ TropDeDemandes }) => new TropDeDemandes({ status: 429, title: 'x', retryApresS: 10 })],
    ['un refus voulu de l’API (503)', ({ ErreurApi }) => new ErreurApi({ status: 503, title: 'x', code: 'service_indisponible' })],
    ['une coupure du réseau', ({ ErreurReseau }) => new ErreurReseau('coupure', { cause: new TypeError('Failed to fetch') })],
    ['un morceau de code introuvable', () => new TypeError('Failed to fetch dynamically imported module: /assets/a.js')],
    ['une requête annulée', () => new DOMException('aborted', 'AbortError')],
    ['une valeur qui n’est pas une erreur', () => 'Sam a payé 12 €'],
  ])('%s n’est pas un défaut de l’appli : rien n’est lu ni envoyé', async (_cas, error) => {
    serve()
    const page = await freshPage()

    page.trackError(error(page), { mechanism: 'error-screen' })

    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(settingsRequests).toBe(0)
  })

  it('la même erreur n’est envoyée qu’une fois par page ; après un rechargement, elle compte de nouveau dans le plafond', async () => {
    serve()
    let { trackError } = await freshPage()
    trackError(errorAt(1), { mechanism: 'onerror' })
    trackError(errorAt(1), { mechanism: 'onerror' })
    trackError(errorAt(2), { mechanism: 'onerror' })
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2))

    ;({ trackError } = await freshPage())
    trackError(errorAt(1), { mechanism: 'onerror' })

    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(3))
    expect(send.mock.calls.map(([error]) => (error as Error).stack)).toEqual([errorAt(1).stack, errorAt(2).stack, errorAt(1).stack])
  })

  it('une panne de la passerelle (502, 504) n’est envoyée qu’une fois par session et par route, rechargements compris', async () => {
    serve()
    let route = '/invitation'
    let page = await freshPage()
    page.startErrorTracking(new EventTarget() as Window, () => route)
    page.trackError(new page.ErreurApi({ status: 502, title: 'x' }), { mechanism: 'error-screen' })
    page.trackError(new page.ErreurApi({ status: 504, title: 'x' }), { mechanism: 'error-screen' })
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1))

    page = await freshPage()
    page.startErrorTracking(new EventTarget() as Window, () => route)
    page.trackError(new page.ErreurApi({ status: 502, title: 'x' }), { mechanism: 'error-screen' })
    route = '/recettes/$recipeId'
    page.trackError(new page.ErreurApi({ status: 504, title: 'x' }), { mechanism: 'error-screen' })

    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(send.mock.calls.map(([error, report]) => [(error as InstanceType<typeof page.ErreurApi>).status, report.route])).toEqual([
      [502, '/invitation'],
      [504, '/recettes/$recipeId'],
    ])
    expect(Object.entries(sessionStorage)).toEqual(
      expect.arrayContaining([['popote.pannes-de-passerelle-signalees', JSON.stringify(['/invitation', '/recettes/$recipeId'])]]),
    )
  })

  it('sans stockage de session, une panne de la passerelle n’est envoyée qu’une fois par route dans la page', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    serve()
    const { trackError, startErrorTracking, ErreurApi } = await freshPage()
    startErrorTracking(new EventTarget() as Window, () => '/invitation')

    trackError(new ErreurApi({ status: 502, title: 'x' }), { mechanism: 'error-screen' })
    trackError(new ErreurApi({ status: 502, title: 'x' }), { mechanism: 'onunhandledrejection' })

    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('au plus cinq erreurs par session, même après un rechargement', async () => {
    serve()
    let { trackError } = await freshPage()
    for (const line of [1, 2, 3]) trackError(errorAt(line), { mechanism: 'onerror' })

    ;({ trackError } = await freshPage())
    for (const line of [4, 5, 6, 7]) trackError(errorAt(line), { mechanism: 'onerror' })

    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(5))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(send).toHaveBeenCalledTimes(5)
  })

  it('sans stockage de session (navigation privée stricte), le plafond tient en mémoire', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    serve()
    const { trackError } = await freshPage()

    for (const line of [1, 1, 2, 3, 4, 5, 6]) trackError(errorAt(line), { mechanism: 'onerror' })

    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(5))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(send).toHaveBeenCalledTimes(5)
  })

  it('le stockage de session ne garde qu’un compteur, rien de l’erreur', async () => {
    serve()
    const { trackError } = await freshPage()
    const error = new Error('Sam a payé 12 €')
    error.name = 'SamAPaye'
    error.stack = 'SamAPaye: Sam a payé 12 €\n    at f (http://localhost:3000/assets/index-a.js?jeton=secret#Sam:3:7)'

    trackError(error, { mechanism: 'onerror' })
    trackError(errorAt(1), { mechanism: 'onerror' })

    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2))
    expect(Object.entries(sessionStorage)).toEqual([['popote.erreurs-signalees', '2']])
  })

  it('écoute les erreurs non rattrapées et les promesses rejetées de la fenêtre', async () => {
    serve()
    const { startErrorTracking } = await freshPage()
    const target = new EventTarget() as Window
    startErrorTracking(target, () => '/')
    const thrown = errorAt(1)
    const rejected = errorAt(2)

    target.dispatchEvent(Object.assign(new Event('error'), { error: thrown }))
    target.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: rejected }))

    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2))
    expect(send).toHaveBeenCalledWith(thrown, { route: '/', mechanism: 'onerror' })
    expect(send).toHaveBeenCalledWith(rejected, { route: '/', mechanism: 'onunhandledrejection' })
  })

  it('ne lève jamais, même quand l’erreur, la route ou le suivi lèvent', async () => {
    serve()
    createTrackerSpy.mockImplementation(() => {
      throw new Error('chargement impossible')
    })
    const rejections = vi.fn<(reason: unknown) => void>()
    process.on('unhandledRejection', rejections)
    const { trackError, startErrorTracking } = await freshPage()
    startErrorTracking(new EventTarget() as Window, () => {
      throw new Error('routeur absent')
    })
    const hostile = new Error('x')
    Object.defineProperty(hostile, 'name', {
      get() {
        throw new Error('piège')
      },
    })

    expect(() => trackError(hostile, { mechanism: 'error-screen' })).not.toThrow()
    expect(() => trackError(errorAt(1), { mechanism: 'error-screen' })).not.toThrow()

    await vi.waitFor(() => expect(createTrackerSpy).toHaveBeenCalledTimes(1))
    await new Promise((resolve) => setTimeout(resolve, 20))
    process.off('unhandledRejection', rejections)
    expect(rejections).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })
})
