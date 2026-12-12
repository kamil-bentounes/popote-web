import type { Page } from '@playwright/test'
import { test, expect } from './garde.ts'
import { ouvreLeBanc } from './banc.ts'
import { avance, figeLHorloge, installeLHorloge } from './horloge.ts'

const SECTION = '[data-section="Code qui juge"]'
const CHAMP = `${SECTION} input`
const CASES = `${SECTION} .cases`

/** Ce que les six cases montrent, dans l'ordre (une case vide vaut ''). */
const chiffres = (page: Page) => page.locator(`${CASES} > i`).evaluateAll((cases) => cases.map((c) => c.textContent))

/** Un tremblement des cases dure 420 ms (`variantesTremblement`). */
const DUREE_TREMBLEMENT = 420
/** Les cases sont relevées toutes les deux images (32 ms) : assez serré pour voir chaque aller-retour de 84 ms, sans multiplier les échanges avec la page. */
const PAS = 32

/** Où sont les cases (leur décalage) et ce que touche un doigt posé à leur centre. */
const releve = (page: Page) =>
  page.locator(CASES).evaluate((cases) => {
    const boite = cases.getBoundingClientRect()
    return {
      x: new DOMMatrixReadOnly(getComputedStyle(cases).transform).m41,
      sous: document.elementFromPoint(boite.x + boite.width / 2, boite.y + boite.height / 2)?.tagName,
    }
  })

/**
 * Attend que les cases commencent à trembler, puis les regarde trembler jusqu'au bout : ce qu'on en a relevé à chaque pas.
 * React donne la main à Motion par l'ordonnanceur du navigateur, non par l'horloge de la page : on attend donc l'état (`data-tremble`) avant de faire
 * avancer le temps, jamais l'inverse.
 */
async function regardeTrembler(page: Page) {
  await expect(page.locator(CASES)).toHaveAttribute('data-tremble')
  const vues = [await releve(page)]
  for (let ecoule = 0; ecoule < DUREE_TREMBLEMENT; ecoule += PAS) {
    await avance(page, PAS)
    vues.push(await releve(page))
  }
  // Motion signale la fin du mouvement à React, qui lève `data-tremble` un peu plus tard : le temps de la page n'attend pas ce relais, on lui laisse des images.
  await expect.poll(async () => {
    await avance(page, PAS)
    return page.locator(CASES).evaluate((cases) => cases.hasAttribute('data-tremble'))
  }).toBe(false)
  vues.push(await releve(page))
  return vues
}

test.beforeEach(async ({ page }) => {
  await installeLHorloge(page)
  await ouvreLeBanc(page)
  await page.locator(SECTION).scrollIntoViewIfNeeded()
  await figeLHorloge(page)
})

test('un toucher sur une case prend le focus du champ réel, qui les recouvre, et la saisie y suit', async ({ page }) => {
  const cases = await page.locator(CASES).boundingBox()
  const champ = await page.locator(CHAMP).boundingBox()
  expect(champ!.x).toBeCloseTo(cases!.x, 0)
  expect(champ!.width).toBeCloseTo(cases!.width, 0)
  expect(champ!.height).toBeCloseTo(cases!.height, 0)
  // Au centre de la 4e case : le toucher tombe sur le champ, non sur une case décorative.
  const quatrieme = (await page.locator(`${CASES} > i`).nth(3).boundingBox())!
  const x = quatrieme.x + quatrieme.width / 2
  const y = quatrieme.y + quatrieme.height / 2
  expect(await page.evaluate(([cx, cy]) => document.elementFromPoint(cx!, cy!)?.tagName, [x, y])).toBe('INPUT')
  await page.mouse.click(x, y)
  await expect(page.locator(CHAMP)).toBeFocused()
  await page.keyboard.type('48a2')
  expect(await chiffres(page)).toEqual(['4', '8', '2', '', '', ''])
})

test('un collage de « 482 913 » donne les six chiffres : aucun `maxLength` ne le coupe avant le nettoyage', async ({ page }) => {
  await page.locator(CHAMP).focus()
  await page.keyboard.insertText('482 913')
  expect(await chiffres(page)).toEqual(['4', '8', '2', '9', '1', '3'])
  await expect(page.locator(`${SECTION} output`)).toHaveText('Code bon')
})

