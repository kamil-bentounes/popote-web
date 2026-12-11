import { useSyncExternalStore } from 'react'

export interface PlatformSignals {
  userAgent: string
  platform: string
  maxTouchPoints: number
  /** `navigator.standalone` : iOS seul dit ainsi qu'il tourne depuis l'écran d'accueil */
  standalone: boolean
  displayModeStandalone: boolean
  hasServiceWorker: boolean
  hasPushManager: boolean
  hasNotification: boolean
}

export interface Platform {
  ios: boolean
  installed: boolean
  supported: boolean
}

const IOS_DEVICE = /\b(?:iPhone|iPad|iPod)\b/

export function platform(signals: PlatformSignals): Platform {
  return {
    // Depuis iPadOS 13, Safari se présente comme un Mac ; seul l'écran tactile le trahit
    ios: IOS_DEVICE.test(signals.userAgent) || (signals.platform === 'MacIntel' && signals.maxTouchPoints > 1),
    installed: signals.standalone || signals.displayModeStandalone,
    supported: signals.hasServiceWorker && signals.hasPushManager && signals.hasNotification,
  }
}

export function readPlatform(): Platform {
  return platform({
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
    standalone: 'standalone' in navigator && navigator.standalone === true,
    displayModeStandalone: matchMedia('(display-mode: standalone)').matches,
    hasServiceWorker: 'serviceWorker' in navigator,
    hasPushManager: 'PushManager' in globalThis,
    hasNotification: 'Notification' in globalThis,
  })
}

/** `default` là où l'API Notification manque : l'état le classe alors d'après la plateforme, avant de regarder la permission. */
export function readPermission(): NotificationPermission {
  return 'Notification' in globalThis ? Notification.permission : 'default'
}

function onReturn(change: () => void): () => void {
  document.addEventListener('visibilitychange', change)
  return () => document.removeEventListener('visibilitychange', change)
}

/**
 * La permission, relue à chaque rendu et au retour sur la page : `Notification` n'a pas d'événement de changement, et
 * `permissions.query` n'en émet pas partout ; c'est au retour des réglages que la personne a pu l'accorder.
 */
export function usePermission(): NotificationPermission {
  return useSyncExternalStore(onReturn, readPermission)
}
