import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { CONTROLES } from './banc.ts'
import { test, expect } from './garde.ts'
import { simuleLePlacement } from './aides/semaine.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

// Une case à cocher se touche par son étiquette, qui l'enveloppe : c'est elle qu'on mesure (comme au Budget, pour les boutons radio).
async function tropPetits(page: Page) {
  return page.locator(`${CONTROLES}, label:has(> input[type=checkbox])`).evaluateAll((elements) =>
    elements
      .filter((element) => !(element instanceof HTMLInputElement && element.type === 'checkbox'))
      .map((element) => ({ nom: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName, boite: element.getBoundingClientRect() }))
      .filter(({ nom, boite }) => nom !== 'Aller au contenu' && boite.width > 0 && (boite.height < 44 || boite.width < 44))
      .map(({ nom, boite }) => `${nom} ${Math.round(boite.width)}×${Math.round(boite.height)}`),
  )
}

const pasDeDebordement = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
const sansMouvement = (page: Page) => page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)

test.use({ serviceWorkers: 'block' })

test('Popote place les parts : les repas à remplir, l’aperçu, puis « Ça me va » écrit une fois et la semaine est prête', async ({ page, context, browserName }, testInfo) => {
  const envois = await simuleLePlacement(context)
  // Sous WebKit, une capture glisse un `<style>` que la CSP refuse (voir semaine.spec.ts) : les autres navigateurs la donnent.
  const capture = async (nom: string) => {
    if (browserName !== 'webkit') await page.screenshot({ path: testInfo.outputPath(nom) })
  }
  await page.goto('/semaine')
  const bulle = page.getByRole('status').filter({ hasText: 'parts toutes fraîches' })
  await expect(bulle).toHaveText('10 parts toutes fraîches ! Je les place dans votre semaine ?')
  await page.evaluate(() => document.fonts.ready)

  await page.getByRole('button', { name: 'Oui, place-les' }).click()
  const feuille = page.getByRole('dialog', { name: 'Je remplis quels repas ?' })
  await expect(feuille.getByRole('checkbox', { name: 'Les soirs' })).toBeChecked()
  await expect(feuille.getByRole('checkbox', { name: 'Les midis' })).not.toBeChecked()
  await sansMouvement(page)
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  await capture('placer-repas.png')
  await feuille.getByRole('button', { name: 'C’est ça' }).click()

  await expect(page.getByRole('status').filter({ hasText: 'Ça te va ?' })).toHaveText('Vos dîners jusqu’à jeudi. Le frigo d’abord, le congélateur ensuite. Ça te va ?')
  await expect(feuille).toBeHidden()
  await expect(page.getByRole('region', { name: 'mer. 18' }).getByText('mercredi 18, soir : Curry, pour Sam et Léa, proposé')).toBeAttached()
  await sansMouvement(page)
  expect(await pasDeDebordement(page), 'aucun défilement horizontal').toBe(true)
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  await capture('placer-semaine.png')
  expect(envois.map(({ chemin }) => chemin)).toEqual(['/me/placement-settings'])

  const caMeVa = page.getByRole('button', { name: 'Ça me va' })
  await caMeVa.dblclick()

  await expect(page.getByRole('status').filter({ hasText: 'C’est posé !' })).toHaveText('C’est posé ! Je te dirai quand sortir les parts de Curry.')
  await expect(page.getByText('Semaine prête')).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Aujourd’hui' })).toBeFocused()
  await capture('placer-tampon.png')
  const placements = envois.filter(({ chemin }) => chemin === '/me/placements')
  expect(placements).toHaveLength(1)
  expect(placements[0]?.cle).toMatch(/^"[0-9a-f-]{36}"$/)
  expect(placements[0]?.corps).toHaveProperty('assignments.length', 10)
  await expect(page.getByRole('region', { name: 'mer. 18' }).getByText('mercredi 18, soir : Curry, pour Sam et Léa, à sortir mardi soir')).toBeAttached()
  await sansMouvement(page)
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  await capture('placer-pose.png')
})

test('« … » : les repas à remplir se relisent et se changent, le focus revient à « … » ; « Replace le reste » propose', async ({ page, context, browserName }, testInfo) => {
  const envois = await simuleLePlacement(context)
  await page.goto('/semaine')
  await expect(page.getByRole('status').filter({ hasText: 'parts toutes fraîches' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  expect(await pasDeDebordement(page), 'l’en-tête tient sur la largeur').toBe(true)
  const plus = page.getByRole('button', { name: 'Plus de choix' })

  await plus.click()
  const menu = page.getByRole('dialog', { name: 'Plus de choix' })
  await sansMouvement(page)
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  if (browserName !== 'webkit') await page.screenshot({ path: testInfo.outputPath('plus-de-choix.png') })
  await menu.getByRole('button', { name: 'Les repas à remplir' }).click()
  const feuille = page.getByRole('dialog', { name: 'Je remplis quels repas ?' })
  await expect(feuille.getByRole('checkbox', { name: 'Les soirs' })).toBeChecked()
  await feuille.getByRole('checkbox', { name: 'Les midis' }).check()
  await feuille.getByRole('button', { name: 'C’est ça' }).click()

  await expect(feuille).toBeHidden()
  await expect(plus).toBeFocused()
  expect(envois).toEqual([{ chemin: '/me/placement-settings', cle: expect.stringMatching(/^"[0-9a-f-]{36}"$/), corps: { fill_meals: { lunch: true, dinner: true } } }])

  await plus.click()
  await menu.getByRole('button', { name: 'Les repas à remplir' }).click()
  await expect(feuille.getByRole('checkbox', { name: 'Les midis' })).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(feuille).toBeHidden()
  await expect(plus).toBeFocused()

  await plus.click()
  await menu.getByRole('button', { name: 'Replace le reste' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Ça te va ?' })).toHaveText('Vos dîners jusqu’à jeudi. Le frigo d’abord, le congélateur ensuite. Ça te va ?')
  await expect(menu).toBeHidden()
  await expect(plus).toBeFocused()
})