test('le focus cerne les cases d’un anneau d’encre de 4 px et d’un halo jaune, au clavier', async ({ page }) => {
  await page.locator(CHAMP).focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(page.locator(CHAMP)).toBeFocused()
  const anneau = await page.locator(CASES).evaluate((cases) => {
    const style = getComputedStyle(cases)
    return { largeur: style.outlineWidth, forme: style.outlineStyle, ombre: style.boxShadow }
  })
  expect(anneau.largeur).toBe('4px')
  expect(anneau.forme).toBe('solid')
  expect(anneau.ombre, 'le halo jaune de 11 px').toContain('11px')
})

/** Le décalage des cases au repos, hors de toute animation. */
const decalageAuRepos = (page: Page) => page.locator(CASES).evaluate((cases) => new DOMMatrixReadOnly(getComputedStyle(cases).transform).m41)

test('un code faux fait trembler les cases une fois, de 10 px de part et d’autre, puis elles se posent', async ({ page }) => {
  await page.locator(CHAMP).focus()
  await page.keyboard.type('135790')
  const xs = (await regardeTrembler(page)).map((vue) => vue.x)
  expect(Math.min(...xs), 'les cases vont à gauche').toBeLessThanOrEqual(-3)
  expect(Math.max(...xs), 'et à droite').toBeGreaterThanOrEqual(3)
  expect(Math.min(...xs), 'sans dépasser 10 px').toBeGreaterThanOrEqual(-10.5)
  expect(Math.max(...xs)).toBeLessThanOrEqual(10.5)
  expect(await decalageAuRepos(page), 'puis plus rien ne bouge').toBe(0)
  expect(await page.locator(CASES).evaluate((cases) => cases.getAnimations().length)).toBe(0)
  await expect(page.locator(CHAMP)).toHaveAttribute('aria-invalid', 'true')
  await expect(page.locator(`${SECTION} output`)).toHaveText("Ce code n'est pas le bon")
  await expect(page.locator(`${SECTION} output svg`)).toBeVisible()
})

test('un second code faux fait trembler de nouveau', async ({ page }) => {
  await page.locator(CHAMP).focus()
  await page.keyboard.type('135790')
  await regardeTrembler(page)
  await page.keyboard.press('Backspace')
  await page.keyboard.type('1')
  const xs = (await regardeTrembler(page)).map((vue) => vue.x)
  expect(Math.max(...xs)).toBeGreaterThanOrEqual(3)
})

test('un autre code faux, collé à la place du premier, fait trembler de nouveau, et un toucher en plein tremblement atteint le champ', async ({ page }) => {
  await page.locator(CHAMP).focus()
  await page.keyboard.type('135790')
  await regardeTrembler(page)
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.insertText('246801')
  const vues = await regardeTrembler(page)
  expect(Math.max(...vues.map((vue) => vue.x))).toBeGreaterThanOrEqual(3)
  expect(vues.every((vue) => vue.sous === 'INPUT'), 'pendant le tremblement, le champ reste sous le doigt').toBe(true)
})

test.describe('mouvement réduit', () => {
  test.use({ reducedMotion: 'reduce' })

  test('un code faux ne fait pas trembler les cases, mais la croix et le message le disent', async ({ page }) => {
    await page.locator(CHAMP).focus()
    await page.keyboard.type('135790')
    await expect(page.locator(`${SECTION} output`)).toHaveText("Ce code n'est pas le bon")
    await expect(page.locator(CHAMP)).toHaveAttribute('aria-invalid', 'true')
    await avance(page, 500)
    expect(await decalageAuRepos(page), 'aucun décalage').toBe(0)
    expect(await page.locator(CASES).evaluate((cases) => cases.getAnimations().length), 'aucune animation').toBe(0)
    await expect(page.locator(CASES)).not.toHaveAttribute('data-tremble')
  })
})

test('corriger un code faux rend la main : plus d’erreur, plus de message', async ({ page }) => {
  await page.locator(CHAMP).focus()
  await page.keyboard.type('135790')
  await expect(page.locator(CHAMP)).toHaveAttribute('aria-invalid', 'true')
  await page.keyboard.press('Backspace')
  await expect(page.locator(CHAMP)).not.toHaveAttribute('aria-invalid')
  await expect(page.locator(`${SECTION} output`)).toHaveText('')
})
