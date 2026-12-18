import AxeBuilder from '@axe-core/playwright'
import type { Locator, Page } from '@playwright/test'
import { CONTROLES } from './banc.ts'
import { expect, expectNoHorizontalScroll, test } from './garde.ts'
import { anneauAuClavier, HALO_JAUNE } from './aides/anneau.ts'
import { NO_GOALS } from './aides/objectifs.ts'
import { isClearOfPopote, QUIET_POPOTE } from './aides/popote.ts'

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
// L'état des cartes (R1), avec leurs lignes les plus longues : un changement d'objectifs en attente, trois appareils et le complément,
// les deux choses d'« Aide et bugs ».
const ETAT = {
  cards: {
    goals: { state: 'set', energy_kcal: 2200, protein_g: 160, pending: { effective_from: '2026-11-21' } },
    notifications: { state: 'other_device', devices_activated: 1 },
    kitchen: { state: 'set', appliances: ['four', 'micro_ondes', 'plaques'], supplement: { name: 'Skyr' } },
    household: { state: 'alone' },
    popote: null,
    help: { open_reports: 1, fixed_unseen: 1 },
  },
  dots: { to_set: ['notifications'], green: ['help'] },
}
const aliment = (id: string, name: string, protein: number, unit = 'g', unitWeight = 1) => ({
  id,
  name,
  per_100g: { kcal: 100, protein_g: protein },
  unit,
  unit_g: unitWeight,
  source: 'manual',
  version: 1,
  eligible_as_supplement: protein > 0,
})
const PRODUITS = {
  items: [aliment('a1', 'Blanc de poulet', 25), aliment('a2', 'Skyr', 10, 'pot', 125), aliment('a3', 'Pain de mie', 9, 'tranche', 25)],
  next_cursor: null,
}

// Le registre tel que le rend popote-api #534 : ses dix-huit lignes, pour éprouver la mise en page du tableau à sa vraie longueur.
const garde = (thing: string, unit: string, value: number | null, onDeletion: string) => ({
  thing,
  duration: { unit, value },
  on_account_deletion: onDeletion,
  in_backups_days: onDeletion === 'erased_now' ? 30 : null,
})
const REGISTRE = {
  items: [
    garde('meals_and_settings', 'until_account_deletion', null, 'erased_now'),
    garde('goals_and_history', 'until_account_deletion', null, 'erased_now'),
    garde('facts_and_habits', 'until_account_deletion', null, 'erased_now'),
    garde('popote_thread', 'days', 30, 'erased_now'),
    garde('words_to_popote', 'days', 2, 'erased_now'),
    garde('usage_counter', 'months', 13, 'anonymised'),
    garde('bug_report_images', 'until_closed_plus_days', 0, 'erased_now'),
    garde('closed_bug_report_texts', 'until_closed_plus_days', 90, 'erased_now'),
    garde('household_data', 'while_household_exists', null, 'stays_with_household'),
    garde('bank_operations', 'months', 12, 'stays_with_household'),
    garde('photos_read', 'until_read_end', null, 'not_applicable'),
    garde('capture_photos', 'days', 30, 'stays_with_household'),
    garde('signed_in_device', 'days', 90, 'erased_now'),
    garde('sent_notifications', 'days', 3, 'erased_now'),
    garde('abandoned_notifications', 'days', 30, 'erased_now'),
    garde('model_call_log', 'days', 90, 'anonymised'),
    garde('account_after_departure', 'days', 30, 'not_applicable'),
    garde('forgotten_snapshot', 'days', 1, 'erased_now'),
  ],
}
const NOUVEAUTES = {
  api_version: 'abc123',
  news: [
    { id: 'telecharger', date: '2026-12-12', text: 'Tu peux télécharger toutes tes données, depuis Réglages.' },
    { id: 'retirer', date: '2026-11-30', text: 'Tu peux retirer l’autre personne du foyer.' },
    { id: 'quitter', date: '2026-11-02', text: 'Tu peux quitter ton foyer.' },
  ],
}

// La limite de Popote : le jour sous le seuil (jaune), le mois loin de lui.
const LIMITE = {
  available: true,
  mode: 'normal',
  cause: null,
  back_at: null,
  remaining_day_pct: 12,
  remaining_month_pct: 64,
  day_back_at: '2026-11-21T05:00:00Z',
  month_back_at: '2026-12-01T05:00:00Z',
  warn_below_pct: 20,
}

