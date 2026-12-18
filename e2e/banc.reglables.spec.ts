import type { Locator, Page } from '@playwright/test'
import { test, expect } from './garde.ts'
import { ouvreLeBanc, tabJusqua } from './banc.ts'

const ESSAI_INTERRUPTEUR = '[data-cas="À essayer : il bascule au clavier"]'
const ESSAI_CURSEUR = '[data-cas="Énergie : la poignée, les flèches et le champ"]'

const positionDeLaBille = (interrupteur: Locator) => interrupteur.evaluate((bouton) => new DOMMatrix(getComputedStyle(bouton, '::before').transform).m41)

async function curseurDEnergie(page: Page) {
  const cas = page.locator(ESSAI_CURSEUR)
  return { curseur: cas.getByRole('slider', { name: 'Énergie' }), champ: cas.getByRole('textbox', { name: 'Énergie kcal' }) }
}

test('l’interrupteur se bascule à Espace et à Entrée : son état et sa bille suivent', async ({ page }) => {
  await ouvreLeBanc(page)
  await tabJusqua(page, `${ESSAI_INTERRUPTEUR} [role=switch]`)
  const interrupteur = page.locator(ESSAI_INTERRUPTEUR).getByRole('switch', { name: 'Semaine' })
  await expect(interrupteur).toHaveAttribute('aria-checked', 'false')
  const eteinte = await positionDeLaBille(interrupteur)
  await page.keyboard.press('Space')
  await expect(interrupteur).toHaveAttribute('aria-checked', 'true')
  await expect.poll(() => positionDeLaBille(interrupteur)).toBeGreaterThan(eteinte + 20)
  await page.keyboard.press('Enter')
  await expect(interrupteur).toHaveAttribute('aria-checked', 'false')
  await expect(interrupteur).toBeFocused()
})

test('en attente, l’interrupteur reste au clavier mais ne bascule plus ; désactivé, Tab le saute', async ({ page }) => {
  await ouvreLeBanc(page)
  const enAttente = page.locator('[data-cas="En attente : « Annuler »"]').getByRole('switch')
  await tabJusqua(page, '[data-cas="En attente : « Annuler »"] [role=switch]')
  await page.keyboard.press('Space')
  await expect(enAttente).toHaveAttribute('aria-checked', 'true')
  await expect(enAttente).toBeFocused()
  await expect(page.locator('[data-cas="En attente : « Annuler »"] output')).toHaveText('En attente.')
  await expect(page.locator('[data-cas="Désactivé"]').getByRole('switch')).toBeDisabled()
  // Le cas suivant, désactivé, n'a pas d'autre contrôle : Tab passe à l'essai.
  await page.keyboard.press('Tab')
  await expect(page.locator(ESSAI_INTERRUPTEUR).getByRole('switch')).toBeFocused()
})

test.describe('mouvement réduit', () => {
  test.use({ reducedMotion: 'reduce' })
  test('la bille de l’interrupteur saute sans glisser', async ({ page }) => {
    await ouvreLeBanc(page)
    const interrupteur = page.locator(ESSAI_INTERRUPTEUR).getByRole('switch')
    expect(await interrupteur.evaluate((bouton) => getComputedStyle(bouton, '::before').transitionDuration)).toBe('0s')
  })
})

test('le curseur se règle aux flèches d’un pas, au début et à la fin par Origine et Fin, et le champ suit', async ({ page }) => {
  await ouvreLeBanc(page)
  const { curseur, champ } = await curseurDEnergie(page)
  await curseur.focus()
  await page.keyboard.press('ArrowRight')
  await expect(curseur).toHaveAttribute('aria-valuetext', '2\u202f250 kilocalories par jour')
  await expect(champ).toHaveValue('2\u202f250')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await expect(curseur).toHaveAttribute('aria-valuetext', '2\u202f150 kilocalories par jour')
  await page.keyboard.press('Home')
  await expect(champ).toHaveValue('1\u202f200')
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowRight')
  await expect(champ).toHaveValue('4\u202f000')
})

test('la poignée se tire à la souris et ne sort pas des bornes ; la piste se remplit jusqu’à elle', async ({ page }) => {
  await ouvreLeBanc(page)
  const { curseur, champ } = await curseurDEnergie(page)
  await curseur.scrollIntoViewIfNeeded()
  const boite = (await curseur.boundingBox())!
  await page.mouse.move(boite.x + boite.width * 0.4, boite.y + boite.height / 2)
  await page.mouse.down()
  await page.mouse.move(boite.x + boite.width + 200, boite.y + boite.height / 2, { steps: 5 })
  await page.mouse.up()
  await expect(champ).toHaveValue('4\u202f000')
  const remplissage = await curseur.evaluate((entree) => {
    const piste = entree.parentElement!.querySelector('.curseur-piste')!.getBoundingClientRect()
    const barre = entree.parentElement!.querySelector('.curseur-piste > i')!.getBoundingClientRect()
    return { droite: barre.right, fin: piste.right }
  })
  // Au maximum, le remplissage s'arrête au centre de la poignée, à un demi-diamètre (23 px) de la fin de la piste.
  expect(remplissage.fin - remplissage.droite).toBeCloseTo(23, 0)
})

test('le champ prend une valeur tapée, ramenée au pas ; hors bornes, il dit les bornes et ne change rien', async ({ page }) => {
  await ouvreLeBanc(page)
  const { curseur, champ } = await curseurDEnergie(page)
  await champ.fill('1925')
  await champ.press('Enter')
  await expect(curseur).toHaveAttribute('aria-valuetext', '1\u202f950 kilocalories par jour')
  await champ.fill('1150')
  await champ.press('Enter')
  await expect(page.locator(ESSAI_CURSEUR).getByRole('alert')).toHaveText('Entre 1 200 et 4 000 kcal.')
  await expect(curseur).toHaveAttribute('aria-valuetext', '1\u202f950 kilocalories par jour')
  await champ.press('Escape')
  await expect(champ).toHaveValue('1\u202f950')
  await expect(page.locator(ESSAI_CURSEUR).getByRole('alert')).toHaveCount(0)
})

test('l’anneau du champ (11 px) ne mange pas son unité', async ({ page }) => {
  await ouvreLeBanc(page)
  const { champ } = await curseurDEnergie(page)
  await champ.focus()
  const ecart = await champ.evaluate((entree) => entree.nextElementSibling!.getBoundingClientRect().left - entree.getBoundingClientRect().right)
  expect(ecart).toBeGreaterThanOrEqual(11)
})
