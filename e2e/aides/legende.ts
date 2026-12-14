import { expect, type Locator } from '@playwright/test'

/** La légende d'un groupe encadré se lit sous la bordure de son bloc : WebKit annule son `float` quand le `fieldset` est en flex, et la pose sur la bordure. */
export async function expectLegendInsideItsBlock(group: Locator) {
  const overlap = await group.locator('legend').evaluate((legend) => {
    const block = legend.closest('.bloc')!
    return block.getBoundingClientRect().top + parseFloat(getComputedStyle(block).borderTopWidth) - legend.getBoundingClientRect().top
  })
  expect(overlap, 'la légende chevauche la bordure de son bloc').toBeLessThanOrEqual(0)
}
