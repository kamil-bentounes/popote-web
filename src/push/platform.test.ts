import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { platform, readPermission, readPlatform, usePermission, type PlatformSignals } from './platform'

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1'
const IPAD_AS_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15'
const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36'
const FIREFOX = 'Mozilla/5.0 (X11; Linux x86_64; rv:125.0) Gecko/20100101 Firefox/125.0'

const signals = (overrides: Partial<PlatformSignals>): PlatformSignals => ({
  userAgent: ANDROID_CHROME,
  platform: 'Linux armv81',
  maxTouchPoints: 5,
  standalone: false,
  displayModeStandalone: false,
  hasServiceWorker: true,
  hasPushManager: true,
  hasNotification: true,
  ...overrides,
})

describe('platform', () => {
  it.each([
    ['iPhone Safari dans un onglet', { userAgent: IPHONE_SAFARI, platform: 'iPhone', hasPushManager: false }, { ios: true, installed: false, supported: false }],
    ['iPhone à l’écran d’accueil', { userAgent: IPHONE_SAFARI, platform: 'iPhone', standalone: true }, { ios: true, installed: true, supported: true }],
    ['iPad qui se présente comme un Mac', { userAgent: IPAD_AS_MAC, platform: 'MacIntel', maxTouchPoints: 5 }, { ios: true, installed: false, supported: true }],
    ['Safari sur un vrai Mac', { userAgent: IPAD_AS_MAC, platform: 'MacIntel', maxTouchPoints: 0 }, { ios: false, installed: false, supported: true }],
    ['Chrome Android installé', { displayModeStandalone: true }, { ios: false, installed: true, supported: true }],
    ['Firefox de bureau', { userAgent: FIREFOX, platform: 'Linux x86_64', maxTouchPoints: 0 }, { ios: false, installed: false, supported: true }],
    ['navigateur sans PushManager', { userAgent: FIREFOX, hasPushManager: false }, { ios: false, installed: false, supported: false }],
    ['navigateur sans service worker', { hasServiceWorker: false }, { ios: false, installed: false, supported: false }],
    ['navigateur sans Notification', { hasNotification: false }, { ios: false, installed: false, supported: false }],
  ])('%s', (_case, overrides, expected) => {
    expect(platform(signals(overrides))).toEqual(expected)
  })
})

describe('readPlatform', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('lit les signaux du navigateur, dont l’écran d’accueil d’iOS', () => {
    vi.stubGlobal('navigator', { userAgent: IPHONE_SAFARI, platform: 'iPhone', maxTouchPoints: 5, standalone: true })
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(display-mode: browser)' }))

    expect(readPlatform()).toEqual({ ios: true, installed: true, supported: false })
  })

  it('lit le mode d’affichage installé et la prise en charge du push', () => {
    vi.stubGlobal('navigator', { userAgent: ANDROID_CHROME, platform: 'Linux armv81', maxTouchPoints: 5, serviceWorker: {} })
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(display-mode: standalone)' }))
    vi.stubGlobal('PushManager', class {})
    vi.stubGlobal('Notification', class {})

    expect(readPlatform()).toEqual({ ios: false, installed: true, supported: true })
  })
})

describe('readPermission', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('lit la permission du navigateur', () => {
    vi.stubGlobal('Notification', { permission: 'denied' })

    expect(readPermission()).toBe('denied')
  })

  it('sans API Notification (Safari d’iPhone dans un onglet), ne lève pas : rien n’a été demandé', () => {
    expect('Notification' in globalThis).toBe(false)

    expect(readPermission()).toBe('default')
  })
})

describe('usePermission', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('relit la permission au retour sur la page : elle a pu changer dans les réglages, qui ne préviennent pas', () => {
    const notification = { permission: 'denied' as NotificationPermission }
    vi.stubGlobal('Notification', notification)
    const { result } = renderHook(() => usePermission())
    expect(result.current).toBe('denied')

    notification.permission = 'granted'
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })

    expect(result.current).toBe('granted')
  })
})
