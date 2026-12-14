import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkForNewVersion, keepCheckingForNewVersion, watchTakeover } from './new-version'

/** A service worker container whose controller changes when the test says so. */
function fakeContainer(controller: object | null) {
  const events = new EventTarget()
  const container = {
    controller,
    addEventListener: events.addEventListener.bind(events),
    getRegistration: vi.fn<() => Promise<{ update: () => Promise<unknown> } | undefined>>(),
  }
  const takeOver = (next: object) => {
    container.controller = next
    events.dispatchEvent(new Event('controllerchange'))
  }
  return { container: container as unknown as ServiceWorkerContainer, getRegistration: container.getRegistration, takeOver }
}

describe('watchTakeover', () => {
  it('a new service worker taking over a page that an earlier one controlled: the page runs the previous version', () => {
    const { container, takeOver } = fakeContainer({ version: 1 })
    const takeover = watchTakeover(container)
    const listener = vi.fn<() => void>()
    takeover.subscribe(listener)
    expect(takeover.happened()).toBe(false)
    takeOver({ version: 2 })
    expect(takeover.happened()).toBe(true)
    expect(listener).toHaveBeenCalledOnce()
  })

  it('the first service worker taking over a page loaded without one is the same version: nothing to reload', () => {
    const { container, takeOver } = fakeContainer(null)
    const takeover = watchTakeover(container)
    takeOver({ version: 1 })
    expect(takeover.happened()).toBe(false)
    takeOver({ version: 2 })
    expect(takeover.happened()).toBe(true)
  })

  it('without service worker (refused, private browsing, test environment): never a takeover, and no error', () => {
    const takeover = watchTakeover(undefined)
    expect(takeover.happened()).toBe(false)
    expect(() => takeover.subscribe(() => undefined)()).not.toThrow()
  })
})

describe('checkForNewVersion', () => {
  it('asks the registration for a newer service worker', async () => {
    const { container, getRegistration } = fakeContainer({})
    const update = vi.fn<() => Promise<void>>(() => Promise.resolve())
    getRegistration.mockResolvedValue({ update })
    await checkForNewVersion(container)
    expect(update).toHaveBeenCalledOnce()
  })

  it('offline, refused or without registration: it resolves, the page stays as it is', async () => {
    const { container, getRegistration } = fakeContainer({})
    getRegistration.mockResolvedValueOnce(undefined)
    await expect(checkForNewVersion(container)).resolves.toBeUndefined()
    getRegistration.mockRejectedValueOnce(new DOMException('refusé', 'SecurityError'))
    await expect(checkForNewVersion(container)).resolves.toBeUndefined()
    getRegistration.mockResolvedValueOnce({ update: () => Promise.reject(new TypeError('Failed to fetch')) })
    await expect(checkForNewVersion(container)).resolves.toBeUndefined()
    await expect(checkForNewVersion(undefined)).resolves.toBeUndefined()
  })
})

describe('keepCheckingForNewVersion', () => {
  let visibility: DocumentVisibilityState
  beforeEach(() => {
    vi.useFakeTimers()
    visibility = 'visible'
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('an app kept open asks again when it comes back to the screen, and every hour while it is seen', () => {
    const update = vi.fn<() => Promise<void>>(() => Promise.resolve())
    keepCheckingForNewVersion({ update }, document)
    expect(update).not.toHaveBeenCalled()
    visibility = 'hidden'
    document.dispatchEvent(new Event('visibilitychange'))
    vi.advanceTimersByTime(60 * 60_000)
    expect(update).not.toHaveBeenCalled()
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    expect(update).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(60 * 60_000)
    expect(update).toHaveBeenCalledTimes(2)
  })

  // An unhandled rejection would fail the whole run (Vitest reports it), and reach Sentry in the browser.
  it('a check that fails (offline) is not an error of the page', async () => {
    let failed = false
    const update = vi.fn<() => Promise<void>>(() => Promise.reject(new TypeError('Failed to fetch')).finally(() => (failed = true)))
    keepCheckingForNewVersion({ update }, document)
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(failed).toBe(true))
    expect(update).toHaveBeenCalledOnce()
  })
})
