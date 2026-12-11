import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { test, expect } from './garde.ts'
import { attendLeRepos } from './banc.ts'
import { simuleLApi } from './aides/budget-poser.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ context }) => {
  await simuleLApi(context)
})

/** Le haut de la barre, et le bas du dernier élément du contenu une fois l'écran défilé jusqu'en bas. */
async function bottomOfContentAndTopOfBar(page: Page) {
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  const bar = page.getByRole('button', { name: 'Parle-moi, ou écris' }).locator('..')
  const barTop = (await bar.boundingBox())!.y
  const contentBottom = await bar.evaluate((barElement) => {
    // Ce qu'on lit et ce qu'on touche : un texte ou une commande. Les cadres et le décor peuvent, eux, aller jusqu'au bas de l'écran.
    const readable = (element: Element) =>
      element.matches('a[href], button, input, select, textarea, label') || [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== '')
    const content = [...document.querySelectorAll('#contenu *')].filter(
      (element) => !barElement.contains(element) && !element.closest('[aria-hidden="true"]') && element.getClientRects().length > 0 && readable(element),
    )
    return Math.max(...content.map((element) => element.getBoundingClientRect().bottom))
  })
  return { barTop, contentBottom }
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
]) {
  test(`à ${viewport.width} px, la barre ne couvre jamais le dernier élément de l’écran, ses deux cibles font 44 px, aucune violation axe`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport)
    await page.goto('/budget/poser')
    await expect(page.getByRole('region', { name: 'Logement' })).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)

    const { barTop, contentBottom } = await bottomOfContentAndTopOfBar(page)
    expect(contentBottom).toBeLessThanOrEqual(barTop)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'aucun défilement horizontal').toBe(true)
    for (const name of ['Parle-moi, ou écris', 'Parler']) {
      const box = (await page.getByRole('button', { name, exact: true }).boundingBox())!
      expect(Math.min(box.width, box.height), name).toBeGreaterThanOrEqual(44)
    }
    expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
    await page.screenshot({ path: testInfo.outputPath(`barre-${viewport.width}.png`) })
  })
}

test('au clavier, la barre et le micro viennent après le contenu ; « Bientôt » s’ouvre, Échap la ferme et rend le focus au micro', async ({ page }, testInfo) => {
  await page.goto('/budget/poser')
  await expect(page.getByRole('region', { name: 'Logement' })).toBeVisible()
  const bar = page.getByRole('button', { name: 'Parle-moi, ou écris' })
  const microphone = page.getByRole('button', { name: 'Parler', exact: true })
  await bar.focus()
  await page.keyboard.press('Shift+Tab')
  const inContent = await bar.locator('..').evaluate((block) => document.getElementById('contenu')!.contains(document.activeElement) && !block.contains(document.activeElement))
  expect(inContent, 'juste avant la barre, le dernier élément du contenu').toBe(true)
  await page.keyboard.press('Tab')
  await expect(bar).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(microphone).toBeFocused()

  await microphone.focus()
  await page.keyboard.press('Enter')
  const sheet = page.getByRole('dialog', { name: 'Bientôt' })
  await expect(sheet).toBeVisible()
  await attendLeRepos(page)
  await page.screenshot({ path: testInfo.outputPath('bientot.png') })
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await expect(microphone).toBeFocused()
})

test('la barre n’est pas sur « /bienvenue »', async ({ page }) => {
  await page.goto('/bienvenue')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Parle-moi, ou écris' })).toHaveCount(0)
})
