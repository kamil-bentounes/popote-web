import { test, expect } from './garde.ts'
import { ouvreLeBanc } from './banc.ts'
import { screenshotWholePage, settle } from './parcours/journey.ts'

test('la capture de toute la page garde la largeur de la fenêtre : un écran qui change avec elle ne bouge pas', async ({ page, browserName }, info) => {
  test.skip(browserName === 'webkit', 'les parcours ne capturent pas sous WebKit (capturesOf)')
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

test('la page n’est posée qu’une fois la feuille ouverte arrivée à sa place', async ({ page }) => {
  await ouvreLeBanc(page)
  await page.evaluate(() => {
    const sheet = document.createElement('dialog')
    sheet.textContent = 'Une feuille'
    sheet.style.transform = 'translateY(105%)'
    document.body.append(sheet)
    sheet.showModal()
    setTimeout(() => (sheet.style.transform = 'none'), 300)
  })

  await settle(page)

  expect(await page.locator('dialog[open]').evaluate((sheet) => getComputedStyle(sheet).transform)).toBe('none')
})
