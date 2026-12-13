import { test, expect } from './garde.ts'
import { ouvreLeBanc } from './banc.ts'
import { screenshotWholePage } from './parcours/journey.ts'

test('la capture de toute la page garde la largeur de la fenêtre : un écran qui change avec elle ne bouge pas', async ({ page }, info) => {
  await ouvreLeBanc(page)
  expect(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight), 'la page dépasse la fenêtre').toBe(true)
  await page.evaluate(() => {
    const width = matchMedia(`(width: ${innerWidth}px)`)
    width.addEventListener('change', () => ((window as unknown as { widthChanged: boolean }).widthChanged = true))
  })

  await screenshotWholePage(page, info.outputPath('page.png'))

  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  expect(await page.evaluate(() => (window as unknown as { widthChanged?: boolean }).widthChanged ?? false)).toBe(false)
})