/** L'API de ces essais n'existe pas (le relais rend sa `502`) : elle répond ici. `moi` dit si la personne a un foyer. */
async function simuleLApi(page: Page, moi: object = SAM) {
  await page.route('**/api/**', async (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname === '/api/v1/me') return route.fulfill({ json: moi })
    if (pathname === '/api/v1/household') return route.fulfill({ json: FOYER })
    if (pathname === '/api/v1/me/settings') return route.fulfill({ json: ETAT })
    if (pathname === '/api/v1/push-config') return route.fulfill({ json: { enabled: false, public_key: null } })
    if (pathname === '/api/v1/me/push-subscriptions') return route.fulfill({ json: { items: [], next_cursor: null } })
    if (pathname === '/api/v1/me/push-settings') return route.fulfill({ json: { items: [] } })
    if (pathname === '/api/v1/household/kitchen') return route.fulfill({ json: CUISINE })
    if (pathname === '/api/v1/me/placement-settings') return route.fulfill({ json: { fill_meals: null } })
    if (pathname === '/api/v1/foods') return route.fulfill({ json: PRODUITS })
    if (pathname === '/api/v1/me/preferences') return route.fulfill({ json: { person: { speak_replies: false }, device: { hands_free: false } } })
    if (pathname === '/api/v1/assistant/limite') return route.fulfill({ json: LIMITE })
    if (pathname === '/api/v1/me/remembered') return route.fulfill({ json: { total: 0, genres: [] } })
    if (pathname === '/api/v1/assistant/faits') return route.fulfill({ json: { facts: [] } })
    if (pathname === '/api/v1/me/habits') return route.fulfill({ json: { items: [], next_cursor: null } })
    if (pathname === '/api/v1/me/data-retention') return route.fulfill({ json: REGISTRE })
    if (pathname === '/api/v1/about') return route.fulfill({ json: NOUVEAUTES })
    if (pathname === '/api/v1/me/bug-reports') return route.fulfill({ json: { items: [], next_cursor: null } })
    if (pathname in QUIET_POPOTE) return route.fulfill({ json: QUIET_POPOTE[pathname] })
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
  await expectNoHorizontalScroll(page)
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

/**
 * Une feuille dont le contenu commence par une boîte (un bouton, un champ) s'aère sous son titre : la boîte ne colle pas au titre, et le
 * halo de focus d'un bouton (11 px) ne le mange pas.
 */
async function titreAere(feuille: Locator) {
  const ecart = await feuille.evaluate((dialogue) => {
    const titre = dialogue.querySelector('h2')!
    return Math.round(titre.nextElementSibling!.getBoundingClientRect().top - titre.getBoundingClientRect().bottom)
  })
  expect(ecart, `l’air sous « ${await feuille.getByRole('heading').textContent()} »`).toBeGreaterThanOrEqual(12)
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
  // Popote ne couvre pas « À propos », une fois l'écran défilé jusqu'en bas.
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  expect(await isClearOfPopote(page, (await page.getByRole('link', { name: 'À propos' }).boundingBox())!)).toBe(true)
  await page.evaluate(() => scrollTo(0, 0))
  await photographie(page, 'reglages.png')
})

/** Les cartes dont le nom ou la ligne d'état passe sous leur signe ou sous leur point. */
const chevauchent = (liens: Locator) =>
  liens.evaluateAll((elements) =>
    elements
      .filter((lien) => {
        const signe = lien.querySelector('.carte-reglage-signe')!
        const point = lien.querySelector('.carte-reglage-point')
        const texte = document.createRange()
        texte.setStartAfter(signe)
        if (point === null) texte.setEnd(lien, lien.childNodes.length)
        else texte.setEndBefore(point)
        const sous = signe.getBoundingClientRect()
        const aGauche = point?.getBoundingClientRect()
        return [...texte.getClientRects()]
          .filter((boite) => boite.width > 0)
          .some((boite) => (boite.top < sous.bottom && boite.left < sous.right) || (aGauche !== undefined && boite.top < aGauche.bottom && boite.right > aGauche.left))
      })
      .map((lien) => lien.textContent),
  )

test('à 320 px, aucune carte ne déborde : les noms et les lignes d’état passent à la ligne', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await simuleLApi(page)
  await page.goto('/reglages')
  await expect(cartes(page)).toHaveCount(6)
  await expect(cartes(page).first()).toContainText('dès demain')
  await verifieLaPage(page)
  const debordent = await cartes(page).evaluateAll((liens) => liens.filter((lien) => lien.scrollWidth > lien.clientWidth || lien.scrollHeight > lien.clientHeight).map((lien) => lien.textContent))
  expect(debordent).toEqual([])
  // Aucune ligne d'état n'est coupée : « dès demain » se lit en entier.
  const coupees = await cartes(page).locator('.carte-reglage-etat').evaluateAll((lignes) => lignes.filter((ligne) => ligne.scrollWidth > ligne.clientWidth).map((ligne) => ligne.textContent))
  expect(coupees).toEqual([])
  expect(await chevauchent(cartes(page))).toEqual([])
  // Un nom plus large que la carte (« Notifications ») se coupe là où le navigateur met un trait d'union, jamais au milieu d'une syllabe sans trait.
  const coupesSansTrait = await cartes(page).evaluateAll((liens) =>
    liens.flatMap((lien) => {
      const nom = [...lien.childNodes].find((noeud) => noeud.nodeType === Node.TEXT_NODE && noeud.textContent!.trim() !== '')!
      if (getComputedStyle(lien).hyphens === 'auto') return []
      return [...nom.textContent!.matchAll(/\S+/g)]
        .filter((mot) => {
          const etendue = document.createRange()
          etendue.setStart(nom, mot.index)
          etendue.setEnd(nom, mot.index + mot[0].length)
          return new Set([...etendue.getClientRects()].filter((boite) => boite.width > 0).map((boite) => Math.round(boite.top))).size > 1
        })
        .map((mot) => mot[0])
    }),
  )
  expect(coupesSansTrait).toEqual([])
})

