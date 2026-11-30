import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { test, expect } from './garde.ts'
import { ouvreLeBanc } from './banc.ts'

const SECTION = '[data-section="Feuille"]'
const OUVRIR = `${SECTION} button:has-text("Ouvrir la feuille")`
const FEUILLE = 'dialog.feuille'

/** Où est la feuille à cet instant : son bord haut dans la fenêtre, et si le dialogue est ouvert (ou absent). */
const position = (page: Page) =>
  page.evaluate((selecteur) => {
    const feuille = document.querySelector<HTMLDialogElement>(selecteur)!
    return { haut: feuille.getBoundingClientRect().top, bas: feuille.getBoundingClientRect().bottom, hauteurFenetre: innerHeight, ouvert: feuille.open }
  }, FEUILLE)

/** Relève, image par image, le bord haut de la feuille et si le dialogue est ouvert, jusqu'à `duree` ms (un navigateur chargé peut commencer tard). */
function releve(page: Page, duree: number) {
  return page.evaluate(
    ({ selecteur, duree: ms }) =>
      new Promise<Array<{ haut: number; ouvert: boolean }>>((fini) => {
        const images: Array<{ haut: number; ouvert: boolean }> = []
        const fin = performance.now() + ms
        const lit = () => {
          const feuille = document.querySelector<HTMLDialogElement>(selecteur)!
          images.push({ haut: feuille.getBoundingClientRect().top, ouvert: feuille.open })
          if (performance.now() < fin) requestAnimationFrame(lit)
          else fini(images)
        }
        requestAnimationFrame(lit)
      }),
    { selecteur: FEUILLE, duree },
  )
}

test.beforeEach(async ({ page }) => {
  await ouvreLeBanc(page)
  await page.locator(SECTION).scrollIntoViewIfNeeded()
})

test('la feuille monte du bas : elle part sous la fenêtre, passe par des positions intermédiaires et se pose contre le bas', async ({ page }, info) => {
  const images = releve(page, 900)
  await page.locator(OUVRIR).click()
  const vues = (await images).filter((i) => i.ouvert)
  const { hauteurFenetre } = await position(page)
  // WebKit (CI) rend la première image du dialogue ouvert quand le glissement est fini à 99 % : le relevé image par image n'y voit pas le départ.
  // Le glissement n'est donc prouvé que dans Chromium ; WebKit prouve la place où la feuille se pose.
  if (info.project.name !== 'iphone') {
    // La première image relevée peut venir après le début du glissement (navigateur chargé) : elle est en tout cas bien plus bas que la feuille posée.
    expect(vues[0]!.haut, 'elle part bien plus bas que sa place').toBeGreaterThan(vues.at(-1)!.haut + 100)
    expect(vues.some((i) => i.haut > vues.at(-1)!.haut + 20 && i.haut < hauteurFenetre - 20), 'elle passe par des positions intermédiaires').toBe(true)
  }
  const posee = await position(page)
  expect(posee.bas, 'posée contre le bas de la fenêtre').toBeCloseTo(posee.hauteurFenetre, 0)
})

test('Tab boucle dans la feuille, jamais derrière : la page est inerte', async ({ page }) => {
  await page.locator(OUVRIR).click()
  // Au bout du dialogue le navigateur passe la main à son interface (le document n'a alors plus d'élément actif : `body`) puis revient dedans : jamais à la page.
  const dedans = () => page.evaluate((s) => document.querySelector(s)!.contains(document.activeElement) || document.activeElement === document.body, FEUILLE)
  const revenu: boolean[] = []
  for (let appui = 0; appui < 8; appui++) {
    await page.keyboard.press('Tab')
    expect(await dedans(), `appui ${appui + 1}`).toBe(true)
    revenu.push(await page.evaluate((s) => document.querySelector(s)!.contains(document.activeElement), FEUILLE))
  }
  expect(revenu.filter(Boolean).length, 'le focus revient dans la feuille après chaque tour').toBeGreaterThanOrEqual(5)
  for (let appui = 0; appui < 4; appui++) {
    await page.keyboard.press('Shift+Tab')
    expect(await dedans(), `retour ${appui + 1}`).toBe(true)
  }
  // Un clic dans la page derrière tombe sur la feuille ou son fond, jamais sur un contrôle de la page.
  const sous = await page.evaluate(() => document.elementFromPoint(5, 5)?.tagName)
  expect(sous).toBe('DIALOG')
})

