import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { CONTROLES } from './banc.ts'
import { test, expect, expectNoHorizontalScroll } from './garde.ts'
import { CURRY, FRIGO, GESTE, simuleLApi } from './aides/frigo.ts'
import { stockageDeLaPage } from './aides/stockage.ts'
import { anneauAuClavier, TRAIT_D_ENCRE } from './aides/anneau.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

async function tropPetits(page: Page) {
  return page.locator(`${CONTROLES}, label:has(> input[type=radio]), label:has(> input[type=checkbox])`).evaluateAll((elements) =>
    elements
      .filter((element) => !(element instanceof HTMLInputElement && (element.type === 'radio' || element.type === 'checkbox')))
      .map((element) => ({ nom: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName, boite: element.getBoundingClientRect() }))
      .filter(({ nom, boite }) => nom !== 'Aller au contenu' && boite.width > 0 && (boite.height < 44 || boite.width < 44))
      .map(({ nom, boite }) => `${nom} ${Math.round(boite.width)}×${Math.round(boite.height)}`),
  )
}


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
  // Le doigt qui passe sur une carte précharge sa fiche (`defaultPreload: 'intent'`) : un plat du frigo a toujours la sienne.
  // L'attente précède le survol : la fiche simulée répond parfois avant que `hover()` ne rende la main.
  const ficheDuGratin = page.waitForResponse((response) => response.url().endsWith('/api/v1/dishes/00000000-0000-4000-8000-0000000000d2'))
  await plats.getByRole('link', { name: /^gratin,/ }).hover()
  await ficheDuGratin

  for (const coin of ['Frigo', 'Congélateur', 'Placard']) {
    await page.getByRole('tab', { name: coin }).click()
    await expect(page.getByRole('tab', { name: coin })).toHaveAttribute('aria-selected', 'true')
    await expectNoHorizontalScroll(page, `aucun défilement horizontal (${coin})`)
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

  expect(await stockageDeLaPage(page)).toEqual({ local: 0, session: 0 })

  await page.getByRole('link', { name: 'Voir la semaine' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Semaine' })).toBeVisible()
  await page.getByRole('link', { name: 'Voir le frigo' }).click()
  await expect(page.getByRole('tab', { name: 'Frigo' })).toHaveAttribute('aria-selected', 'true')
})

for (const largeur of [320, 390]) {
  test(`à ${largeur} px, chaque onglet montre son nom entier, sans que son dessin le touche`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'pc', SUR_PC)
    await page.setViewportSize({ width: largeur, height: 844 })
    await page.goto('/frigo')
    await expect(page.getByRole('tab')).toHaveCount(3)
    await page.evaluate(() => document.fonts.ready)

    const rognes = await page.getByRole('tab').evaluateAll((onglets) =>
      onglets.flatMap((onglet) => {
        const boite = onglet.getBoundingClientRect()
        const liste = onglet.parentElement!.getBoundingClientRect()
        const texte = document.createRange()
        texte.selectNodeContents(onglet.lastChild!)
        const mot = texte.getBoundingClientRect()
        const dessin = onglet.querySelector('svg')?.getBoundingClientRect()
        const dedans = (r: DOMRect, dans: DOMRect) => r.left >= dans.left - 0.5 && r.right <= dans.right + 0.5
        const nom = onglet.textContent
        return [
          ...(dedans(boite, liste) ? [] : [`${nom} sort de la liste`]),
          ...(dedans(mot, boite) ? [] : [`${nom} est coupé`]),
          ...(dessin !== undefined && dessin.width > 0 && (!dedans(dessin, boite) || dessin.right > mot.left) ? [`le dessin de ${nom} touche son nom`] : []),
        ]
      }),
    )
    expect(rognes).toEqual([])
    await expectNoHorizontalScroll(page)
    expect(await tropPetits(page)).toEqual([])
  })
}

