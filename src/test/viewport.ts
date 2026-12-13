import type { Window as HappyWindow } from 'happy-dom'

/** Le téléphone des specs (390 × 844), et l'écran du PC sur lequel elles se relisent (1440 × 900). */
export const PHONE = { width: 390, height: 844 }
export const DESKTOP = { width: 1440, height: 900 }

/**
 * Donne sa taille à la fenêtre de happy-dom ; `matchMedia` la suit. happy-dom ne prévient pas les abonnés de `matchMedia` : un écran
 * déjà monté ne change pas de forme, on le monte après.
 */
export function setViewport(size: { width: number; height: number }) {
  ;(window as unknown as HappyWindow).happyDOM.setViewport(size)
}
