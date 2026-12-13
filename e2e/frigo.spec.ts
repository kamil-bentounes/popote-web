import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { CONTROLES } from './banc.ts'
import { test, expect } from './garde.ts'
import { CURRY, simuleLApi } from './aides/frigo.ts'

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

// Sur PC, les trois coins sont ouverts côte à côte, sans onglets (§ 12) : `semaine-pc.spec.ts` les mesure.
const SUR_PC = 'le PC ouvre les trois coins en colonnes, sans onglets : voir semaine-pc.spec.ts'

test('le frigo : la porte s’ouvre, chaque coin se lit, chaque cible fait 44 px, rien ne déborde, aucune violation axe, rien de stocké', async ({ page, browserName }, testInfo) => {
  test.skip(testInfo.project.name === 'pc', SUR_PC)
  await page.goto('/frigo')
  await expect(page.getByRole('heading', { level: 1, name: 'Frigo' })).toBeAttached()
  await expect(page.locator('.bulle')).toHaveText('2 parts de lasagnes périmées depuis le 14 novembre : à jeter.')
  await page.evaluate(() => document.fonts.ready)
  await expect(page.locator('[data-door]')).toHaveAttribute('data-open', 'true')
  // La porte a fini de tourner : elle ne cache plus rien, ni à l'œil ni au doigt.
  await page.waitForFunction(() => document.querySelector('[data-door]')?.getAnimations().length === 0)

  const plats = page.getByRole('tabpanel').getByRole('list', { name: 'Les plats' })
  await expect(plats.getByRole('listitem')).toHaveCount(4)
  await expect(plats.getByRole('listitem').first()).toBeInViewport()

  for (const coin of ['Frigo', 'Congélateur', 'Placard']) {
    await page.getByRole('tab', { name: coin }).click()
    await expect(page.getByRole('tab', { name: coin })).toHaveAttribute('aria-selected', 'true')
    expect(await pasDeDebordement(page), `aucun défilement horizontal (${coin})`).toBe(true)
    expect(await tropPetits(page)).toEqual([])
    expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
    // Sous WebKit, toute capture glisse un `<style>` dans la page : la CSP du banc le refuse (voir semaine.spec.ts).
    if (browserName !== 'webkit') await page.screenshot({ path: testInfo.outputPath(`frigo-${coin}.png`), fullPage: true })
  }

  // Au clavier : les flèches passent d'un coin à l'autre.
  await page.getByRole('tab', { name: 'Placard' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('tab', { name: 'Frigo' })).toBeFocused()
  await expect(page.getByRole('tabpanel')).toContainText('lasagnes')

  expect(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }))).toEqual({ local: 0, session: 0 })

  await page.getByRole('link', { name: 'Voir la semaine' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Semaine' })).toBeVisible()
  await page.getByRole('link', { name: 'Voir le frigo' }).click()
  await expect(page.getByRole('tab', { name: 'Frigo' })).toHaveAttribute('aria-selected', 'true')
})

test('la fiche d’un plat : Entrée l’ouvre sur sa carte, Échap la ferme et rend le focus à la carte ; 44 px, aucune violation axe', async ({ page, browserName }, testInfo) => {
  const pc = testInfo.project.name === 'pc'
  await page.goto('/frigo')
  // Sur PC, la colonne du congélateur est déjà ouverte.
  if (!pc) await page.getByRole('tab', { name: 'Congélateur' }).click()
  const carte = page.getByRole('link', { name: /^curry,/ })
  await carte.focus()
  await page.keyboard.press('Enter')

  const fiche = page.getByRole('dialog', { name: 'Curry de lentilles' })
  await expect(fiche).toBeVisible()
  await expect(page).toHaveURL(`/frigo/plat/${CURRY.dish.dish_id}`)
  await expect(fiche.getByRole('list', { name: 'Les parts' }).getByRole('listitem')).toHaveCount(4)
  await expect(fiche.locator('[data-dish-dates]')).toHaveText(/Cuisinées jeudi 12\s*À manger avant le 13 février/)
  await page.evaluate(() => document.fonts.ready)
  expect(await pasDeDebordement(page)).toBe(true)
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  if (browserName !== 'webkit') await page.screenshot({ path: testInfo.outputPath('fiche-curry.png') })

  await page.keyboard.press('Escape')
  await expect(fiche).toBeHidden()
  await expect(page).toHaveURL('/frigo')
  if (!pc) await expect(page.getByRole('tab', { name: 'Congélateur' })).toHaveAttribute('aria-selected', 'true')
  await expect(carte).toBeFocused()
})

test('sortir deux parts depuis la fiche, au clavier, puis annuler : 44 px et aucune violation axe dans « Combien ? »', async ({ page, browserName }, testInfo) => {
  await page.goto(`/frigo/plat/${CURRY.dish.dish_id}`)
  const fiche = page.getByRole('dialog', { name: 'Curry de lentilles' })
  await fiche.getByRole('button', { name: 'Sortir' }).focus()
  await page.keyboard.press('Enter')

  await expect(fiche.getByRole('heading', { name: 'Combien ?' })).toBeFocused()
  await fiche.getByRole('button', { name: 'Plus' }).press('Enter')
  const confirme = fiche.getByRole('button', { name: 'Sortir 2 parts' })
  await expect(confirme).toBeVisible()
  await expect(fiche.getByRole('button', { pressed: true })).toHaveCount(2)
  await page.evaluate(() => document.fonts.ready)
  expect(await pasDeDebordement(page)).toBe(true)
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  if (browserName !== 'webkit') await page.screenshot({ path: testInfo.outputPath('fiche-combien.png') })

  const envoi = page.waitForRequest((request) => request.url().endsWith('/take-outs'))
  await confirme.press('Enter')
  const corps = (await envoi).postDataJSON() as { parts: unknown[] }
  expect(corps.parts).toEqual(CURRY.portions.slice(0, 2).map(({ portion_id, version }) => ({ portion_id, version })))
  await expect(fiche.getByRole('status')).toHaveText('2 parts sorties !')
  const parts = fiche.getByRole('list', { name: 'Les parts' }).getByRole('listitem')
  await expect(parts.first()).toBeFocused()
  await expect(parts.first()).toContainText('sortie')
  if (browserName !== 'webkit') await page.screenshot({ path: testInfo.outputPath('fiche-sortie.png') })

  await fiche.getByRole('button', { name: 'Annuler' }).click()
  await expect(fiche.getByRole('status')).toHaveText('Annulé.')
  await expect(parts.first()).toBeFocused()
  await expect(parts.first()).not.toContainText('sortie')
})