test('à 390 px, le nom court d’un plat se lit entier sur sa carte, sur deux lignes s’il le faut (§ 8)', async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.name === 'pc', SUR_PC)
  const [lasagnes, ...autres] = FRIGO.places.fridge.dishes
  const longs = [{ ...lasagnes!, short_name: 'Poêlée express' }, { ...autres[0]!, short_name: 'Curry de pois chiches' }, ...autres.slice(1)]
  await context.route('**/api/v1/me/fridge', (route) => route.fulfill({ json: { ...FRIGO, places: { ...FRIGO.places, fridge: { ...FRIGO.places.fridge, dishes: longs } } } }))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/frigo')
  const plats = page.getByRole('tabpanel').getByRole('list', { name: 'Les plats' })
  await expect(plats.getByRole('link', { name: /^Curry de pois chiches,/ })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)

  const coupes = await plats.locator('a [aria-hidden] > span > span:first-child').evaluateAll((noms) =>
    noms.filter((nom) => nom.scrollWidth > nom.clientWidth || getComputedStyle(nom).textOverflow === 'ellipsis').map((nom) => nom.textContent),
  )
  expect(coupes).toEqual([])
  await expectNoHorizontalScroll(page)
})

test('à 1440 px, le nom d’un seul mot trop long pour sa colonne ne se coupe qu’avec un trait d’union, comme dans la Semaine', async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.name !== 'pc', 'la colonne étroite est celle du PC')
  const [lasagnes, ...autres] = FRIGO.places.fridge.dishes
  const long = 'Anticonstitutionnellementpoêléedelégumes'
  const plats = [{ ...lasagnes!, short_name: long }, ...autres]
  await context.route('**/api/v1/me/fridge', (route) => route.fulfill({ json: { ...FRIGO, places: { ...FRIGO.places, fridge: { ...FRIGO.places.fridge, dishes: plats } } } }))
  await page.goto('/frigo')
  const carte = page.getByRole('link', { name: new RegExp(`^${long},`) })
  await expect(carte).toBeVisible()
  await page.evaluate(() => document.fonts.ready)

  const nom = carte.locator('[aria-hidden] > span > span:first-child')
  await expect(nom).toHaveText(long)
  // Le navigateur ne dit pas où il pose un trait d'union : le mot coupé d'une ligne à l'autre doit l'être là où la césure est permise.
  const coupe = await nom.evaluate((element) => {
    const etendue = document.createRange()
    etendue.selectNodeContents(element)
    return new Set([...etendue.getClientRects()].filter((boite) => boite.width > 0).map((boite) => Math.round(boite.top))).size > 1
  })
  expect(coupe).toBe(true)
  expect(await nom.evaluate((element) => getComputedStyle(element).hyphens)).toBe('auto')
})

