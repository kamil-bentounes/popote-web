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
  custom_name: null,
  name_version: 0,
  seats: 2,
  members: [
    { id: 'p1', first_name: 'Sam', role: 'owner', is_me: true, color_slot: 1 },
    { id: 'p2', first_name: 'Léa', role: 'member', is_me: false, color_slot: 2 },
  ],
}
const appareil = (code: string, owned: boolean, capacity: number | null, defaultCapacity = 1) => ({ code, owned, capacity, default_capacity: defaultCapacity })
const CUISINE: { version: number; configured: boolean; supplement: object | null; appliances: ReturnType<typeof appareil>[] } = {
  version: 3,
  configured: true,
  supplement: { food_id: 'a2', name: 'Skyr', protein_100g: 10 },
  appliances: [
    appareil('air_fryer', false, null),
    appareil('autocuiseur', false, null),
    appareil('batteur', false, null),
    appareil('blender', false, null),
    appareil('four', true, 2, 2),
    appareil('micro_ondes', true, 1),
    appareil('plaques', true, 4, 4),
    appareil('robot_cuiseur', false, null),
  ],
}
const aliment = (id: string, name: string, protein: number) => ({ id, name, per_100g: { kcal: 100, protein_g: protein }, unit: 'g', unit_g: 1, source: 'manual' })
const PRODUITS = { items: [aliment('a1', 'Blanc de poulet', 25), aliment('a2', 'Skyr', 10)], next_cursor: null }

