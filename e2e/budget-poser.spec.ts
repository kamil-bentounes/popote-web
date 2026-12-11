import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { test, expect } from './garde.ts'
import { CONTROLES } from './banc.ts'
import { BROUILLON, charge, euros, simuleLApi } from './aides/budget-poser.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

// Aux crédits : le crédit auto, dit dans la voiture, s'y montre en pointillés (§ 5.2, « charge déjà dite ailleurs »).
const AUX_CREDITS = {
  ...BROUILLON,
  theme: 2,
  charges: [...BROUILLON.charges, charge('00000000-0000-4000-8000-0000000000c1', 'car_loan', 'Crédit auto', 'shared', null, 25_000, 3)],
  totals: { ...BROUILLON.totals, shared: euros(34_000) },
}

async function pasDeDebordement(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'aucun défilement horizontal').toBe(true)
}

// Les boutons radio sont cachés sous leur étiquette, qui est la cible : c'est elle qu'on mesure.
async function tropPetits(page: Page) {
  return page.locator(`${CONTROLES}, label:has(> input[type=radio])`).evaluateAll((elements) =>
    elements
      .filter((element) => !(element instanceof HTMLInputElement && element.type === 'radio'))
      .map((element) => ({ nom: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName, boite: element.getBoundingClientRect() }))
      .filter(({ nom, boite }) => nom !== 'Aller au contenu' && boite.width > 0 && (boite.height < 44 || boite.width < 44))
      .map(({ nom, boite }) => `${nom} ${Math.round(boite.width)}×${Math.round(boite.height)}`),
  )
}

test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ context }) => {
  await simuleLApi(context)
})

test('les charges d’un thème : pastilles et ligne ouverte tiennent dans l’écran, chaque cible fait 44 px, aucune violation axe', async ({ page }) => {
  await page.goto('/budget/poser')
  const carte = page.getByRole('region', { name: 'Logement' })
  await expect(carte.getByRole('button', { name: /^Électricité 60\s€\s?, à deux, cochée$/ })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)
  await pasDeDebordement(page)
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])

  // « Loyer ou crédit » demande lequel, avant tout.
  await carte.getByRole('button', { name: 'Loyer ou crédit' }).click()
  await expect(carte.getByRole('group', { name: 'Loyer, ou crédit ?' })).toBeVisible()
  await pasDeDebordement(page)
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])

  // La ligne la plus haute : par trimestre, avec ses douze mois.
  await carte.getByRole('button', { name: 'Copropriété' }).click()
  await expect(carte.getByRole('group', { name: 'Elle tombe quand, la prochaine fois ?' })).toBeVisible()
  await pasDeDebordement(page)
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
})

test('une charge déjà dite ailleurs : la pastille en pointillés fait 44 px, se nomme, et passe axe', async ({ page, context }) => {
  await simuleLApi(context, AUX_CREDITS)
  await page.goto('/budget/poser')
  const carte = page.getByRole('region', { name: 'Crédits' })
  const pointilles = carte.getByRole('button', { name: /^Crédit auto 250\s€\s?, à deux, déjà dite dans Voiture et transports$/ })
  await expect(pointilles).toBeVisible()
  await expect(pointilles).toHaveCSS('border-top-style', 'dashed')
  await expect(carte.getByRole('button', { name: 'Rien d’autre' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)
  await pasDeDebordement(page)
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
})
