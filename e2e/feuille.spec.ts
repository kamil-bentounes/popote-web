import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { test, expect } from './garde.ts'
import { ouvreLeBanc } from './banc.ts'
import { avance, figeLHorloge, installeLHorloge } from './horloge.ts'

const SECTION = '[data-section="Feuille"]'
const OUVRIR = `${SECTION} button:has-text("Ouvrir la feuille")`
const FEUILLE = 'dialog.feuille'
/** La durée du glissement de la feuille, en ms (`--duree-ecran`). */
const GLISSEMENT = 500

/** Où est la feuille à cet instant : son bord haut dans la fenêtre, et si le dialogue est ouvert (ou absent). */
const position = (page: Page) =>
  page.evaluate((selecteur) => {
    const feuille = document.querySelector<HTMLDialogElement>(selecteur)!
    return { haut: feuille.getBoundingClientRect().top, bas: feuille.getBoundingClientRect().bottom, hauteurFenetre: innerHeight, ouvert: feuille.open }
  }, FEUILLE)

/**
 * React donne la main à la feuille et à Motion par l'ordonnanceur du navigateur, non par l'horloge de la page : sous charge, ce relais prend plus ou
 * moins longtemps. On attend donc l'état avant de faire avancer le temps, jamais l'inverse.
 */
const attendLOuverture = (page: Page) => expect(page.locator(FEUILLE)).toHaveAttribute('open')
/** Le corps de la feuille est inerte dès que sa sortie commence. */
const attendLaSortie = (page: Page) => expect(page.locator(`${FEUILLE} .feuille-corps`)).toHaveAttribute('inert')

/** Ouvre la feuille et la laisse se poser. */
async function ouvreLaFeuille(page: Page) {
  await page.locator(OUVRIR).click()
  await attendLOuverture(page)
  await avance(page, GLISSEMENT + 32)
  return position(page)
}

/** Relève, image par image, le bord haut de la feuille et si le dialogue est ouvert, pendant `duree` ms de l'horloge de la page (à faire passer par `avance`). */
function releve(page: Page, duree: number) {
  return page.evaluate(
    ({ selecteur, duree: ms }) =>
      new Promise<Array<{ haut: number; ouvert: boolean }>>((resous) => {
        const images: Array<{ haut: number; ouvert: boolean }> = []
        let termine = false
        setTimeout(() => {
          termine = true
          resous(images)
        }, ms)
        const lit = () => {
          const feuille = document.querySelector<HTMLDialogElement>(selecteur)!
          images.push({ haut: feuille.getBoundingClientRect().top, ouvert: feuille.open })
          if (!termine) requestAnimationFrame(lit)
        }
        requestAnimationFrame(lit)
      }),
    { selecteur: FEUILLE, duree },
  )
}

test.beforeEach(async ({ page }) => {
  await installeLHorloge(page)
  await ouvreLeBanc(page)
  await page.locator(SECTION).scrollIntoViewIfNeeded()
  await figeLHorloge(page)
})

test('la feuille monte du bas : elle part sous la fenêtre, passe par des positions intermédiaires et se pose contre le bas', async ({ page }) => {
  await page.locator(OUVRIR).click()
  await attendLOuverture(page)
  const depart = await position(page)
  await avance(page, 50)
  const milieu = await position(page)
  await avance(page, GLISSEMENT)
  const posee = await position(page)
  expect(depart.haut, 'elle part sous la fenêtre').toBeGreaterThanOrEqual(depart.hauteurFenetre)
  expect(milieu.haut, 'elle passe par des positions intermédiaires').toBeLessThan(depart.haut - 20)
  expect(milieu.haut).toBeGreaterThan(posee.haut + 20)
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
  const posee = await ouvreLaFeuille(page)
  await page.keyboard.press('Escape')
  await attendLaSortie(page)
  await avance(page, GLISSEMENT / 2)
  const enSortie = await position(page)
  expect(enSortie.ouvert, 'le dialogue reste ouvert pendant la sortie').toBe(true)
  expect(enSortie.haut, 'et il a eu le temps de descendre avant de se fermer').toBeGreaterThan(posee.haut + 100)
  await avance(page, GLISSEMENT)
  expect((await position(page)).ouvert).toBe(false)
  await expect(page.locator(OUVRIR)).toBeFocused()
})

test('un clic sur le fond la redescend et la ferme ; un clic dans sa marge intérieure non', async ({ page }) => {
  await ouvreLaFeuille(page)
  const boite = (await page.locator(FEUILLE).boundingBox())!
  await page.mouse.click(boite.x + boite.width / 2, boite.y + 10)
  await avance(page, GLISSEMENT)
  expect((await position(page)).ouvert, 'la marge intérieure ne ferme pas').toBe(true)
  await page.mouse.click(5, 5)
  await attendLaSortie(page)
  await avance(page, GLISSEMENT)
  expect((await position(page)).ouvert).toBe(false)
  await expect(page.locator(OUVRIR)).toBeFocused()
})

test('« Ajouter », qui ferme depuis la page, redescend la feuille avant de la fermer', async ({ page }) => {
  await ouvreLaFeuille(page)
  await page.locator(`${FEUILLE} button:has-text("Ajouter")`).click()
  await attendLaSortie(page)
  expect((await position(page)).ouvert, 'encore ouverte pendant la sortie').toBe(true)
  await avance(page, GLISSEMENT)
  expect((await position(page)).ouvert).toBe(false)
})

test('axe ne trouve aucune violation sur la feuille ouverte, contraste compris', async ({ page }) => {
  await ouvreLaFeuille(page)
  // axe attend ses propres minuteurs : le temps de la page reprend son cours.
  await page.clock.resume()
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
    const images = releve(page, GLISSEMENT)
    await page.locator(OUVRIR).click()
    await attendLOuverture(page)
    await avance(page, GLISSEMENT)
    const vues = (await images).filter((i) => i.ouvert)
    const { hauteurFenetre } = await position(page)
    const posee = vues.at(-1)!.haut
    // Au plus une image entre le départ et l'arrivée (WebKit peut en montrer une) ; un glissement de 500 ms en montrerait trente.
    expect(vues.filter((i) => i.haut > posee + 5 && i.haut < hauteurFenetre - 5).length, 'aucune position intermédiaire').toBeLessThanOrEqual(1)
    await page.keyboard.press('Escape')
    await attendLaSortie(page)
    await avance(page, 50)
    expect((await position(page)).ouvert, 'fermée sans attendre le glissement').toBe(false)
  })
})
