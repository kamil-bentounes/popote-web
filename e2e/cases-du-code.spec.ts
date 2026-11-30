import type { Page } from '@playwright/test'
import { test, expect } from './garde.ts'
import { ouvreLeBanc } from './banc.ts'

const SECTION = '[data-section="Code qui juge"]'
const CHAMP = `${SECTION} input`
const CASES = `${SECTION} .cases`

/** Ce que les six cases montrent, dans l'ordre (une case vide vaut ''). */
const chiffres = (page: Page) => page.locator(`${CASES} > i`).evaluateAll((cases) => cases.map((c) => c.textContent))

/**
 * Relève, image par image, le décalage horizontal des cases (le `translateX` que Motion pose) et si `data-tremble` est posé : jusqu'à trois images
 * après la fin d'un tremblement vu, ou au plus `duree` ms (un navigateur chargé peut tarder à le commencer ; sans tremblement, c'est la fenêtre entière).
 */
function releve(page: Page, duree: number) {
  return page.evaluate(
    ({ selecteur, duree: ms }) =>
      new Promise<Array<{ x: number; tremble: boolean }>>((fini) => {
        const images: Array<{ x: number; tremble: boolean }> = []
        const fin = performance.now() + ms
        let vu = false
        let apres = 0
        // Relue à chaque image : un code faux remplacé par un autre remonte les cases.
        const lit = () => {
          const cases = document.querySelector(selecteur)!
          const tremble = cases.hasAttribute('data-tremble')
          images.push({ x: new DOMMatrixReadOnly(getComputedStyle(cases).transform).m41, tremble })
          // Un tremblement « vu » est un vrai décalage : un remontage des cases pose et retire `data-tremble` sans rien bouger (WebKit le fait après le relevé).
          vu ||= tremble && Math.abs(images.at(-1)!.x) > 1
          if (vu && !tremble) apres += 1
          if (performance.now() < fin && apres < 3) requestAnimationFrame(lit)
          else fini(images)
        }
        requestAnimationFrame(lit)
      }),
    { selecteur: CASES, duree },
  )
}

test.beforeEach(async ({ page }) => {
  await ouvreLeBanc(page)
  await page.locator(SECTION).scrollIntoViewIfNeeded()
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

test('un code faux fait trembler les cases une fois, de 10 px de part et d’autre, puis elles se posent', async ({ page }) => {
  await page.locator(CHAMP).focus()
  await page.keyboard.type('13579')
  const images = releve(page, 4000)
  await page.keyboard.type('0')
  const vues = await images
  const xs = vues.map((i) => i.x)
  expect(Math.min(...xs), 'les cases vont à gauche').toBeLessThanOrEqual(-3)
  expect(Math.max(...xs), 'et à droite').toBeGreaterThanOrEqual(3)
  expect(Math.min(...xs), 'sans dépasser 10 px').toBeGreaterThanOrEqual(-10.5)
  expect(Math.max(...xs)).toBeLessThanOrEqual(10.5)
  expect(vues.some((i) => i.tremble), '`data-tremble` est posé pendant le mouvement').toBe(true)
  expect(vues.at(-1), 'puis plus rien ne bouge').toEqual({ x: 0, tremble: false })
  await expect(page.locator(CHAMP)).toHaveAttribute('aria-invalid', 'true')
  await expect(page.locator(`${SECTION} output`)).toHaveText("Ce code n'est pas le bon")
  await expect(page.locator(`${SECTION} output svg`)).toBeVisible()
})

test('un second code faux fait trembler de nouveau', async ({ page }) => {
  await page.locator(CHAMP).focus()
  await page.keyboard.type('135790')
  await expect(page.locator(CASES)).toHaveAttribute('data-tremble')
  await expect(page.locator(CASES)).not.toHaveAttribute('data-tremble')
  await page.keyboard.press('Backspace')
  const images = releve(page, 4000)
  await page.keyboard.type('1')
  const xs = (await images).map((i) => i.x)
  expect(Math.max(...xs)).toBeGreaterThanOrEqual(3)
})

test('un autre code faux, collé à la place du premier, fait trembler de nouveau, et un toucher en plein tremblement atteint le champ', async ({ page }) => {
  await page.locator(CHAMP).focus()
  await page.keyboard.type('135790')
  await expect(page.locator(CASES)).toHaveAttribute('data-tremble')
  await expect(page.locator(CASES)).not.toHaveAttribute('data-tremble')
  await page.keyboard.press('ControlOrMeta+A')
  const images = releve(page, 4000)
  await page.keyboard.insertText('246801')
  await expect(page.locator(CASES)).toHaveAttribute('data-tremble')
  const centre = await page.locator(CASES).evaluate((cases) => {
    const boite = cases.getBoundingClientRect()
    return document.elementFromPoint(boite.x + boite.width / 2, boite.y + boite.height / 2)?.tagName
  })
  expect(centre, 'pendant le tremblement, le champ reste sous le doigt').toBe('INPUT')
  expect(Math.max(...(await images).map((i) => i.x))).toBeGreaterThanOrEqual(3)
})

test.describe('mouvement réduit', () => {
  test.use({ reducedMotion: 'reduce' })

  test('un code faux ne fait pas trembler les cases, mais la croix et le message le disent', async ({ page }) => {
    await page.locator(CHAMP).focus()
    await page.keyboard.type('13579')
    const images = releve(page, 800)
    await page.keyboard.type('0')
    const vues = await images
    expect(vues.map((i) => i.x).every((x) => x === 0), 'aucun décalage').toBe(true)
    await expect(page.locator(`${SECTION} output`)).toHaveText("Ce code n'est pas le bon")
    await expect(page.locator(CHAMP)).toHaveAttribute('aria-invalid', 'true')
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
