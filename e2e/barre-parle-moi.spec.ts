import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { test, expect, expectNoHorizontalScroll } from './garde.ts'
import { attendLeRepos } from './banc.ts'
import { simuleLApi } from './aides/budget-poser.ts'
import { NO_GOALS } from './aides/objectifs.ts'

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
  test(`à ${viewport.width} px, la barre ne couvre jamais le dernier élément de l’écran, ses deux cibles font 44 px, aucune violation axe`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.goto('/budget/poser')
    await expect(page.getByRole('region', { name: 'Logement' })).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)

    const { barTop, contentBottom } = await bottomOfContentAndTopOfBar(page)
    expect(contentBottom).toBeLessThanOrEqual(barTop)
    await expectNoHorizontalScroll(page)
    for (const name of ['Parle-moi, ou écris', 'Parler']) {
      const box = (await page.getByRole('button', { name, exact: true }).boundingBox())!
      expect(Math.min(box.width, box.height), name).toBeGreaterThanOrEqual(44)
    }
    expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  })
}

test('sur un téléphone, au clavier, la barre et le micro viennent après le contenu ; le mode vocal s’ouvre, Échap le ferme et rend le focus au micro', async ({ page, context }) => {
  // Le micro est refusé dans tous les navigateurs du banc : le WebKit du banc, sans périphérique audio, plante à `getUserMedia`.
  // Sur le prototype : WebKit ignore une méthode posée sur `navigator.mediaDevices` lui-même.
  await context.addInitScript(() => {
    MediaDevices.prototype.getUserMedia = () => Promise.reject(new DOMException('Micro refusé', 'NotAllowedError'))
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/budget/poser')
  await expect(page.getByRole('region', { name: 'Logement' })).toBeVisible()
  const bar = page.getByRole('button', { name: 'Parle-moi, ou écris' })
  const microphone = page.getByRole('button', { name: 'Parler', exact: true })
  // Le micro attend, éteint, que la limite de Popote soit lue : la tabulation le sauterait.
  await expect(microphone).toBeEnabled()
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
  const voice = page.getByRole('dialog', { name: 'Mode vocal' })
  await expect(voice).toBeVisible()
  await expect(voice.getByRole('button', { name: 'Écouter' })).toBeFocused()
  await expect(voice.getByRole('status')).toContainText('Je n’ai pas accès au micro.')
  await attendLeRepos(page)
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  await page.keyboard.press('Escape')
  await expect(voice).toBeHidden()
  await expect(microphone).toBeFocused()
})

test('au clavier, « Parle-moi, ou écris » ouvre « Dis-moi » le focus sur « Ta demande » ; Échap le rend à la barre', async ({ page }) => {
  // La barre n'existe que sur un téléphone : le PC a la colonne de Popote à sa place.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/budget/poser')
  await expect(page.getByRole('region', { name: 'Logement' })).toBeVisible()
  const bar = page.getByRole('button', { name: 'Parle-moi, ou écris' })
  await bar.focus()
  await page.keyboard.press('Enter')
  const sheet = page.getByRole('dialog', { name: 'Dis-moi' })
  await expect(sheet).toBeVisible()
  // Le champ se monte avant `showModal()` : son focus de montage ne compte pas, le dialogue le donnerait à la croix.
  await expect(sheet.getByRole('textbox', { name: 'Ta demande' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await expect(bar).toBeFocused()
})

test('la barre n’est pas sur « /bienvenue »', async ({ page }) => {
  await page.route('**/api/v1/me/goals', (route) => route.fulfill({ json: NO_GOALS }))
  await page.goto('/bienvenue')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Parle-moi, ou écris' })).toHaveCount(0)
})
