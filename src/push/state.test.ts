import { describe, expect, it } from 'vitest'
import type { Platform } from './platform'
import { notificationState, type StateInputs } from './state'

// La clé publique d'exemple de la RFC 8292 (§ 3.2, paramètre `k`)
const SERVER_KEY = 'BA1Hxzyi1RUM1b5wjxsn7nGxAszw2u61m164i3MrAIxHF6YK5h4SDYic-dRuU_RCPCfA5aq9ojSwk5Y2EmClBPs'
const keyBytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)).buffer
const OTHER_KEY = SERVER_KEY.replace(/^BA1H/, 'BB1H')

const ANDROID: Platform = { ios: false, installed: false, supported: true }
const IPHONE_TAB: Platform = { ios: true, installed: false, supported: false }
const IPHONE_HOME: Platform = { ios: true, installed: true, supported: true }
const OLD_BROWSER: Platform = { ios: false, installed: false, supported: false }

const inputs = (overrides: Partial<StateInputs>): StateInputs => ({
  platform: ANDROID,
  permission: 'granted',
  config: { enabled: true, public_key: SERVER_KEY },
  browserSubscription: { options: { applicationServerKey: keyBytes(SERVER_KEY) } },
  serverSubscriptions: [{ current: true }],
  ...overrides,
})

describe('notificationState', () => {
  it.each([
    ['iPhone dans un onglet, même sans PushManager', { platform: IPHONE_TAB, permission: 'default' as const }, 'install-first'],
    ['iPhone dans un onglet, même si le serveur coupe le push', { platform: IPHONE_TAB, config: { enabled: false, public_key: null } }, 'install-first'],
    ['navigateur sans push hors iOS', { platform: OLD_BROWSER }, 'unsupported'],
    ['push coupé côté serveur', { config: { enabled: false, public_key: null } }, 'unavailable'],
    ['push sans clé publique', { config: { enabled: true, public_key: null } }, 'unavailable'],
    ['iPhone à l’écran d’accueil, pas encore demandé', { platform: IPHONE_HOME, permission: 'default' as const, browserSubscription: null, serverSubscriptions: [] }, 'ask'],
    ['Chrome Android, pas encore demandé', { permission: 'default' as const, browserSubscription: null, serverSubscriptions: [] }, 'ask'],
    ['refusé sur iPhone', { platform: IPHONE_HOME, permission: 'denied' as const }, 'denied'],
    ['refusé ailleurs', { permission: 'denied' as const }, 'denied'],
    ['accordé, abonné ici et connu du serveur', {}, 'active-here'],
    ['iPhone installé, abonné et connu', { platform: IPHONE_HOME }, 'active-here'],
    ['accordé sans abonnement du navigateur', { browserSubscription: null }, 'repair'],
    ['accordé, mais le serveur ne connaît pas cet appareil', { serverSubscriptions: [{ current: false }] }, 'repair'],
    ['accordé, aucun abonnement côté serveur', { serverSubscriptions: [] }, 'repair'],
    ['accordé, mais la clé du serveur a tourné', { browserSubscription: { options: { applicationServerKey: keyBytes(OTHER_KEY) } } }, 'repair'],
    ['accordé, abonnement sans clé', { browserSubscription: { options: { applicationServerKey: null } } }, 'repair'],
  ])('%s', (_case, overrides, expected) => {
    expect(notificationState(inputs(overrides))).toBe(expected)
  })
})
