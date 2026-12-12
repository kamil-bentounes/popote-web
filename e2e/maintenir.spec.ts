import type { Locator, Page, TestInfo } from '@playwright/test'
import { test, expect } from './garde.ts'
import { ouvreLeBanc } from './banc.ts'
import { TEMPS_PAR_TEST, avance, figeLHorloge, installeLHorloge } from './horloge.ts'

test.describe.configure({ timeout: TEMPS_PAR_TEST })

const CAS = '[data-cas="À maintenir 2 s, au repos"]'
const LIBELLE = 'Maintiens pour supprimer'
const ARME = 'Appuie encore pour confirmer'
const REUSSITE = 'Supprimé'

const aTactile = (info: TestInfo): boolean => info.project.name !== 'pc'

/** Le maintien se mesure en secondes de la page : elles ne passent que par `avance`, quelle que soit la charge de la machine. */
async function prepare(page: Page): Promise<{ bouton: Locator; annonce: Locator }> {
  await installeLHorloge(page)
  await ouvreLeBanc(page)
  const bouton = page.locator(`${CAS} button`)
  await bouton.scrollIntoViewIfNeeded()
  await figeLHorloge(page)
  return { bouton, annonce: page.locator(`${CAS} output`) }
}

/** Compte les clics que le navigateur fabrique sur le bouton : ni Entrée ni Espace ne doivent en produire (`preventDefault`, au `keydown` et au `keyup`). */
async function compteLesClics(page: Page): Promise<() => Promise<number>> {
  await page.evaluate((cas) => {
    const compteur = { n: 0 }
    ;(window as unknown as { clicsDuBouton: typeof compteur }).clicsDuBouton = compteur
    document.querySelector(`${cas} button`)!.addEventListener('click', () => (compteur.n += 1), true)
  }, CAS)
  return () => page.evaluate(() => (window as unknown as { clicsDuBouton: { n: number } }).clicsDuBouton.n)
}

async function centre(bouton: Locator): Promise<{ x: number; y: number }> {
  const boite = (await bouton.boundingBox())!
  return { x: boite.x + boite.width / 2, y: boite.y + boite.height / 2 }
}