/** L'API de ces essais n'existe pas (le relais rend sa `502`) : elle répond ici. `moi` dit si la personne a un foyer. */
async function simuleLApi(page: Page, moi: object = SAM) {
  await page.route('**/api/**', async (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname === '/api/v1/me') return route.fulfill({ json: moi })
    if (pathname === '/api/v1/household') return route.fulfill({ json: FOYER })
    if (pathname === '/api/v1/push-config') return route.fulfill({ json: { enabled: false, public_key: null } })
    if (pathname === '/api/v1/me/push-subscriptions') return route.fulfill({ json: { items: [], next_cursor: null } })
    if (pathname === '/api/v1/me/push-settings') return route.fulfill({ json: { items: [] } })
    if (pathname === '/api/v1/household/kitchen') return route.fulfill({ json: CUISINE })
    if (pathname === '/api/v1/me/placement-settings') return route.fulfill({ json: { fill_meals: null } })
    if (pathname === '/api/v1/foods') return route.fulfill({ json: PRODUITS })
    if (pathname === '/api/v1/me/preferences') return route.fulfill({ json: { person: { speak_replies: false }, device: { hands_free: false } } })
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

test('la cuisine : les pastilles des appareils, « … » règle le four, le complément ; le focus revient à ce qui a ouvert la feuille', async ({ page }) => {
  await simuleLApi(page)
  let cuisine = CUISINE
  // Ce que l'API écrirait : le four prend ce qui est demandé, le complément devient « Aucun ».
  await page.route('**/api/v1/household/kitchen/**', async (route) => {
    const corps = route.request().postDataJSON() as { owned?: boolean; capacity?: number; food_id?: null }
    cuisine = route.request().url().endsWith('/supplement')
      ? { ...cuisine, version: cuisine.version + 1, supplement: null }
      : { ...cuisine, version: cuisine.version + 1, appliances: cuisine.appliances.map((un) => (un.code === 'four' ? { ...un, capacity: corps.capacity ?? null } : un)) }
    await route.fulfill({ json: { ...cuisine, patch: { cards: {}, server_now: '2026-11-20T18:00:00Z' } } })
  })
  await page.goto('/reglages/cuisine')
  const appareils = page.getByRole('region', { name: 'Mes appareils' })
  await expect(appareils.getByRole('button', { pressed: true })).toHaveText(['Four · 2 plats', 'Plaques · 4 feux', 'Micro-ondes'])
  await verifieLaPage(page)
  await photographie(page, 'cuisine.png', { fullPage: true })

  const plus = appareils.getByRole('button', { name: 'Four : combien à la fois ?' })
  await plus.click()
  const feuille = page.getByRole('dialog', { name: 'Four : combien à la fois ?' })
  await feuille.getByRole('textbox').fill('3')
  await feuille.getByRole('textbox').press('Enter')
  await feuille.getByRole('button', { name: 'C’est bon' }).click()
  await expect(feuille).toBeHidden()
  await expect(appareils.getByRole('button', { name: 'Four · 3 plats' })).toHaveAttribute('aria-pressed', 'true')
  await expect(plus).toBeFocused()

  const complement = page.getByRole('region', { name: 'Le complément' })
  const changer = complement.getByRole('button', { name: 'Changer' })
  await changer.click()
  const choix = page.getByRole('dialog', { name: 'Le complément' })
  await expect(choix.getByRole('button', { pressed: true })).toHaveAccessibleName('Skyr 10 g de protéines pour 100 g')
  await verifieLaPage(page)
  await choix.getByRole('button', { name: 'Aucun' }).click()
  await expect(choix).toBeHidden()
  await expect(complement).toContainText('Aucun')
  await expect(changer).toBeFocused()
})

test('Popote et moi : « Popote parle » bascule à la réponse de l’API, « Écouter » dit bonjour avec la voix de l’appareil', async ({ page }) => {
  // La voix de l'appareil, simulée sur chaque moteur (WebKit sous Linux n'en a aucune) et écoutée sans haut-parleur : ce qu'elle dirait
  // est gardé dans la page.
  await page.addInitScript(() => {
    const dites: string[] = []
    class Phrase {
      lang = ''
      voice: SpeechSynthesisVoice | null = null
      text: string
      constructor(text: string) {
        this.text = text
      }
    }
    const voix = { getVoices: (): SpeechSynthesisVoice[] => [], cancel: () => undefined, speak: (phrase: Phrase) => void dites.push(`${phrase.lang} ${phrase.text}`) }
    Object.defineProperty(window, 'speechSynthesis', { value: voix, configurable: true })
    Object.assign(window, { dites, SpeechSynthesisUtterance: Phrase })
  })
  await simuleLApi(page)
  await page.route('**/api/v1/me/preferences/speak_replies', (route) =>
    route.fulfill({ json: { key: 'speak_replies', enabled: true, patch: { cards: {}, server_now: '2026-11-20T18:00:00Z' } } }),
  )
  await page.goto('/reglages/popote')
  const voix = page.getByRole('region', { name: 'Ma voix' })
  const parle = voix.getByRole('switch', { name: 'Popote parle' })
  await expect(parle).toHaveAttribute('aria-checked', 'false')
  await verifieLaPage(page)

  await parle.click()
  await expect(parle).toHaveAttribute('aria-checked', 'true')
  await expect(parle).toBeFocused()
  await photographie(page, 'popote.png', { fullPage: true })

  await voix.getByRole('button', { name: 'Écouter' }).click()
  expect(await page.evaluate(() => (window as unknown as { dites: string[] }).dites)).toEqual(['fr-FR Bonjour Sam !'])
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

test('notre foyer : le nom, les deux avatars, la palette ouverte, à 320 px comme ailleurs ; la couleur choisie revient sur l’avatar', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await simuleLApi(page)
  // Ce que l'API écrirait : Sam prend le ciel, et le foyer relu le dit.
  let foyer = FOYER
  await page.route('**/api/v1/household', (route) => route.fulfill({ json: foyer }))
  await page.route('**/api/v1/household/members/p1/color', async (route) => {
    foyer = { ...FOYER, members: FOYER.members.map((membre) => (membre.id === 'p1' ? { ...membre, color_slot: 3 } : membre)) }
    await route.fulfill({ json: { colors: foyer.members.map((membre) => ({ member_id: membre.id, color_slot: membre.color_slot })), patch: { cards: {}, server_now: '2026-11-20T18:00:00Z' } } })
  })
  await page.goto('/reglages/foyer')
  await expect(page.getByRole('heading', { name: 'Notre foyer', level: 1 })).toBeVisible()
  await expect(page.getByTestId('nom-du-foyer')).toHaveText('Foyer Sam et Léa')
  await verifieLaPage(page)

  const avatar = page.getByRole('button', { name: 'Changer la couleur de Sam' })
  await avatar.click()
  const palette = page.getByRole('group', { name: 'La couleur de Sam' })
  await expect(palette.getByRole('button')).toHaveCount(6)
  await verifieLaPage(page)
  await photographie(page, 'foyer-palette.png', { fullPage: true })
  await palette.getByRole('button', { name: 'Ciel' }).click()
  await expect(palette).toBeHidden()
  await expect(avatar).toBeFocused()
  await expect(avatar.locator('.avatar')).toHaveClass(/avatar--ciel/)
})
