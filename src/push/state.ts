import type { Platform } from './platform'
import { sameKey } from './subscription'

export type NotificationState = 'install-first' | 'unsupported' | 'unavailable' | 'ask' | 'denied' | 'active-here' | 'repair'

export interface StateInputs {
  platform: Platform
  permission: NotificationPermission
  config: { enabled: boolean; public_key: string | null }
  browserSubscription: { options: { applicationServerKey: ArrayBuffer | null } } | null
  serverSubscriptions: readonly { current: boolean }[]
}

export function notificationState({ platform, permission, config, browserSubscription, serverSubscriptions }: StateInputs): NotificationState {
  // Avant tout le reste : dans un onglet, Safari d'iPhone n'a pas de PushManager, et c'est l'installation qui le lui donne
  if (platform.ios && !platform.installed) return 'install-first'
  if (!platform.supported) return 'unsupported'
  if (!config.enabled || config.public_key === null) return 'unavailable'
  if (permission === 'default') return 'ask'
  if (permission === 'denied') return 'denied'
  // Un écart d'adresse n'est pas montré : la réconciliation à l'ouverture le corrige en silence
  const knownHere = serverSubscriptions.some((subscription) => subscription.current)
  return browserSubscription !== null && knownHere && sameKey(browserSubscription, config.public_key) ? 'active-here' : 'repair'
}
