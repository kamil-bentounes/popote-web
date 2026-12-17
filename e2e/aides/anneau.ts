import type { Locator } from '@playwright/test'
import { expect } from '../garde.ts'

/**
 * L'anneau de focus que Chromium dessine sur l'élément atteint au clavier : c'est le clavier, et non `focus()` seul, qui allume
 * `:focus-visible`. Le trait se lit sur l'élément même ; le halo jaune, s'il y en a un, dans son `box-shadow`.
 */
export async function anneauAuClavier(element: Locator) {
  await element.focus()
  await element.page().keyboard.press('Shift+Tab')
  await element.page().keyboard.press('Tab')
  await expect(element).toBeFocused()
  return element.evaluate((cible) => {
    const style = getComputedStyle(cible)
    return { trait: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`, halo: style.boxShadow }
  })
}

/** Le trait d'encre de 4 px (`--color-encre`) que tout le système pose au focus. */
export const TRAIT_D_ENCRE = 'solid 4px rgb(42, 26, 74)'
/** Le halo jaune (`--color-jaune`) de 11 px qui cerne ce trait. */
export const HALO_JAUNE = 'rgb(255, 198, 46) 0px 0px 0px 11px'