test('corriger le jour de cuisson puis retirer une part, au clavier : 44 px et aucune violation axe dans le menu et les jours', async ({ page, browserName }, testInfo) => {
  await page.goto(`/frigo/plat/${CURRY.dish.dish_id}`)
  const fiche = page.getByRole('dialog', { name: 'Curry de lentilles' })
  await page.evaluate(() => document.fonts.ready)
  await fiche.getByRole('button', { name: 'Corriger' }).press('Enter')

  await expect(fiche.getByRole('heading', { name: 'Corriger quoi ?' })).toBeFocused()
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  await fiche.getByRole('button', { name: 'Le jour de cuisson' }).press('Enter')

  await expect(fiche.getByRole('heading', { name: 'Combien ?' })).toBeFocused()
  const jours = fiche.getByRole('group', { name: 'Cuisinées quel jour ?' })
  await expect(jours.getByRole('button')).toHaveText(['mercredi 11', 'mardi 10', 'lundi 9', 'dimanche 8', 'samedi 7', 'vendredi 6'])
  await expect(fiche.getByRole('button', { name: 'Corriger 2 parts' })).toHaveAttribute('aria-disabled', 'true')
  await jours.getByRole('button', { name: 'mercredi 11' }).press('Enter')
  await expect(jours.getByRole('button', { name: 'mercredi 11' })).toHaveAttribute('aria-pressed', 'true')
  expect(await pasDeDebordement(page)).toBe(true)
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  if (browserName !== 'webkit') await page.screenshot({ path: testInfo.outputPath('fiche-corriger.png') })

  const correction = page.waitForRequest((request) => request.url().endsWith('/corrections'))
  await fiche.getByRole('button', { name: 'Corriger 2 parts' }).press('Enter')
  expect((await correction).postDataJSON()).toEqual({
    parts: CURRY.portions.slice(2).map(({ portion_id, version }) => ({ portion_id, version })),
    cooked_on: '2026-11-11',
  })
  await expect(fiche.getByRole('status')).toHaveText('C’est corrigé.')
  await expect(fiche.locator('[data-dish-dates]')).toContainText('Cuisinées mercredi 11')
  await expect(fiche.getByRole('button', { name: 'Annuler' })).toHaveCount(0)

  await fiche.getByRole('button', { name: 'Corriger' }).press('Enter')
  await fiche.getByRole('button', { name: 'Il y en a moins' }).press('Enter')
  await expect(fiche.getByText('Je la retire de lundi soir.')).toBeVisible()
  const retrait = page.waitForRequest((request) => request.url().endsWith('/removals'))
  await fiche.getByRole('button', { name: 'Retirer 1 part' }).press('Enter')
  expect((await retrait).postDataJSON()).toEqual({ parts: [{ portion_id: CURRY.portions[0]!.portion_id, version: 1 }], reason: 'fewer' })
  await expect(fiche.getByRole('status')).toHaveText('Une part retirée.')
  await expect(fiche.getByRole('list', { name: 'Les parts' }).getByRole('listitem')).toHaveCount(3)
  await expect(fiche.getByRole('button', { name: 'Annuler' })).toHaveCount(0)
})

test('la fiche d’un plat ouverte par son adresse se ferme sur le frigo', async ({ page }, testInfo) => {
  await page.goto(`/frigo/plat/${CURRY.dish.dish_id}`)
  const fiche = page.getByRole('dialog', { name: 'Curry de lentilles' })
  await fiche.getByRole('button', { name: 'Fermer' }).click()
  await expect(fiche).toBeHidden()
  await expect(page).toHaveURL('/frigo')
  await expect(testInfo.project.name === 'pc' ? page.getByRole('region', { name: 'Frigo' }) : page.getByRole('tab', { name: 'Frigo', selected: true })).toBeVisible()
})

test('arrivé par le rappel « À sortir », l’écran le dit à l’API', async ({ page }) => {
  const lecture = page.waitForRequest((request) => new URL(request.url()).pathname === '/api/v1/me/fridge')
  await page.goto('/frigo?depuis=rappel-a-sortir')
  expect(new URL((await lecture).url()).searchParams.get('arrival')).toBe('take_out_reminder')
})

test.describe('mouvement réduit', () => {
  test.use({ reducedMotion: 'reduce' })

  test('la porte est ouverte d’emblée', async ({ page }) => {
    await page.goto('/frigo')
    await expect(page.locator('[data-door]')).toBeAttached()
    // Lu une seule fois, sans attendre : une porte qui s'ouvrirait après coup échoue ici.
    expect(await page.locator('[data-door]').getAttribute('data-open')).toBe('true')
  })
})
