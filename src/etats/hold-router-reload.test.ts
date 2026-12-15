import { onlineManager } from '@tanstack/react-query'
import { afterEach, describe, expect, it } from 'vitest'
import { holdRouterReloadWhileOffline } from './hold-router-reload'

const MESSAGE = 'Failed to fetch dynamically imported module: https://exemple.test/assets/semaine-abc.js'
const KEY = `tanstack_router_reload:${MESSAGE}`

function importFails(payload: unknown) {
  const event = Object.assign(new Event('vite:preloadError', { cancelable: true }), { payload })
  window.dispatchEvent(event)
  return event
}

holdRouterReloadWhileOffline(window)

afterEach(() => {
  onlineManager.setOnline(true)
  sessionStorage.clear()
})

describe('le rechargement du routeur sur un morceau de code manquant', () => {
  it('est retenu hors ligne : la page reste, l’échec va à l’écran d’erreur de la route', () => {
    onlineManager.setOnline(false)
    const event = importFails(new TypeError(MESSAGE))
    expect(sessionStorage.getItem(KEY)).toBe('1')
    expect(event.defaultPrevented, 'l’échec suit son cours jusqu’au routeur').toBe(false)
  })

  it('reste au routeur en ligne (un déploiement a retiré l’ancien fichier)', () => {
    importFails(new TypeError(MESSAGE))
    expect(sessionStorage.length).toBe(0)
  })

  it('ignore un signal sans erreur', () => {
    onlineManager.setOnline(false)
    importFails(undefined)
    expect(sessionStorage.length).toBe(0)
  })
})