test.describe('le bouton à maintenir, dans un vrai navigateur', () => {
  test('à la souris, 2 s confirment, avec un voile qui se remplit en ligne droite', async ({ page }, info) => {
    test.skip(aTactile(info), 'la souris est l’entrée du projet pc')
    const { bouton } = await prepare(page)
    const { x, y } = await centre(bouton)
    await page.mouse.move(x, y)
    await page.mouse.down()
    await expect(bouton).toHaveAttribute('data-tenu', '')
    await avance(page, 1000)
    const part = await bouton.evaluate((b) => b.querySelector('.voile')!.getBoundingClientRect().width / b.getBoundingClientRect().width)
    expect(part, 'à mi-course le voile est à peu près à moitié').toBeGreaterThan(0.35)
    expect(part).toBeLessThan(0.65)
    await avance(page, 1100)
    await expect(bouton).toHaveAttribute('data-abouti', '')
    await expect(bouton).toHaveAccessibleName(REUSSITE)
    await page.mouse.up()
    await expect(bouton).toHaveAccessibleName(REUSSITE)
  })

  test('à la souris, relâcher à 1,5 s ne supprime rien : le bouton est armé, puis se désarme au bout de 5 s', async ({ page }, info) => {
    test.skip(aTactile(info), 'la souris est l’entrée du projet pc')
    const { bouton, annonce } = await prepare(page)
    const { x, y } = await centre(bouton)
    await page.mouse.move(x, y)
    await page.mouse.down()
    await expect(bouton).toHaveAttribute('data-tenu', '')
    await avance(page, 1500)
    await page.mouse.up()
    await expect(bouton).toHaveAccessibleName(ARME)
    await expect(annonce).toHaveText(ARME)
    await avance(page, 2200)
    await expect(bouton).not.toHaveAttribute('data-abouti')
    await avance(page, 3000)
    await expect(bouton).toHaveAccessibleName(LIBELLE)
    await expect(annonce).toHaveText('')
  })

  test('à la souris, deux appuis brefs espacés de plus de 0,6 s confirment', async ({ page }, info) => {
    test.skip(aTactile(info), 'la souris est l’entrée du projet pc')
    const { bouton } = await prepare(page)
    await bouton.click()
    await expect(bouton).toHaveAccessibleName(ARME)
    await avance(page, 700)
    await bouton.click()
    await expect(bouton).toHaveAccessibleName(REUSSITE)
  })

  test('à la souris, sortir du bouton en tenant annule', async ({ page }, info) => {
    test.skip(aTactile(info), 'la souris est l’entrée du projet pc')
    const { bouton, annonce } = await prepare(page)
    const { x, y } = await centre(bouton)
    await page.mouse.move(x, y)
    await page.mouse.down()
    await expect(bouton).toHaveAttribute('data-tenu', '')
    await avance(page, 500)
    await page.mouse.move(x, y - 200)
    await expect(annonce).toHaveText("Relâché : rien n'a été fait")
    await avance(page, 2000)
    await expect(bouton).toHaveAccessibleName(LIBELLE)
    await page.mouse.up()
  })

  for (const [nom, touche] of [['Espace', 'Space'], ['Entrée', 'Enter']] as const) {
    test(`au clavier, ${nom} tenue 2 s confirme, sans produire de clic`, async ({ page }) => {
      const { bouton } = await prepare(page)
      const clics = await compteLesClics(page)
      await bouton.focus()
      await page.keyboard.down(touche)
      await expect(bouton).toHaveAttribute('data-tenu', '')
      await avance(page, 2100)
      await expect(bouton).toHaveAttribute('data-abouti', '')
      await page.keyboard.up(touche)
      await expect(bouton).toHaveAccessibleName(REUSSITE)
      expect(await clics(), 'ni au keydown ni au keyup').toBe(0)
    })

    test(`au clavier, ${nom} brève arme sans produire de clic, une seconde confirme`, async ({ page }) => {
      const { bouton, annonce } = await prepare(page)
      const clics = await compteLesClics(page)
      await bouton.focus()
      await page.keyboard.press(touche)
      await expect(bouton).toHaveAccessibleName(ARME)
      await expect(annonce).toHaveText(ARME)
      await avance(page, 700)
      await page.keyboard.press(touche)
      await expect(bouton).toHaveAccessibleName(REUSSITE)
      expect(await clics(), 'ni Entrée (au keydown) ni Espace (au keyup) ne fabriquent de clic').toBe(0)
    })
  }

  test('au clavier, Échap annule le maintien', async ({ page }) => {
    const { bouton, annonce } = await prepare(page)
    await bouton.focus()
    await page.keyboard.down('Space')
    await expect(bouton).toHaveAttribute('data-tenu', '')
    await avance(page, 500)
    await page.keyboard.press('Escape')
    await expect(annonce).toHaveText("Relâché : rien n'a été fait")
    await avance(page, 2000)
    await expect(bouton).toHaveAccessibleName(LIBELLE)
    await page.keyboard.up('Space')
    await expect(bouton).toHaveAccessibleName(LIBELLE)
  })

  test('au toucher, deux appuis brefs espacés de plus de 0,6 s confirment (WebKit comme Chromium)', async ({ page }, info) => {
    test.skip(!aTactile(info), 'le toucher est l’entrée des projets telephone et iphone')
    const { bouton, annonce } = await prepare(page)
    const { x, y } = await centre(bouton)
    await page.touchscreen.tap(x, y)
    await expect(bouton).toHaveAccessibleName(ARME)
    await expect(annonce).toHaveText(ARME)
    await avance(page, 700)
    await page.touchscreen.tap(x, y)
    await expect(bouton).toHaveAccessibleName(REUSSITE)
  })

  test('au toucher, un maintien de 2 s confirme, relâché à 1,5 s il arme (Chromium : événements tactiles réels)', async ({ page, context, browserName }, info) => {
    test.skip(!aTactile(info) || browserName !== 'chromium', 'WebKit n’expose pas de toucher prolongé à Playwright : il n’a que `tap`, joué ci-dessus')
    const { bouton } = await prepare(page)
    const { x, y } = await centre(bouton)
    const session = await context.newCDPSession(page)
    const touche = (type: 'touchStart' | 'touchEnd') =>
      session.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchStart' ? [{ x, y }] : [] })
    await touche('touchStart')
    await expect(bouton).toHaveAttribute('data-tenu', '')
    await avance(page, 2100)
    await expect(bouton).toHaveAttribute('data-abouti', '')
    await touche('touchEnd')
    await expect(bouton).toHaveAccessibleName(REUSSITE)
    // Un maintien relâché trop tôt arme sans rien supprimer.
    await touche('touchStart')
    await avance(page, 1500)
    await touche('touchEnd')
    await expect(bouton).toHaveAccessibleName(ARME)
  })

  test('un appui long ne fait pas surgir le menu contextuel du navigateur', async ({ page }) => {
    const { bouton } = await prepare(page)
    const refuse = await bouton.evaluate((b) => {
      const evenement = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
      b.dispatchEvent(evenement)
      return evenement.defaultPrevented
    })
    expect(refuse).toBe(true)
  })

  test('en mouvement réduit, le maintien se fait de même et le voile se remplit encore', async ({ page }, info) => {
    test.skip(aTactile(info), 'la souris est l’entrée du projet pc')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const { bouton } = await prepare(page)
    await bouton.focus()
    await page.keyboard.down('Space')
    await expect(bouton).toHaveAttribute('data-tenu', '')
    await avance(page, 1000)
    const part = await bouton.evaluate((b) => b.querySelector('.voile')!.getBoundingClientRect().width / b.getBoundingClientRect().width)
    expect(part).toBeGreaterThan(0.2)
    expect(part).toBeLessThan(0.8)
    await avance(page, 1100)
    await expect(bouton).toHaveAttribute('data-abouti', '')
    await page.keyboard.up('Space')
  })

  test('un bouton sans preuve d’identité reste focalisable et ne fait rien', async ({ page }) => {
    await installeLHorloge(page)
    await ouvreLeBanc(page)
    await figeLHorloge(page)
    const bouton = page.locator('[data-cas="À maintenir : sans preuve d’identité"] button')
    await bouton.focus()
    await expect(bouton).toBeFocused()
    await expect(bouton).toHaveAccessibleName("Confirme ton identité d'abord")
    await page.keyboard.down('Space')
    await avance(page, 2300)
    await page.keyboard.up('Space')
    await expect(bouton).not.toHaveAttribute('data-abouti')
  })
})
