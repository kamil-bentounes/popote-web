import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { CONTROLES } from './banc.ts'
import { expect, test } from './garde.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const PROBLEME = 'application/problem+json'
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Sam et Léa' } }
const FOYER = {
  id: 'f1',
  name: 'Sam et Léa',
  seats: 2,
  members: [
    { id: 'p1', first_name: 'Sam', role: 'owner', is_me: true },
    { id: 'p2', first_name: 'Léa', role: 'member', is_me: false },
  ],
}

/** L'API de ces essais n'existe pas (le relais rend sa `502`) : elle répond ici. `moi` dit si la personne a un foyer. */
async function simuleLApi(page: Page, moi: object = SAM) {
  await page.route('**/api/**', async (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname === '/api/v1/me') return route.fulfill({ json: moi })
    if (pathname === '/api/v1/household') return route.fulfill({ json: FOYER })
    if (pathname === '/api/v1/push-config') return route.fulfill({ json: { enabled: false, public_key: null } })
    if (pathname === '/api/v1/me/push-subscriptions') return route.fulfill({ json: { items: [], next_cursor: null } })
    if (pathname === '/api/v1/me/push-settings') return route.fulfill({ json: { items: [] } })
    return route.fulfill({ status: 404, contentType: PROBLEME, json: { title: 'x', code: 'introuvable' } })
  })
}

async function pose(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)
}

/** Une page posée : aucune violation axe, aucun défilement horizontal, et toute zone touchable fait 44 px au moins. */
async function verifieLaPage(page: Page) {
  await pose(page)
  const { violations } = await new AxeBuilder({ page }).withTags(BALISES).analyze()
  expect(violations).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'aucun défilement horizontal').toBe(true)
  const tropPetits = await page.locator(CONTROLES).evaluateAll((elements) =>
    elements
      .map((element) => ({ nom: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName, boite: element.getBoundingClientRect() }))
      .filter(({ nom, boite }) => nom !== 'Aller au contenu' && boite.width > 0 && (boite.height < 44 || boite.width < 44))
      .map(({ nom, boite }) => `${nom} ${Math.round(boite.width)}×${Math.round(boite.height)}`),
  )
  expect(tropPetits).toEqual([])
}

/**
 * La capture d'une page posée, pour la relecture. Sous WebKit, Playwright pose avant toute capture un `<style>` en ligne (pour caler les
 * animations) que la CSP refuse et que la garde relève : la capture n'y est pas prise, celles de Chromium suffisent à la relecture.
 */
async function photographie(page: Page, fichier: string, { fullPage = false } = {}) {
  await pose(page)
  if (page.context().browser()?.browserType().name() === 'webkit') return
  await page.screenshot({ path: test.info().outputPath(fichier), fullPage, animations: 'disabled' })
}

const cartes = (page: Page) => page.getByRole('list', { name: 'Ce qui se règle' }).getByRole('link')

test.use({ serviceWorkers: 'block' })

test('les réglages : six cartes deux par ligne, les trois lignes au-dessus de la barre, aucune violation axe, des zones de 44 px', async ({ page }) => {
  await simuleLApi(page)
  await page.goto('/reglages')
  await expect(page.getByRole('heading', { name: 'Réglages', level: 1 })).toBeVisible()
  await expect(cartes(page)).toHaveCount(6)
  await verifieLaPage(page)
  const boites = await cartes(page).evaluateAll((liens) => liens.map((lien) => lien.getBoundingClientRect()))
  for (const rang of [0, 2, 4]) {
    expect(boites[rang]!.top, `les cartes ${rang + 1} et ${rang + 2} sur une même ligne`).toBe(boites[rang + 1]!.top)
    expect(boites[rang]!.right).toBeLessThan(boites[rang + 1]!.left)
  }
  // La barre « Parle-moi » ne couvre pas « À propos », une fois l'écran défilé jusqu'en bas.
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  const barre = (await page.getByRole('button', { name: 'Parle-moi, ou écris' }).boundingBox())!
  const aPropos = (await page.getByRole('link', { name: 'À propos' }).boundingBox())!
  expect(aPropos.y + aPropos.height).toBeLessThanOrEqual(barre.y)
  await page.evaluate(() => scrollTo(0, 0))
  await photographie(page, 'reglages.png')
})

test('à 320 px, aucune carte ne déborde : les noms passent à la ligne', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await simuleLApi(page)
  await page.goto('/reglages')
  await expect(cartes(page)).toHaveCount(6)
  await verifieLaPage(page)
  const debordent = await cartes(page).evaluateAll((liens) => liens.filter((lien) => lien.scrollWidth > lien.clientWidth || lien.scrollHeight > lien.clientHeight).map((lien) => lien.textContent))
  expect(debordent).toEqual([])
})

test('un sujet : le retour aux réglages ; sur un grand écran, les sujets en colonne à gauche, le sien en couleur', async ({ page }, info) => {
  await simuleLApi(page)
  await page.goto('/reglages/cuisine')
  await expect(page.getByRole('heading', { name: 'La cuisine', level: 1 })).toBeVisible()
  await verifieLaPage(page)
  const sujets = page.getByRole('navigation', { name: 'Réglages' })
  if (info.project.name === 'pc') {
    await expect(sujets.getByRole('link', { name: 'La cuisine' })).toHaveAttribute('aria-current', 'page')
    const colonne = (await sujets.boundingBox())!
    const titre = (await page.getByRole('heading', { name: 'La cuisine', level: 1 }).boundingBox())!
    expect(colonne.x + colonne.width).toBeLessThan(titre.x)
    await photographie(page, 'sujet-pc.png')
  } else {
    await expect(sujets).toBeHidden()
  }
  await page.getByRole('link', { name: 'Retour' }).click()
  await expect(page).toHaveURL(/\/reglages$/)
  await expect(page.getByRole('heading', { name: 'Réglages', level: 1 })).toBeVisible()
})

test('sans foyer : « Notifications » et « Aide et bugs » seulement, et « Mes données » s’ouvre', async ({ page }) => {
  await simuleLApi(page, { ...SAM, household: null })
  await page.goto('/reglages')
  await expect(cartes(page)).toHaveText(['Notifications', 'Aide et bugs'])
  await verifieLaPage(page)
  await page.getByRole('link', { name: 'Mes données' }).click()
  await expect(page.getByRole('heading', { name: 'Mes données', level: 1 })).toBeVisible()
  await expect(page).toHaveURL(/\/reglages\/donnees$/)
})