test('notre foyer : un prénom de 30 lettres passe à la ligne, et les deux avatars restent dans la carte', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await simuleLApi(page)
  const membres = [{ ...FOYER.members[0], first_name: 'Wolfeschlegelsteinhausenberger' }, FOYER.members[1]]
  await page.route('**/api/v1/household', (route) => route.fulfill({ json: { ...FOYER, members: membres } }))
  await page.goto('/reglages/foyer')
  const avatars = page.getByRole('button', { name: /^Changer la couleur/ })
  await expect(avatars).toHaveCount(2)
  const carte = (await page.locator('.bloc', { has: avatars.first() }).boundingBox())!
  for (const avatar of await avatars.all()) {
    const boite = (await avatar.boundingBox())!
    expect(boite.x, 'à droite du bord gauche de la carte').toBeGreaterThanOrEqual(carte.x)
    expect(boite.x + boite.width, 'à gauche du bord droit de la carte').toBeLessThanOrEqual(carte.x + carte.width)
  }
  await verifieLaPage(page)
})

test('un sujet : le retour aux réglages ; sur un grand écran, les sujets en colonne à gauche, le sien en couleur', async ({ page }, info) => {
  await simuleLApi(page)
  await page.goto('/reglages/cuisine')
  await expect(page.getByRole('heading', { name: 'La cuisine', level: 1 })).toBeVisible()
  await verifieLaPage(page)
  const sujets = page.getByRole('navigation', { name: 'Réglages' })
  if (info.project.name === 'pc') {
    await expect(sujets.getByRole('link', { name: 'La cuisine' })).toHaveAttribute('aria-current', 'page')
    await expect(sujets.getByRole('link', { name: 'La cuisine' })).toContainText('Skyr')
    expect(await chevauchent(sujets.locator('.carte-reglage'))).toEqual([])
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

test('de 899 à 900 px, puis jusqu’à 1440 px : le sujet ouvert reste le même, et la colonne des sujets n’apparaît qu’avec la place', async ({ page }) => {
  await simuleLApi(page)
  await page.setViewportSize({ width: 899, height: 800 })
  await page.goto('/reglages/cuisine')
  const titre = page.getByRole('heading', { name: 'La cuisine', level: 1 })
  const sujets = page.getByRole('navigation', { name: 'Réglages' })
  await expect(titre).toBeVisible()
  await expect(sujets).toBeHidden()

  await page.setViewportSize({ width: 900, height: 800 })
  await expect(page.getByRole('region', { name: 'Popote' })).toBeVisible()
  await expect(sujets).toBeHidden()
  await expect(titre).toBeVisible()
  await expect(page).toHaveURL(/\/reglages\/cuisine$/)

  await page.setViewportSize({ width: 1440, height: 800 })
  await expect(sujets).toBeVisible()
  await expect(sujets.getByRole('link', { name: 'La cuisine' })).toHaveAttribute('aria-current', 'page')
  await expect(titre).toBeVisible()
  await expect(page).toHaveURL(/\/reglages\/cuisine$/)
  await verifieLaPage(page)

  await page.setViewportSize({ width: 899, height: 800 })
  await expect(sujets).toBeHidden()
  await expect(titre).toBeVisible()
  await expect(page).toHaveURL(/\/reglages\/cuisine$/)
})

test('de 900 à 1440 px, à côté de Popote, un sujet garde au moins 320 px : son titre tient, et les sujets ne le serrent pas', async ({ page }) => {
  await simuleLApi(page)
  await page.goto('/reglages/notifications')
  const titre = page.getByRole('heading', { name: 'Notifications', level: 1 })
  await expect(titre).toBeVisible()
  const sujets = page.getByRole('navigation', { name: 'Réglages' })
  for (const largeur of [900, 960, 1024, 1100, 1200, 1440]) {
    await page.setViewportSize({ width: largeur, height: 800 })
    await pose(page)
    const { clientWidth, scrollWidth } = await titre.evaluate((element) => ({ clientWidth: element.clientWidth, scrollWidth: element.scrollWidth }))
    expect(clientWidth, `à ${largeur} px`).toBeGreaterThanOrEqual(320)
    expect(scrollWidth, `à ${largeur} px`).toBeLessThanOrEqual(clientWidth)
    if (await sujets.isVisible()) {
      const colonne = (await sujets.boundingBox())!
      expect(colonne.x + colonne.width, `à ${largeur} px`).toBeLessThan((await titre.boundingBox())!.x)
    }
  }
  await expect(sujets).toBeVisible()
  await verifieLaPage(page)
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
  await titreAere(feuille)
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
  await titreAere(choix)
  await choix.getByRole('button', { name: 'Aucun' }).click()
  await expect(choix).toBeHidden()
  await expect(complement).toContainText('Aucun')
  await expect(changer).toBeFocused()
})

test('nos produits : une ligne corrigée, le complément qui ne se retire pas, un retrait ; le focus suit la ligne', async ({ page }) => {
  await simuleLApi(page)
  const corrections: unknown[] = []
  // Ce que l'API écrirait : la correction rend le produit à sa version suivante, le retrait ne rend rien.
  await page.route('**/api/v1/foods/*', async (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1)
    if (route.request().method() === 'DELETE') return route.fulfill({ status: 204 })
    const corps = route.request().postDataJSON() as { kcal?: number }
    corrections.push(corps)
    const lu = PRODUITS.items.find((un) => un.id === id)!
    return route.fulfill({ json: { ...lu, version: lu.version + 1, per_100g: { ...lu.per_100g, kcal: corps.kcal ?? lu.per_100g.kcal } } })
  })
  await page.goto('/reglages/cuisine')
  const produits = page.getByRole('region', { name: 'Nos produits' })
  const ligne = (nom: string) => produits.getByRole('button', { name: new RegExp(`^${nom}`) })
  await expect(ligne('Skyr')).toContainText('1 pot, c’est 125 g')

  await ligne('Blanc de poulet').click()
  const feuille = page.getByRole('dialog', { name: 'Blanc de poulet' })
  await feuille.getByRole('textbox', { name: 'Calories pour 100 g' }).fill('120')
  await verifieLaPage(page)
  await titreAere(feuille)
  await feuille.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(feuille).toBeHidden()
  expect(corrections).toEqual([{ kcal: 120 }])
  await expect(ligne('Blanc de poulet')).toContainText('120 kcal')
  await expect(ligne('Blanc de poulet')).toBeFocused()

  await ligne('Skyr').click()
  const complement = page.getByRole('dialog', { name: 'Skyr' })
  await complement.getByRole('button', { name: 'Retirer ce produit' }).click()
  await expect(complement.getByRole('alert')).toHaveText('C’est ton complément. Choisis-en un autre d’abord.')
  await complement.getByRole('button', { name: 'Annuler' }).click()
  await expect(ligne('Skyr')).toBeFocused()

  await ligne('Pain de mie').click()
  const pain = page.getByRole('dialog', { name: 'Pain de mie' })
  await pain.getByRole('button', { name: 'Retirer ce produit' }).click()
  await expect(pain.getByRole('button', { name: 'Garder' })).toBeFocused()
  await pain.getByRole('button', { name: 'Retirer', exact: true }).click()
  await expect(pain).toBeHidden()
  await expect(ligne('Pain de mie')).toHaveCount(0)
  await expect(ligne('Skyr')).toBeFocused()
})

test('ce que j’ai retenu : « Voir » depuis la cuisine, une croix oublie, « Annuler » remet, le focus suit', async ({ page }) => {
  await simuleLApi(page)
  const POIDS = [
    { id: 'u1', genre: 'unit_weight', scope: 'household', food_id: 'a3', food_name: 'Yaourt nature', unit: 'pot', grams: 125, kind: 'container', in_use: false },
    { id: 'u2', genre: 'unit_weight', scope: 'household', food_id: 'a4', food_name: 'Oignon', unit: 'pièce', grams: 110, kind: 'piece', in_use: false },
  ]
  // Le mot d'une recette se lit tel que le foyer l'a écrit (`word`), pas sous sa forme comparable (`term`).
  const MOTS = [{ id: 'w1', genre: 'ingredient_word', scope: 'household', term: 'creme', word: 'Crème', food_id: 'a5', food_name: 'Crème liquide 30 %' }]
  // L'API rend les rayons par leur code, comme sur la liste de courses.
  const RAYONS = [{ id: 'm1', genre: 'aisle_order', scope: 'household', store_name: 'Le marché', aisles: ['chilled', 'dry_savory'] }]
  let oublie: string | null = null
  // Ce que l'API rendrait : la croix retire la chose, « Annuler » la remet.
  await page.route('**/api/v1/me/remembered**', (route) => {
    const { pathname } = new URL(route.request().url())
    const poids = POIDS.filter(({ id }) => id !== oublie)
    if (pathname.endsWith('/unit_weight')) return route.fulfill({ json: { items: poids, next_cursor: null } })
    if (pathname.endsWith('/ingredient_word')) return route.fulfill({ json: { items: MOTS, next_cursor: null } })
    if (pathname.endsWith('/aisle_order')) return route.fulfill({ json: { items: RAYONS, next_cursor: null } })
    const genres = [
      { genre: 'unit_weight', scope: 'household', count: poids.length, can_forget_all: false },
      { genre: 'ingredient_word', scope: 'household', count: 1, can_forget_all: false },
      { genre: 'aisle_order', scope: 'household', count: 1, can_forget_all: true },
    ]
    return route.fulfill({ json: { total: poids.length + 2, genres } })
  })
  await page.route('**/api/v1/me/forgettings**', (route) => {
    if (route.request().method() === 'DELETE') {
      oublie = null
      return route.fulfill({ status: 204 })
    }
    const corps = route.request().postDataJSON() as { id: string; item_id: string }
    oublie = corps.item_id
    return route.fulfill({ status: 201, json: { id: corps.id, count: 1, undo_until: '2026-11-20T18:00:10Z' } })
  })
  await page.goto('/reglages/cuisine')
  const resume = page.getByRole('region', { name: 'Ce que j’ai retenu' })
  await expect(resume).toContainText('4 choses')
  await resume.getByRole('link', { name: 'Voir ce que j’ai retenu' }).click()
  await expect(page.getByRole('heading', { name: 'Ce que j’ai retenu', level: 1 })).toBeVisible()
  const deVous = page.getByRole('region', { name: 'De vous' })
  await expect(deVous.getByRole('listitem')).toHaveText([
    'Yaourt nature : 1 pot, c’est 125 g',
    'Oignon : 1 pièce, c’est 110 g',
    'Crème, c’est Crème liquide 30 %',
    'Le marché : Frais, puis Épicerie salée',
  ])
  await verifieLaPage(page)
  await photographie(page, 'retenu.png', { fullPage: true })

  await deVous.getByRole('button', { name: 'Oublier « Yaourt nature : 1 pot, c’est 125 g »' }).click()
  await expect(deVous.getByText('Yaourt nature')).toBeHidden()
  await expect(deVous.getByRole('button', { name: 'Oublier « Oignon : 1 pièce, c’est 110 g »' })).toBeFocused()
  await verifieLaPage(page)
  await page.getByRole('button', { name: 'Annuler' }).click()
  await expect(deVous.getByRole('button', { name: 'Oublier « Yaourt nature : 1 pot, c’est 125 g »' })).toBeFocused()
  await expect(page.getByRole('button', { name: 'Annuler' })).toBeHidden()

  await page.getByRole('link', { name: 'Retour à la cuisine' }).click()
  await expect(page).toHaveURL(/\/reglages\/cuisine$/)
})

test('ce que j’ai retenu : la feuille d’une habitude s’aère sous son nom', async ({ page }) => {
  await simuleLApi(page)
  const DESSERT = {
    id: 'h1',
    version: 1,
    name: 'Mon dessert',
    last_used_at: null,
    items: [{ food_id: 'a2', name: 'Skyr', unit: 'g', step: 5, usual_quantity: 150, available: true }],
  }
  await page.route(({ pathname }) => pathname === '/api/v1/me/habits', (route) => route.fulfill({ json: { items: [DESSERT], next_cursor: null } }))
  await page.goto('/reglages/cuisine/retenu')
  await page.getByRole('region', { name: 'De toi' }).getByRole('button', { name: /^Mon dessert/ }).click()
  const feuille = page.getByRole('dialog', { name: 'Mon dessert' })
  await expect(feuille.getByRole('textbox', { name: 'Le nom' })).toHaveValue('Mon dessert')
  await titreAere(feuille)
})

test('une longue liste : « Annuler » reste visible, au-dessus de la barre de Popote', async ({ page }) => {
  await simuleLApi(page)
  const poids = Array.from({ length: 30 }, (_, index) => ({
    id: `u${index}`,
    genre: 'unit_weight',
    scope: 'household',
    food_id: `a${index}`,
    food_name: `Produit ${index + 1}`,
    unit: 'pot',
    grams: 100 + index,
    kind: 'container',
    in_use: false,
  }))
  await page.route('**/api/v1/me/remembered**', (route) =>
    route.request().url().includes('/unit_weight')
      ? route.fulfill({ json: { items: poids, next_cursor: null } })
      : route.fulfill({ json: { total: 30, genres: [{ genre: 'unit_weight', scope: 'household', count: 30, can_forget_all: false }] } }),
  )
  await page.route('**/api/v1/me/forgettings', (route) => {
    const { id } = route.request().postDataJSON() as { id: string }
    return route.fulfill({ status: 201, json: { id, count: 1, undo_until: '2026-11-20T18:00:10Z' } })
  })
  await page.goto('/reglages/cuisine/retenu')
  await page.getByRole('button', { name: 'Oublier « Produit 30 : 1 pot, c’est 129 g »' }).click()
  const annuler = page.getByRole('button', { name: 'Annuler' })
  await expect(annuler).toBeInViewport()
  expect(await isClearOfPopote(page, (await annuler.boundingBox())!)).toBe(true)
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
  expect(await page.evaluate(() => (window as unknown as { dites: string[] }).dites)).toEqual(['fr-FR Bonjour Sam\u202f!'])
})

test('les objectifs d’un membre, à une adresse tapée qui ne nomme personne : la page introuvable, sans rien demander à l’API', async ({ page }) => {
  await simuleLApi(page)
  const demandes: string[] = []
  page.on('request', (requete) => {
    const { pathname } = new URL(requete.url())
    if (pathname.startsWith('/api/v1/household/members/')) demandes.push(pathname)
  })
  await page.goto('/reglages/objectifs/pas-un-id')
  await expect(page.getByRole('heading', { name: 'Page introuvable', level: 1 })).toBeVisible()
  expect(demandes).toEqual([])
})

test('ses propres objectifs, à l’adresse de ceux d’un membre (un lien reçu de l’autre) : « Mes objectifs », qui se règlent', async ({ page }) => {
  await simuleLApi(page)
  const samId = '00000000-0000-4000-8000-00000000000a'
  await page.route('**/api/v1/household', (route) =>
    route.fulfill({ json: { ...FOYER, members: FOYER.members.map((membre) => (membre.is_me ? { ...membre, id: samId } : membre)) } }),
  )
  await page.route('**/api/v1/me/goals', (route) => route.fulfill({ json: NO_GOALS }))
  const demandes: string[] = []
  page.on('request', (requete) => {
    const { pathname } = new URL(requete.url())
    if (pathname.startsWith('/api/v1/household/members/')) demandes.push(pathname)
  })
  await page.goto(`/reglages/objectifs/${samId}`)
  await expect(page.getByRole('heading', { name: 'Mes objectifs', level: 1 })).toBeVisible()
  await expect(page).toHaveURL(/\/reglages\/objectifs$/)
  await expect(page.getByRole('slider').first()).toBeVisible()
  expect(demandes).toEqual([])
})

test('sans foyer : « Notifications » et « Aide et bugs » seulement, et « Mes données » s’ouvre', async ({ page }) => {
  await simuleLApi(page, { ...SAM, household: null })
  await page.goto('/reglages')
  await expect(cartes(page)).toHaveText([/^Notifications /, /^Aide et bugs /])
  await verifieLaPage(page)
  await page.getByRole('link', { name: 'Mes données' }).click()
  await expect(page.getByRole('heading', { name: 'Mes données', level: 1 })).toBeVisible()
  await expect(page).toHaveURL(/\/reglages\/donnees$/)
})

test('les notifications : la carte, les quatre sujets et la cuisine sans interrupteur, la plage et le tableau rappel par rappel', async ({ page }) => {
  await simuleLApi(page)
  const sujets = ['budget', 'fridge', 'week', 'household'].map((world) => ({ world, enabled: true }))
  await page.route('**/api/v1/me/push-settings', (route) => route.fulfill({ json: { items: sujets } }))
  await page.route('**/api/v1/me/push-settings/budget', (route) => route.fulfill({ json: { world: 'budget', enabled: false, patch: { cards: [] } } }))
  await page.goto('/reglages/notifications')
  const region = page.getByRole('region', { name: 'Ce que je t’envoie' })
  await expect(region.getByRole('switch')).toHaveCount(4)
  // Ouvert au clavier : le halo jaune de l'anneau (11 px) déborde du résumé, et le tableau s'en écarte plutôt que d'y passer dessous.
  const resume = page.locator('summary', { hasText: 'Rappel par rappel' })
  expect((await anneauAuClavier(resume)).halo).toContain(HALO_JAUNE)
  await page.keyboard.press('Enter')
  const tableau = page.getByRole('table', { name: 'Rappel par rappel' })
  await expect(tableau.getByRole('row')).toHaveCount(11)
  const [boiteDuResume, boiteDuTableau] = [await resume.boundingBox(), await tableau.boundingBox()]
  expect(boiteDuTableau!.y - (boiteDuResume!.y + boiteDuResume!.height)).toBeGreaterThanOrEqual(11)
  await verifieLaPage(page)

  const budget = region.getByRole('switch', { name: 'Budget' })
  await budget.click()
  await expect(budget).toHaveAttribute('aria-checked', 'false')
  await expect(region.getByText('L’accès à ta banque te préviendra quand même', { exact: false })).toBeVisible()
  await expect(budget).toBeFocused()
  await photographie(page, 'notifications.png', { fullPage: true })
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
  await expect(page.getByTestId('nom-du-foyer')).toHaveText('Sam et Léa')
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

test('notre foyer : un nom de 40 lettres sans espace, permis, reste dans la bulle qui l’annonce', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await simuleLApi(page)
  const long = 'Lesgourmandsdelaruedeslilastroisiemeetag'
  let renomme = false
  await page.route('**/api/v1/household', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fulfill({ json: renomme ? { ...FOYER, name: long, custom_name: long, name_version: 1 } : FOYER })
    renomme = true
    await route.fulfill({ json: { custom_name: long, name_version: 1, patch: { cards: {}, server_now: '2026-11-20T18:00:00Z' } } })
  })
  await page.goto('/reglages/foyer')
  await page.getByRole('button', { name: 'Changer le nom' }).click()
  await page.getByRole('textbox', { name: 'Le nom du foyer' }).fill(long)
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  const bulle = page.getByTestId('bulle-foyer')
  await expect(bulle).toHaveText(`Le foyer s’appelle maintenant ${long}.`)
  const { clientWidth, scrollWidth } = await bulle.evaluate((element) => ({ clientWidth: element.clientWidth, scrollWidth: element.scrollWidth }))
  expect(scrollWidth, 'le nom ne sort pas de la bulle').toBeLessThanOrEqual(clientWidth)
  await expectNoHorizontalScroll(page)
})

test('mes données : les dix-huit lignes du registre lisibles à 320 px, et « Supprimer mon compte » au-dessus de la barre', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await simuleLApi(page)
  await page.goto('/reglages/donnees')
  const tableau = page.getByRole('table', { name: 'Ce que Popote garde' })
  await expect(tableau.getByRole('rowheader')).toHaveCount(18)
  await expect(tableau.getByRole('columnheader')).toHaveText(['La chose', 'Combien de temps', 'Si tu supprimes ton compte'])
  await verifieLaPage(page)
  const debordent = await tableau.getByRole('row').evaluateAll((lignes) => lignes.filter((ligne) => ligne.scrollWidth > ligne.clientWidth).map((ligne) => ligne.textContent))
  expect(debordent).toEqual([])
  await photographie(page, 'donnees.png', { fullPage: true })
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  const barre = (await page.getByRole('button', { name: 'Parle-moi, ou écris' }).boundingBox())!
  const supprimer = (await page.getByRole('link', { name: 'Supprimer mon compte' }).boundingBox())!
  expect(supprimer.y + supprimer.height).toBeLessThanOrEqual(barre.y)
})

test('à propos : « Quoi de neuf » daté, et les licences des polices servies par l’appli', async ({ page }) => {
  await simuleLApi(page)
  await page.goto('/reglages/a-propos')
  await expect(page.getByRole('region', { name: 'Quoi de neuf' }).getByRole('listitem')).toHaveCount(3)
  await expect(page.getByRole('region', { name: 'Quoi de neuf' }).getByRole('listitem').first()).toHaveText('12 décembre 2026Tu peux télécharger toutes tes données, depuis Réglages.')
  await verifieLaPage(page)
  await photographie(page, 'a-propos.png', { fullPage: true })
  for (const police of ['Fredoka', 'Nunito']) {
    const adresse = await page.getByRole('link', { name: `La licence de ${police}` }).getAttribute('href')
    const reponse = await page.request.get(adresse!)
    expect(reponse.status()).toBe(200)
    expect(await reponse.text()).toContain('SIL OPEN FONT LICENSE')
  }
})

// Une vraie image de 1 × 1 : l'aperçu se décode, et passe la CSP (`img-src blob:`).
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

test('signaler un bug à 320 px : dire, relire le ticket, joindre une image choisie, envoyer, le retrouver et y ajouter un mot ; rien sous la barre', async ({ page, browserName }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await simuleLApi(page)
  const envoyes: { report: unknown; image: { type: string | undefined; octets: number } | null } = { report: null, image: null }
  await page.route('**/api/v1/me/sessions?*', (route) => route.fulfill({ json: { items: [{ id: 's1', browser: 'safari', os: 'ios', current: true, created_at: '2026-12-01T10:00:00+01:00', last_seen_at: '2026-12-13T10:00:00+01:00', opened_with: 'code', seat_id: null, cancelled_at: null }], next_cursor: null } }))
  const lignes: { id: string; text_start: string; state: string; created_at: string; state_at: string; fixed_unseen: boolean }[] = []
  const mots: { id: string; author: string; body: string; created_at: string }[] = []
  await page.route(
    (url) => url.pathname === '/api/v1/me/bug-reports',
    async (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: { items: lignes, next_cursor: null } })
      envoyes.report = route.request().postDataJSON()
      const { id, text } = envoyes.report as { id: string; text: string }
      const maintenant = new Date().toISOString()
      lignes.unshift({ id, text_start: text, state: 'received', created_at: maintenant, state_at: maintenant, fixed_unseen: false })
      await route.fulfill({ status: 201, json: { outcome: 'done', report: lignes[0], patch: { cards: { help: { open_reports: 1, fixed_unseen: 0 } } } } })
    },
  )
  await page.route('**/api/v1/me/bug-reports/*', async (route) => {
    const [ligne] = lignes
    const { text } = envoyes.report as { text: string }
    await route.fulfill({ json: { ...ligne, text, screen: 'reglages/aide', app_version: 'abc123', error_refs: [], device_os: 'ios', device_browser: 'safari', messages: mots } })
  })
  await page.route('**/api/v1/me/bug-reports/*/words', async (route) => {
    const { id, text } = route.request().postDataJSON() as { id: string; text: string }
    mots.push({ id, author: 'person', body: text, created_at: new Date().toISOString() })
    await route.fulfill({ status: 201, json: { outcome: 'done', message: mots.at(-1) } })
  })
  await page.route('**/api/v1/me/bug-reports/*/image', async (route) => {
    envoyes.image = { type: await route.request().headerValue('Content-Type') ?? undefined, octets: route.request().postDataBuffer()?.length ?? 0 }
    await route.fulfill({ status: 201, json: { outcome: 'done' } })
  })
  await page.goto('/reglages/aide')
  await expect(page.getByRole('list', { name: 'Comment je t’aide' }).getByRole('listitem')).toHaveCount(2)
  await verifieLaPage(page)
  await page.getByRole('link', { name: 'Signaler un bug' }).click()
  await expect(page.getByText('Mince ! Raconte-moi.')).toBeVisible()
  await page.getByRole('textbox', { name: 'Ce qui s’est passé' }).fill('Le minuteur des lasagnes n’a pas sonné')
  await verifieLaPage(page)
  await page.getByRole('button', { name: 'Continuer' }).click()
  const ticket = page.getByRole('region', { name: 'Signalement' })
  await expect(ticket).toContainText('Safari sur iPhone')
  await page.locator('input[type="file"]').setInputFiles({ name: 'capture.png', mimeType: 'image/png', buffer: PNG })
  // L'aperçu prend la taille de l'image décodée (1 × 1) : il a bien été dessiné.
  await expect(ticket.getByRole('img', { name: 'L’image que tu joins' })).toHaveJSProperty('width', 1)
  await verifieLaPage(page)
  await photographie(page, 'signaler.png', { fullPage: true })
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  const barre = (await page.getByRole('button', { name: 'Parle-moi, ou écris' }).boundingBox())!
  const envoyer = (await page.getByRole('button', { name: 'Envoyer' }).boundingBox())!
  expect(envoyer.y + envoyer.height).toBeLessThanOrEqual(barre.y)
  await page.getByRole('button', { name: 'Envoyer' }).click()
  await expect(page.getByText('Envoyé', { exact: true })).toBeVisible()
  await expect(page.getByText('Merci !')).toBeVisible()
  await verifieLaPage(page)
  expect(envoyes.report).toMatchObject({ text: 'Le minuteur des lasagnes n’a pas sonné', screen: 'reglages/aide', error_refs: [] })
  // WebKit ne rend pas à Playwright le corps d'une requête faite d'un fichier (il reste vide) : les octets se comptent sous Chromium.
  expect(envoyes.image).toEqual({ type: 'image/png', octets: browserName === 'webkit' ? 0 : PNG.length })

  await page.getByRole('link', { name: 'Revenir à l’aide' }).click()
  const ligne = page.getByRole('list', { name: 'Mes signalements' }).getByRole('link')
  await expect(ligne).toHaveText('Le minuteur des lasagnes n’a pas sonnéreçu, aujourd’hui')
  await expect(ligne).toBeFocused()
  await verifieLaPage(page)
  await ligne.click()
  await expect(page.getByRole('heading', { name: 'Mon signalement', level: 1 })).toBeVisible()
  await page.getByRole('textbox', { name: 'Ton mot' }).fill('Encore ce matin')
  await page.getByRole('button', { name: 'Ajouter un mot' }).click()
  await expect(page.getByText('Ton mot est ajouté.')).toBeVisible()
  await expect(page.getByRole('list', { name: 'Les mots' }).getByRole('definition')).toHaveText(['Encore ce matin'])
  await verifieLaPage(page)
  await photographie(page, 'signalement.png', { fullPage: true })
})