test('au clavier, un produit, au frigo comme sur les planches du placard, porte le trait d’encre de 4 px d’une carte de plat', async ({ page }, info) => {
  test.skip(info.project.name !== 'pc', 'sur PC, les trois coins sont ouverts : le focus au clavier s’y mesure')
  await page.goto('/frigo')
  for (const [lieu, produit] of [['Frigo', 'Épinards 800 g'], ['Placard', 'Pâtes 500 g']] as const) {
    const etiquette = page.getByRole('region', { name: lieu }).getByRole('button', { name: produit })
    expect((await anneauAuClavier(etiquette)).trait, `${produit}, ${lieu}`).toBe(TRAIT_D_ENCRE)
  }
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
  await expectNoHorizontalScroll(page)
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
  await expectNoHorizontalScroll(page)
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

test('sortir une part prévue samedi soir : Popote libère samedi et propose demain midi, « Oui » au clavier la pose (§ 4.6)', async ({ page, browserName }, testInfo) => {
  const fiche = `/api/v1/dishes/${CURRY.dish.dish_id}`
  const [premiere, ...autres] = CURRY.portions
  const samedi = { day: '2026-11-21', meal: 'dinner', person_id: premiere!.for_person_id }
  const prevue = { ...premiere!, planned_on: { ...samedi, slot_version: 5 } }
  const sortie = { ...prevue, version: 2, place: 'fridge', state: 'taken_out', due_on: '2026-11-17', planned_on: null, urgency: { code: 'taken_out_today' } }
  const offre = { day: '2026-11-16', meal: 'lunch', person_id: samedi.person_id, portion_id: prevue.portion_id, slot_version: 3 }
  await page.route(`**${fiche}`, (route) => route.fulfill({ json: { ...CURRY, portions: [prevue, ...autres] } }))
  await page.route(`**${fiche}/take-outs`, (route) =>
    route.fulfill({
      status: 201,
      json: { outcome: 'done', gesture_id: GESTE, undo_until: '2026-11-15T19:00:30Z', dish: { ...CURRY, portions: [sortie, ...autres] }, week_patch: {}, released_meals: [samedi], offers: [offre] },
    }),
  )
  await page.route('**/api/v1/meal-changes', (route) => route.fulfill({ status: 201, json: { consequences: [], week_patch: {} } }))
  await page.goto(`/frigo/plat/${CURRY.dish.dish_id}`)
  const dialogue = page.getByRole('dialog', { name: 'Curry de lentilles' })
  await dialogue.getByRole('button', { name: 'Sortir' }).focus()
  await page.keyboard.press('Enter')
  await dialogue.getByRole('button', { name: 'Sortir 1 part' }).press('Enter')

  await expect(dialogue.getByRole('status')).toHaveText('Une part sortie ! Je la retire de samedi soir.')
  await expect(dialogue.getByText('Je te la mets demain midi ?')).toBeFocused()
  await page.evaluate(() => document.fonts.ready)
  await expectNoHorizontalScroll(page)
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  if (browserName !== 'webkit') await page.screenshot({ path: testInfo.outputPath('fiche-sortie-offre.png') })

  const envoi = page.waitForRequest((request) => request.url().endsWith('/meal-changes'))
  await page.keyboard.press('Tab')
  await expect(dialogue.getByRole('button', { name: 'Oui' })).toBeFocused()
  await page.keyboard.press('Enter')
  const corps = (await envoi).postDataJSON() as object
  expect(corps).toEqual({
    id: expect.any(String),
    day: '2026-11-16',
    meal: 'lunch',
    persons: [{ person_id: offre.person_id, slot_version: 3, plan: { kind: 'portion', dish_id: CURRY.dish.dish_id, portion_id: prevue.portion_id } }],
  })
  await expect(dialogue.getByRole('status')).toHaveText('Curry demain midi.')
  await expect(dialogue.getByRole('status')).toBeFocused()
  await expect(dialogue.getByRole('button', { name: 'Oui' })).toHaveCount(0)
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
  const apercu = page.waitForRequest((request) => request.url().includes('/correction-preview'))
  await jours.getByRole('button', { name: 'mercredi 11' }).press('Enter')
  await expect(jours.getByRole('button', { name: 'mercredi 11' })).toHaveAttribute('aria-pressed', 'true')
  const lue = new URL((await apercu).url()).searchParams
  expect([lue.getAll('portion_id'), lue.get('cooked_on')]).toEqual([CURRY.portions.slice(2).map(({ portion_id }) => portion_id), '2026-11-11'])
  await expect(fiche.getByRole('button', { name: 'Corriger 2 parts' })).toHaveAttribute('aria-disabled', 'false')
  await expectNoHorizontalScroll(page)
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
  await expect(fiche.getByText('Je la retire de demain soir.')).toBeVisible()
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

test('à 390 px, le titre de la fiche d’un plat au nom d’un seul long mot passe à la ligne et se lit en entier', async ({ page }) => {
  const nom = 'Anticonstitutionnellementpoêléedelégumes'
  await page.route(`**/api/v1/dishes/${CURRY.dish.dish_id}`, (route) => route.fulfill({ json: { ...CURRY, dish: { ...CURRY.dish, label: nom } } }))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/frigo/plat/${CURRY.dish.dish_id}`)
  const titre = page.getByRole('dialog', { name: nom }).getByRole('heading', { name: nom })
  await expect(titre).toBeVisible()
  await page.evaluate(() => document.fonts.ready)

  expect(await titre.evaluate((element) => element.scrollWidth <= element.clientWidth), 'le titre reste dans la feuille').toBe(true)
  await expectNoHorizontalScroll(page)
})

test('hors ligne et sans service worker, « Voir la semaine » dont le code n’est pas chargé : l’écran d’erreur reste, la page revient avec le réseau', async ({ page, context, problemes }, testInfo) => {
  test.skip(testInfo.project.name === 'pc', SUR_PC)
  await page.goto('/frigo')
  await expect(page.getByRole('tab', { name: 'Frigo', selected: true })).toBeVisible()
  let chargements = 0
  page.on('request', (request) => {
    if (request.isNavigationRequest()) chargements++
  })
  await context.setOffline(true)
  await page.getByRole('link', { name: 'Voir la semaine' }).click()

  await expect(page.getByRole('alert')).toContainText('Popote n’a pas pu charger cette page.')
  await page.getByRole('button', { name: 'Réessayer' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  expect(chargements, 'hors ligne, un rechargement remplacerait l’appli par la page d’erreur du navigateur').toBe(0)

  await context.setOffline(false)
  await expect(page.getByRole('heading', { level: 1, name: 'Semaine' })).toBeVisible()
  expect(chargements).toBe(1)
  // Les morceaux refusés hors ligne : la console les signale, et rien d'autre (Chromium, puis WebKit, chacun à sa façon).
  const refused = /ERR_INTERNET_DISCONNECTED|dynamically imported module|WebKit encountered an internal error|Importing a module script failed|erreur de route/
  expect(problemes.splice(0).filter((probleme) => !refused.test(probleme))).toEqual([])
})

test('sans part au frigo mais avec ses produits : la bulle ne dit pas le frigo vide au-dessus de l’étagère', async ({ page }, testInfo) => {
  const sansPart = {
    ...FRIGO,
    door: { ...FRIGO.door, state: 'empty', portions: 0, dishes: 0, to_discard: 0 },
    bubble: { kind: 'all_fresh' },
    places: { ...FRIGO.places, fridge: { ...FRIGO.places.fridge, dishes: [] } },
  }
  await page.route('**/api/v1/me/fridge', (route) => route.fulfill({ json: sansPart }))
  await page.goto('/frigo')
  const frigo = testInfo.project.name === 'pc' ? page.getByRole('region', { name: 'Frigo' }) : page.getByRole('tabpanel', { name: 'Frigo' })
  await expect(frigo.getByRole('button', { name: 'Épinards 800 g' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Aucune part en réserve.' })).toBeVisible()
  await expect(page.getByText('Le frigo est vide.')).toHaveCount(0)
})

test('la fiche d’un produit, « Fini » puis « Annuler » hors ligne : le bouton parti, le focus va à la phrase « En attente. » et y reste au retour du réseau', async ({
  page,
  context,
}) => {
  const butter = '00000000-0000-4000-8000-0000000000e3'
  const finish = '00000000-0000-4000-8000-0000000f1415'
  const detail = { product_id: butter, version: 1, label: 'Beurre', quantity: null, unit: null, due_on: null, to_check: false, place: 'fridge', freezable: true }
  await page.route(`**/api/v1/products/${butter}`, (route) => route.fulfill({ json: detail }))
  await page.route(`**/api/v1/products/${butter}/finishes`, (route) =>
    route.fulfill({
      status: 201,
      json: { outcome: 'done', finish_id: finish, undo_until: '2026-11-15T19:00:30Z', shopping_offer: { product_id: butter, label: 'beurre', food_id: null }, places: FRIGO.places, door: FRIGO.door },
    }),
  )
  await page.route(`**/api/v1/product-finishes/${finish}/cancellations`, (route) => route.fulfill({ json: { product: detail, places: FRIGO.places, door: FRIGO.door } }))
  await page.goto('/frigo')
  await page.locator(`[data-product-id="${butter}"]`).click()
  const sheet = page.getByRole('dialog', { name: 'Beurre' })
  await sheet.getByRole('button', { name: 'Fini' }).click()
  const undo = sheet.getByRole('button', { name: 'Annuler' })
  await expect(undo).toBeVisible()

  await context.setOffline(true)
  await undo.click()
  const phrase = sheet.getByRole('status')
  await expect(phrase).toHaveText('En attente.')
  await expect(phrase).toBeFocused()
  await context.setOffline(false)
  await expect(phrase).toHaveText(/^Annulé\./)
  await expect(phrase).toBeFocused()
})

test('arrivé par le rappel « À sortir », l’écran le dit à l’API', async ({ page }) => {
  const lecture = page.waitForRequest((request) => new URL(request.url()).pathname === '/api/v1/me/fridge')
  await page.goto('/frigo?depuis=rappel-a-sortir')
  expect(new URL((await lecture).url()).searchParams.get('arrival')).toBe('take_out_reminder')
})

/** Les octets de la partie `name` d'un corps `multipart/form-data`, et ses en-têtes. */
function partOf(body: Buffer, contentType: string, name: string) {
  const boundary = Buffer.from(`--${/boundary=(.+)$/.exec(contentType)![1]}`)
  for (let start = body.indexOf(boundary); start !== -1; ) {
    const next = body.indexOf(boundary, start + boundary.length)
    if (next === -1) break
    const part = body.subarray(start + boundary.length + 2, next - 2)
    const split = part.indexOf('\r\n\r\n')
    const headers = part.subarray(0, split).toString()
    if (headers.includes(`name="${name}"`)) return { headers, bytes: part.subarray(split + 4) }
    start = next
  }
  throw new Error(`pas de partie ${name}`)
}

/** La taille d'un JPEG, lue dans son en-tête de trame (SOF0 à SOF2). */
function jpegSize(bytes: Buffer) {
  for (let offset = 2; offset < bytes.length; ) {
    const marker = bytes.readUInt16BE(offset)
    if (marker >= 0xffc0 && marker <= 0xffc2) return { width: bytes.readUInt16BE(offset + 7), height: bytes.readUInt16BE(offset + 5) }
    offset += 2 + bytes.readUInt16BE(offset + 2)
  }
  throw new Error('pas de trame JPEG')
}

const GPS = 'GPS 48.8566 N 2.3522 E'

/** Une photo de 4 000 × 3 000 px comme en prend un téléphone : un segment EXIF (APP1) qui porte le lieu, juste après le début du JPEG. */
async function phonePhoto(page: Page) {
  const pixels = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(4000, 3000)
    const context = canvas.getContext('2d')!
    context.fillStyle = '#9ad1b5'
    context.fillRect(0, 0, 4000, 3000)
    context.fillStyle = '#1d1d1b'
    context.fillRect(400, 300, 1200, 900)
    return [...new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg' })).arrayBuffer())]
  })
  const jpeg = Buffer.from(pixels)
  const exif = Buffer.concat([Buffer.from('Exif\0\0MM\0*\0\0\0\x08\0\0', 'latin1'), Buffer.from(GPS)])
  const segment = Buffer.concat([Buffer.from([0xff, 0xe1]), Buffer.from([(exif.length + 2) >> 8, (exif.length + 2) & 0xff]), exif])
  return Buffer.concat([jpeg.subarray(0, 2), segment, jpeg.subarray(2)])
}

test('la photo du frigo part réduite à 2 048 px, ré-encodée en JPEG, sans son EXIF ni son lieu ; la liste a ses cibles de 44 px, aucune violation axe', async ({
  page,
  context,
  browserName,
}, testInfo) => {
  const sent: { headers: string; bytes: Buffer; kind: string }[] = []
  await context.route('**/api/v1/stock-photo-recaps', async (route) => {
    const body = route.request().postDataBuffer()!
    const contentType = (await route.request().headerValue('content-type'))!
    sent.push({ ...partOf(body, contentType, 'photo'), kind: partOf(body, contentType, 'kind').bytes.toString() })
    const item = { type: 'product', place: 'fridge', values: 'none', already_there: false }
    await route.fulfill({
      json: {
        understood: true,
        warnings: [],
        items: [
          { ...item, name: 'Skyr', quantity: 4, unit: 'pots', confidence: 'sure' },
          { ...item, name: 'sauce tomate', quantity: null, unit: null, confidence: 'guess' },
          { ...item, name: 'Beurre', quantity: 250, unit: 'g', confidence: 'sure', already_there: true },
        ],
      },
    })
  })
  // WebKit rend à Playwright un fichier envoyé vide : la photo se lit aussi dans la page, à son départ, pour l'éprouver sur l'iPhone.
  await page.addInitScript(() => {
    const send = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      if (input instanceof Request && input.url.endsWith('/api/v1/stock-photo-recaps')) {
        const sent = (await input.clone().formData()).get('photo') as Blob
        Object.assign(window, { sentPhoto: [...new Uint8Array(await sent.arrayBuffer())] })
      }
      return send(input, init)
    }
  })
  const photo = await phonePhoto(page)
  expect(photo.includes('Exif') && photo.includes(GPS)).toBe(true)

  await page.goto('/frigo/ajouter')
  const sheet = page.getByRole('dialog', { name: 'Ajouter' })
  await sheet.getByRole('button', { name: 'Photo du frigo' }).click()
  await expect(sheet.getByText(/Le fournisseur du modèle/)).toBeVisible()
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  await sheet.locator('input[type="file"]').setInputFiles({ name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: photo })

  await expect(sheet.getByText('J’en vois 3.')).toBeVisible()
  expect(sent).toHaveLength(1)
  const [{ headers, bytes, kind }] = sent as [(typeof sent)[number]]
  const sentPhoto = Buffer.from(await page.evaluate(() => (window as unknown as { sentPhoto: number[] }).sentPhoto))
  expect(kind).toBe('fridge')
  expect(headers).toContain('filename="photo.jpg"')
  expect(headers).toContain('Content-Type: image/jpeg')
  if (browserName === 'webkit') expect(bytes).toHaveLength(0)
  else expect(bytes.equals(sentPhoto)).toBe(true)
  expect([...sentPhoto.subarray(0, 2)]).toEqual([0xff, 0xd8])
  expect(jpegSize(sentPhoto)).toEqual({ width: 2048, height: 1536 })
  expect(sentPhoto.includes('Exif')).toBe(false)
  expect(sentPhoto.includes(GPS)).toBe(false)

  await expect(sheet.getByRole('button', { name: 'Ajouter 0 produit' })).toBeDisabled()
  await sheet.getByRole('button', { name: 'Tout cocher' }).click()
  await expect(sheet.getByRole('button', { name: 'Ajouter 3 produits' })).toBeEnabled()
  await page.evaluate(() => document.fonts.ready)
  await expectNoHorizontalScroll(page)
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  if (browserName !== 'webkit') await page.screenshot({ path: testInfo.outputPath('photo-du-frigo.png'), fullPage: true })
})

test('une étiquette : deux photos réduites, sans EXIF ni lieu ; « Garder » apprend le produit, puis le ticket demande combien ; 44 px, aucune violation axe', async ({
  page,
  context,
  browserName,
}, testInfo) => {
  const labels: Buffer[] = []
  const foods: unknown[] = []
  await context.route('**/api/v1/assistant/etiquettes', async (route) => {
    labels.push(route.request().postDataBuffer()!)
    await route.fulfill({ json: { name: 'Skyr nature', basis: 'per_portion', portion_g: 150, unit: 'pot', kcal: 90, protein_g: 15 } })
  })
  await context.route('**/api/v1/foods', async (route) => {
    foods.push(route.request().postDataJSON())
    await route.fulfill({ status: 201, json: {} })
  })
  const photo = await phonePhoto(page)

  await page.goto('/frigo/ajouter')
  const sheet = page.getByRole('dialog', { name: 'Ajouter' })
  await sheet.getByRole('button', { name: 'Une étiquette' }).click()
  await expect(sheet.getByRole('button', { name: 'Photographier l’étiquette' })).toBeFocused()
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  await sheet.locator('input[type="file"]').setInputFiles([
    { name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: photo },
    { name: 'IMG_0002.jpg', mimeType: 'image/jpeg', buffer: photo },
  ])

  await expect(sheet.getByRole('textbox', { name: 'Nom du produit' })).toHaveValue('Skyr nature')
  expect(labels).toHaveLength(1)
  const [body] = labels as [Buffer]
  expect(body.toString('latin1').match(/name="photo"/g)).toHaveLength(2)
  expect(body.includes('Exif')).toBe(false)
  expect(body.includes(GPS)).toBe(false)
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])

  await sheet.getByRole('button', { name: 'Garder' }).click()
  await expect(sheet.getByText('Gardé. Combien tu en as ?')).toBeFocused()
  expect(foods).toEqual([expect.objectContaining({ name: 'Skyr nature', kcal: 90, protein_g: 15, portion_g: 150, unit: 'pot', source: 'label' })])
  await expect(sheet.getByRole('checkbox', { name: 'Ranger Skyr nature' })).not.toBeChecked()
  await expect(sheet.getByRole('button', { name: 'Ajouter 0 produit' })).toBeDisabled()
  await page.evaluate(() => document.fonts.ready)
  await expectNoHorizontalScroll(page)
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  if (browserName !== 'webkit') await page.screenshot({ path: testInfo.outputPath('une-etiquette.png'), fullPage: true })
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
