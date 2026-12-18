import AxeBuilder from '@axe-core/playwright'
import { test, expect, expectNoHorizontalScroll } from './garde.ts'
import { attendLeRepos } from './banc.ts'
import { simuleLApi } from './aides/budget-poser.ts'
import { isClearOfPopote, popoteColumn } from './aides/popote.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ context }) => {
  // Le micro est refusé dans tous les navigateurs du banc : le WebKit du banc, sans périphérique audio, plante à `getUserMedia`.
  await context.addInitScript(() => {
    MediaDevices.prototype.getUserMedia = () => Promise.reject(new DOMException('Micro refusé', 'NotAllowedError'))
  })
  await simuleLApi(context)
  context.on('response', (r) => { if (r.status() >= 400) console.log('XX', r.status(), r.request().method(), r.url()) })
})

test('à 1440 px, Popote est ouverte à droite sur 360 px, sans barre ; le contenu reste à sa gauche ; aucune violation axe', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/budget/poser')
  await expect(page.getByRole('region', { name: 'Logement' })).toBeVisible()
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)

  const column = popoteColumn(page)
  await expect(column.getByRole('heading', { name: 'Parle-moi' })).toBeVisible()
  await expect(column.getByText('Je réponds, et je fais.')).toBeVisible()
  expect(await column.boundingBox()).toEqual({ x: 1080, y: 0, width: 360, height: 900 })
  await expect(page.getByRole('button', { name: 'Parle-moi, ou écris' })).toHaveCount(0)
  for (const control of [column.getByRole('textbox', { name: 'Ta demande' }), column.getByRole('button', { name: 'Parler', exact: true })]) {
    const box = (await control.boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
  }
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  const content = await page.locator('#contenu .bloc').evaluateAll((blocks) => blocks.map((block) => block.getBoundingClientRect().toJSON() as DOMRect))
  expect(content.length).toBeGreaterThan(0)
  for (const box of content) expect(await isClearOfPopote(page, box)).toBe(true)
  await expectNoHorizontalScroll(page)
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
})

test('à 899 px, la barre ; à 900 px, la colonne', async ({ page }) => {
  await page.setViewportSize({ width: 899, height: 800 })
  await page.goto('/budget/poser')
  await expect(page.getByRole('button', { name: 'Parle-moi, ou écris' })).toBeVisible()
  await expect(popoteColumn(page)).toHaveCount(0)
  await page.setViewportSize({ width: 900, height: 800 })
  await expect(popoteColumn(page)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Parle-moi, ou écris' })).toHaveCount(0)
})

test('le mode vocal occupe la colonne ; Échap le ferme et rend le focus au micro de la colonne ; aucune violation axe', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/budget/poser')
  const microphone = popoteColumn(page).getByRole('button', { name: 'Parler', exact: true })
  // Le micro attend, éteint, que la limite de Popote soit lue.
  await expect(microphone).toBeEnabled()
  await microphone.focus()
  await page.keyboard.press('Enter')
  const voice = page.getByRole('dialog', { name: 'Mode vocal' })
  await expect(voice).toBeVisible()
  await expect(voice.getByRole('status')).toContainText('Je n’ai pas accès au micro.')
  await attendLeRepos(page)
  expect(await voice.boundingBox()).toEqual({ x: 1080, y: 0, width: 360, height: 900 })
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  await page.keyboard.press('Escape')
  await expect(voice).toBeHidden()
  await expect(microphone).toBeFocused()
})

test('quand la largeur passe le seuil, le focus suit : du champ de la colonne à la barre, et retour', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/budget/poser')
  const field = popoteColumn(page).getByRole('textbox', { name: 'Ta demande' })
  await field.focus()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole('button', { name: 'Parle-moi, ou écris' })).toBeFocused()
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(field).toBeFocused()
})
