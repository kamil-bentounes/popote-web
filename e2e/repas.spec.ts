import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { CONTROLES } from './banc.ts'
import { test, expect } from './garde.ts'
import { simuleLesRepas } from './aides/semaine.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

async function tropPetits(page: Page) {
  return page.locator(CONTROLES).evaluateAll((elements) =>
    elements
      .map((element) => ({ nom: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName, boite: element.getBoundingClientRect() }))
      .filter(({ nom, boite }) => nom !== 'Aller au contenu' && boite.width > 0 && (boite.height < 44 || boite.width < 44))
      .map(({ nom, boite }) => `${nom} ${Math.round(boite.width)}×${Math.round(boite.height)}`),
  )
}

const pasDeDebordement = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
const sansMouvement = (page: Page) => page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)
const sansViolation = async (page: Page) => expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])

test.use({ serviceWorkers: 'block' })

test('changer un repas : sa feuille, un autre plat, un seul envoi ; Popote dit quand sortir et prend le focus', async ({ page, context, browserName }, testInfo) => {
  const envois = await simuleLesRepas(context)
  // Sous WebKit, une capture glisse un `<style>` que la CSP refuse (voir semaine.spec.ts) : les autres navigateurs la donnent.
  const capture = async (nom: string) => {
    if (browserName !== 'webkit') await page.screenshot({ path: testInfo.outputPath(nom) })
  }
  await page.goto('/semaine')
  await expect(page.getByRole('region', { name: 'mar. 17' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const jours = page.getByRole('region', { name: 'Les repas' })
  await expect(jours.getByRole('button', { name: /^samedi 14/ })).toHaveCount(0)
  await sansMouvement(page)
  expect(await tropPetits(page)).toEqual([])

  const ligne = jours.getByRole('button', { name: /^mardi 17, soir : Gratin, pour Sam et Léa/ })
  await ligne.click()
  const feuille = page.getByRole('dialog', { name: 'Mardi soir' })
  await expect(feuille.getByRole('group', { name: 'Pour qui ?' })).toBeVisible()
  await sansMouvement(page)
  expect(await tropPetits(page)).toEqual([])
  await sansViolation(page)
  await capture('repas-feuille.png')
  await page.keyboard.press('Escape')
  await expect(feuille).toBeHidden()
  await expect(ligne).toBeFocused()

  await ligne.click()
  await feuille.getByRole('button', { name: 'Autre chose' }).click()
  await expect(feuille.getByRole('textbox', { name: 'Un mot' })).toBeVisible()
  expect(await tropPetits(page)).toEqual([])
  await sansViolation(page)
  await capture('repas-autre-chose.png')
  await feuille.getByRole('button', { name: 'Retour' }).click()

  await feuille.getByRole('button', { name: 'Un autre plat' }).click()
  const curry = feuille.getByRole('button', { name: /^Curry .*, à sortir demain soir, 4 parts$/ })
  await expect(curry).toBeVisible()
  expect(await pasDeDebordement(page), 'aucun défilement horizontal').toBe(true)
  expect(await tropPetits(page)).toEqual([])
  await sansViolation(page)
  await capture('repas-plats.png')
  await curry.dblclick()

  const bulle = page.getByRole('status').filter({ hasText: 'Curry mardi soir.' })
  await expect(bulle).toHaveText('Curry mardi soir. À sortir demain soir, du coup.')
  await expect(feuille).toBeHidden()
  await expect(page.locator('.bulle :focus, .bulle:focus')).toHaveCount(1)
  await expect(jours.getByRole('button', { name: /^mardi 17, soir : Curry, pour Sam et Léa/ })).toBeVisible()
  expect(envois).toHaveLength(1)
  expect(envois[0]?.chemin).toBe('/meal-changes')
  expect(envois[0]?.cle).toMatch(/^"[0-9a-f-]{36}"$/)
  expect(envois[0]?.corps).toMatchObject({ day: '2026-11-17', meal: 'dinner', persons: [{ plan: { kind: 'portion', dish_id: '00000000-0000-4000-8000-0000000000d3' } }, {}] })
  await sansMouvement(page)
  await sansViolation(page)
  await capture('repas-change.png')
})

test('déplacer un repas au clavier : « Déplacer », Échap rend la ligne, « Mettre ici » pose la carte ; Popote le dit', async ({ page, context, browserName }, testInfo) => {
  const envois = await simuleLesRepas(context)
  await page.goto('/semaine')
  await expect(page.getByRole('region', { name: 'mar. 17' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const jours = page.getByRole('region', { name: 'Les repas' })
  const ligne = jours.getByRole('button', { name: /^mardi 17, soir : Gratin, pour Sam et Léa/ })
  const feuille = page.getByRole('dialog', { name: 'Mardi soir' })
  const bulle = page.locator('.bulle')
  const cibles = jours.getByRole('button', { name: /^Mettre ici/ })
  const deplace = async () => {
    await ligne.focus()
    await page.keyboard.press('Enter')
    await feuille.getByRole('button', { name: 'Déplacer' }).focus()
    await page.keyboard.press('Enter')
    await expect(feuille).toBeHidden()
    await expect(bulle).toHaveText('Gratin va où ? Touche le repas visé.')
    await expect(bulle).toBeFocused()
  }

  await deplace()
  await expect(cibles).toHaveCount(12)
  await sansMouvement(page)
  expect(await tropPetits(page)).toEqual([])
  expect(await pasDeDebordement(page), 'aucun défilement horizontal').toBe(true)
  await sansViolation(page)
  if (browserName !== 'webkit') await page.screenshot({ path: testInfo.outputPath('repas-deplacer.png'), fullPage: true })
  await page.keyboard.press('Escape')
  await expect(cibles).toHaveCount(0)
  await expect(ligne).toBeFocused()

  await deplace()
  await jours.getByRole('button', { name: 'Mettre ici : mercredi 18, midi' }).focus()
  await page.keyboard.press('Enter')

  await expect(bulle).toHaveText('Gratin mercredi midi.')
  await expect(bulle).toBeFocused()
  await expect(cibles).toHaveCount(0)
  await expect(jours.getByRole('button', { name: /^mercredi 18, midi : Gratin, pour Sam et Léa/ })).toBeVisible()
  expect(envois).toHaveLength(1)
  expect(envois[0]?.chemin).toBe('/meal-moves')
  expect(envois[0]?.corps).toMatchObject({ from: { day: '2026-11-17', meal: 'dinner' }, to: { day: '2026-11-18', meal: 'lunch' } })
  await sansViolation(page)
})
