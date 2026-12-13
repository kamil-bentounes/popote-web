import { vi } from 'vitest'

/**
 * Une fenêtre dont le test change la largeur. happy-dom évalue `(min-width: …)` sur sa propre largeur mais ne prévient aucun
 * abonné quand elle change : ce `matchMedia` lit les requêtes de largeur sur `width`, et `resize` prévient leurs abonnés. Toute
 * autre requête va à celui de happy-dom. À défaire par `vi.unstubAllGlobals()`.
 */
export function stubWidth(initial: number): (width: number) => void {
  const original = window.matchMedia.bind(window)
  const listeners = new Set<() => void>()
  let width = initial
  vi.stubGlobal('matchMedia', (query: string) => {
    const bound = /^\((min|max)-width: (\d+)px\)$/.exec(query)
    if (bound === null) return original(query)
    const [, side, pixels] = bound
    return {
      media: query,
      get matches() {
        return side === 'min' ? width >= Number(pixels) : width <= Number(pixels)
      },
      addEventListener: (_type: 'change', listener: () => void) => listeners.add(listener),
      removeEventListener: (_type: 'change', listener: () => void) => listeners.delete(listener),
    }
  })
  return (next) => {
    width = next
    listeners.forEach((listener) => listener())
  }
}