test('Échap redescend la feuille avant de la fermer, et le focus revient au bouton qui l’a ouverte', async ({ page }) => {
  await page.locator(OUVRIR).click()
  await expect(page.locator(FEUILLE)).toBeVisible()
  await page.waitForTimeout(700)
  const images = releve(page, 1500)
  await page.keyboard.press('Escape')
  const vues = await images
  const ouvertes = vues.filter((i) => i.ouvert)
  expect(ouvertes.length, 'le dialogue reste ouvert pendant la sortie').toBeGreaterThan(5)
  expect(ouvertes.at(-1)!.haut, 'et il a eu le temps de descendre avant de se fermer').toBeGreaterThan(ouvertes[0]!.haut + 100)
  expect(vues.at(-1)!.ouvert).toBe(false)
  await expect(page.locator(OUVRIR)).toBeFocused()
})

test('un clic sur le fond la redescend et la ferme ; un clic dans sa marge intérieure non', async ({ page }) => {
  await page.locator(OUVRIR).click()
  await page.waitForTimeout(700)
  const boite = (await page.locator(FEUILLE).boundingBox())!
  await page.mouse.click(boite.x + boite.width / 2, boite.y + 10)
  await page.waitForTimeout(900)
  expect((await position(page)).ouvert, 'la marge intérieure ne ferme pas').toBe(true)
  await page.mouse.click(5, 5)
  await expect.poll(async () => (await position(page)).ouvert, { timeout: 3000 }).toBe(false)
  await expect(page.locator(OUVRIR)).toBeFocused()
})

test('« Ajouter », qui ferme depuis la page, redescend la feuille avant de la fermer', async ({ page }) => {
  await page.locator(OUVRIR).click()
  await page.waitForTimeout(700)
  await page.locator(`${FEUILLE} button:has-text("Ajouter")`).click()
  expect((await position(page)).ouvert, 'encore ouverte pendant la sortie').toBe(true)
  await expect.poll(async () => (await position(page)).ouvert, { timeout: 3000 }).toBe(false)
})

test('axe ne trouve aucune violation sur la feuille ouverte, contraste compris', async ({ page }) => {
  await page.locator(OUVRIR).click()
  await page.waitForTimeout(700)
  const { violations, passes } = await new AxeBuilder({ page }).include(FEUILLE).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  expect(violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target.join(' ')).join(' ; ')}`)).toEqual([])
  expect(passes.filter((r) => r.id === 'color-contrast').flatMap((r) => r.nodes).length, 'le titre est mesuré').toBeGreaterThanOrEqual(1)
})

test('le fond sous la feuille est le voile du système', async ({ page }) => {
  await page.locator(OUVRIR).click()
  const fond = await page.evaluate((s) => getComputedStyle(document.querySelector(s)!, '::backdrop').backgroundColor, FEUILLE)
  expect(fond).toBe('rgba(42, 26, 74, 0.35)')
})

test.describe('mouvement réduit', () => {
  test.use({ reducedMotion: 'reduce' })

  test('elle se pose et se retire sans glisser : aucune position intermédiaire, fermée sans attendre', async ({ page }) => {
    const images = releve(page, 600)
    await page.locator(OUVRIR).click()
    const vues = (await images).filter((i) => i.ouvert)
    const { hauteurFenetre } = await position(page)
    const posee = vues.at(-1)!.haut
    // Au plus une image entre le départ et l'arrivée (WebKit peut en montrer une) ; un glissement de 500 ms en montrerait trente.
    expect(vues.filter((i) => i.haut > posee + 5 && i.haut < hauteurFenetre - 5).length, 'aucune position intermédiaire').toBeLessThanOrEqual(1)
    await page.keyboard.press('Escape')
    await expect.poll(async () => (await position(page)).ouvert, { timeout: 450 }).toBe(false)
  })
})
