import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { CONTROLES } from './banc.ts'
import { test, expect } from './garde.ts'
import { simuleLApi } from './aides/semaine.ts'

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

test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ context }) => {
  await simuleLApi(context)
})

test('la semaine : le bandeau s’ouvre sur aujourd’hui, chaque cible fait 44 px, rien ne déborde, aucune violation axe, rien de stocké', async ({ page, browserName }, testInfo) => {
  test.skip(testInfo.project.name === 'pc', 'sur PC, la grille montre les sept jours, sans bandeau (§ 12) : voir semaine-pc.spec.ts')
  await page.goto('/semaine')
  await expect(page.getByRole('heading', { level: 1, name: 'Semaine' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Ce soir : Lasagnes.' })).toHaveText('Ce soir : Lasagnes. Et mardi midi, tu manges où ?')
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)

  const bandeau = page.getByRole('navigation', { name: 'Les jours' })
  const aujourdhui = bandeau.getByRole('button', { name: 'dimanche 15, midi : rien de prévu, soir : prévu' })
  await expect(aujourdhui).toHaveAttribute('aria-current', 'date')
  // Les sept jours d'avant sont à gauche, hors de la vue : aujourd'hui est la première pastille visible.
  await expect(aujourdhui).toBeInViewport()
  await expect(bandeau.getByRole('button', { name: /^samedi 14,/ })).not.toBeInViewport()
  await expect(bandeau.getByRole('button', { name: /^samedi 21,/ })).toBeInViewport()

  expect(await pasDeDebordement(page), 'aucun défilement horizontal').toBe(true)
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  // Sous WebKit, toute capture glisse un `<style>` dans la page (pour synchroniser les animations) : la CSP du banc le refuse
  // et la garde échouerait. La capture ne sert qu'à la relecture du design, les autres navigateurs la donnent.
  if (browserName !== 'webkit') await page.screenshot({ path: testInfo.outputPath('semaine.png') })

  await page.getByRole('button', { name: 'Les sept jours d’avant' }).click()
  await expect(page.getByRole('region', { name: 'sam. 14' })).toBeVisible()
  expect(await pasDeDebordement(page), 'aucun défilement horizontal').toBe(true)
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])

  // Une pastille amène la liste à son jour et y pose le focus.
  await bandeau.getByRole('button', { name: /^jeudi 19,/ }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'jeu. 19' })).toBeFocused()
  await expect(page.getByRole('heading', { level: 2, name: 'jeu. 19' })).toBeInViewport()

  expect(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }))).toEqual({ local: 0, session: 0 })
})

test('« Aujourd’hui » et « Demain » se posent sur le filet du jour, sans rien couvrir ni dans leur jour ni au-dessus', async ({ page }) => {
  await page.goto('/semaine')
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)

  for (const mot of ['Aujourd’hui', 'Demain']) {
    // Une seule mesure, dans la page : la liste peut encore défiler vers aujourd'hui entre deux appels.
    const recouverts = await page.getByRole('region', { name: 'Les repas' }).evaluate((liste, nom) => {
      const lien = [...liste.querySelectorAll('a')].find((element) => element.textContent?.trim() === nom)
      if (lien === undefined) throw new Error(`« ${nom} » introuvable`)
      const cible = lien.getBoundingClientRect()
      return [...liste.querySelectorAll('a, button, p, li li')]
        .filter((element) => !element.contains(lien) && !lien.contains(element))
        .filter((element) => {
          const boite = element.getBoundingClientRect()
          return boite.width > 0 && boite.left < cible.right && cible.left < boite.right && boite.top < cible.bottom && cible.top < boite.bottom
        })
        .map((element) => element.textContent?.trim())
    }, mot)
    expect(recouverts, `« ${mot} » couvre`).toEqual([])
  }
})
