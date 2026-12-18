import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { CONTROLES } from './banc.ts'
import { test, expect, expectNoHorizontalScroll } from './garde.ts'
import { rapport } from './aides/contraste.ts'
import { SEMAINE, simuleLApi } from './aides/semaine.ts'
import { stockageDeLaPage } from './aides/stockage.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

async function tropPetits(page: Page) {
  return page.locator(CONTROLES).evaluateAll((elements) =>
    elements
      .map((element) => ({ nom: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName, boite: element.getBoundingClientRect() }))
      .filter(({ nom, boite }) => nom !== 'Aller au contenu' && boite.width > 0 && (boite.height < 44 || boite.width < 44))
      .map(({ nom, boite }) => `${nom} ${Math.round(boite.width)}×${Math.round(boite.height)}`),
  )
}


/**
 * Les mots des cartes de repas coupés d'une ligne à l'autre, chacun avec la césure de son élément (`auto` : le navigateur ne dit pas où il pose
 * un trait d'union, un mot coupé là où elle est permise l'a reçu).
 */
const coupures = (page: Page) =>
  page.getByRole('region', { name: 'Les repas' }).evaluate((liste) => {
    const coupes: { mot: string; cesure: string }[] = []
    const marcheur = document.createTreeWalker(liste, NodeFilter.SHOW_TEXT)
    for (let noeud = marcheur.nextNode(); noeud !== null; noeud = marcheur.nextNode()) {
      const parent = noeud.parentElement
      if (parent === null || parent.closest('[aria-hidden="true"]') === null) continue
      for (const mot of (noeud.textContent ?? '').matchAll(/\S+/g)) {
        const etendue = document.createRange()
        etendue.setStart(noeud, mot.index)
        etendue.setEnd(noeud, mot.index + mot[0].length)
        const lignes = new Set([...etendue.getClientRects()].filter((boite) => boite.width > 0).map((boite) => Math.round(boite.top)))
        if (lignes.size > 1) coupes.push({ mot: mot[0], cesure: getComputedStyle(parent).hyphens })
      }
    }
    return coupes
  })

/** Les mots des cartes de repas coupés d'une ligne à l'autre : chaque mot doit tenir sur une seule ligne. */
const motsCoupes = async (page: Page) => (await coupures(page)).map(({ mot }) => mot)

test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ context }) => {
  await simuleLApi(context)
})

test('la semaine : le bandeau s’ouvre sur aujourd’hui, chaque cible fait 44 px, rien ne déborde, aucune violation axe, rien de stocké', async ({ page, browserName }, testInfo) => {
  test.skip(testInfo.project.name === 'pc', 'sur PC, la grille montre les sept jours, sans bandeau (§ 12) : voir semaine-pc.spec.ts')
  await page.goto('/semaine')
  await expect(page.getByRole('heading', { level: 1, name: 'Semaine' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Ce soir : lasagnes.' })).toHaveText('Ce soir : lasagnes. Et mardi midi, tu manges où ?')
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)

  const bandeau = page.getByRole('navigation', { name: 'Les jours' })
  // Le midi est passé sans note : la pastille le dit comme la liste.
  const aujourdhui = bandeau.getByRole('button', { name: 'dimanche 15, midi : pas noté, soir : prévu' })
  await expect(aujourdhui).toHaveAttribute('aria-current', 'date')
  // Les sept jours d'avant sont à gauche, hors de la vue : aujourd'hui est la première pastille visible.
  await expect(aujourdhui).toBeInViewport()
  await expect(bandeau.getByRole('button', { name: /^samedi 14,/ })).not.toBeInViewport()
  await expect(bandeau.getByRole('button', { name: /^samedi 21,/ })).toBeInViewport()

  await expectNoHorizontalScroll(page)
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  // Sous WebKit, toute capture glisse un `<style>` dans la page (pour synchroniser les animations) : la CSP du banc le refuse
  // et la garde échouerait. La capture ne sert qu'à la relecture du design, les autres navigateurs la donnent.
  if (browserName !== 'webkit') await page.screenshot({ path: testInfo.outputPath('semaine.png') })

  await page.getByRole('button', { name: 'Les sept jours d’avant' }).click()
  await expect(page.getByRole('region', { name: 'sam. 14' })).toBeVisible()
  await expectNoHorizontalScroll(page)
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])

  // Une pastille amène la liste à son jour et y pose le focus.
  await bandeau.getByRole('button', { name: /^jeudi 19,/ }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'jeu. 19' })).toBeFocused()
  await expect(page.getByRole('heading', { level: 2, name: 'jeu. 19' })).toBeInViewport()

  expect(await stockageDeLaPage(page)).toEqual({ local: 0, session: 0 })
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

for (const largeur of [320, 390, 1440]) {
  test(`à ${largeur} px, chaque mot des cartes de repas tient sur une ligne : « Lasagnes » passe sous sa vignette plutôt que d’être coupé`, async ({ page }, testInfo) => {
    test.skip((testInfo.project.name === 'pc') !== (largeur === 1440), 'le PC se mesure à 1440 px, les téléphones à 320 et 390 px')
    await page.setViewportSize({ width: largeur, height: 844 })
    await page.goto('/semaine')
    await expect(page.getByRole('region', { name: 'Les repas' })).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)

    expect(await motsCoupes(page)).toEqual([])
  })
}

for (const largeur of [320, 390]) {
  test(`à ${largeur} px, un mot plus large que sa carte ne s’y coupe qu’avec un trait d’union ; un mot qui tient sur une ligne y passe entier`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name === 'pc', 'le trait d’union du PC se mesure dans semaine-pc.spec.ts')
    const noms = JSON.stringify(SEMAINE).replaceAll('"Gratin"', '"Anticonstitutionnellementpoêléedelégumes"').replaceAll('"Curry"', '"Gratin dauphinois"')
    await page.route('**/api/v1/me/week', (route) => route.fulfill({ json: JSON.parse(noms) as typeof SEMAINE }))
    await page.setViewportSize({ width: largeur, height: 844 })
    await page.goto('/semaine')
    await expect(page.getByRole('region', { name: 'Les repas' })).toContainText('dauphinois')
    await page.evaluate(() => document.fonts.ready)
    await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)

    const coupes = await coupures(page)
    expect(coupes.map(({ mot }) => mot)).toContain('Anticonstitutionnellementpoêléedelégumes')
    expect(coupes.filter(({ cesure }) => cesure !== 'auto')).toEqual([])
    // À 390 px, « dauphinois » tient sur une ligne de sa carte : il y passe entier plutôt que d'être coupé au bout de « Gratin ».
    if (largeur === 390) expect(coupes.map(({ mot }) => mot)).not.toContain('dauphinois')
    await expectNoHorizontalScroll(page)
  })
}

// À 320 px, une demi-colonne fait moins de 8rem : toute carte y met déjà son nom sous la vignette (`@max-[8rem]:flex-col`).
test('à 390 px, un nom de plusieurs mots courts passe sous sa vignette plutôt que de s’y empiler un mot par ligne ; « Curry » reste à côté de la sienne', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'pc', 'la liste de téléphone se mesure à 390 px')
  const nom = 'Tarte au jambon et fromage râpé très facile'
  const noms = JSON.stringify(SEMAINE).replaceAll('"Gratin"', JSON.stringify(nom))
  await page.route('**/api/v1/me/week', (route) => route.fulfill({ json: JSON.parse(noms) as typeof SEMAINE }))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/semaine')
  await expect(page.getByRole('region', { name: 'Les repas' })).toContainText(nom)
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)

  // Pour chaque carte au nom donné : le haut de son nom moins le bas de sa vignette (positif : le nom est dessous).
  const ecarts = (texte: string) =>
    page.getByRole('region', { name: 'Les repas' }).evaluate((liste, texte) => {
      const marcheur = document.createTreeWalker(liste, NodeFilter.SHOW_TEXT)
      const ecarts: number[] = []
      for (let noeud = marcheur.nextNode(); noeud !== null; noeud = marcheur.nextNode()) {
        if (noeud.textContent !== texte || noeud.parentElement?.closest('[aria-hidden="true"]') == null) continue
        const bloc = noeud.parentElement.closest('.flex-col')
        const vignette = bloc?.previousElementSibling
        if (bloc == null || vignette == null) continue
        ecarts.push(Math.round(bloc.getBoundingClientRect().top - vignette.getBoundingClientRect().bottom))
      }
      return ecarts
    }, texte)

  const sousLaVignette = await ecarts(nom)
  expect(sousLaVignette).not.toEqual([])
  expect(sousLaVignette.filter((ecart) => ecart < 0)).toEqual([])
  const aCote = await ecarts('Curry')
  expect(aCote).not.toEqual([])
  expect(aCote.filter((ecart) => ecart >= 0)).toEqual([])
})

test('les initiales de ceux qui mangent se lisent sur leur pastille, même sur la carte en tirets d’un repas « rien de prévu »', async ({ page }) => {
  // Demain midi, Sam mange des lasagnes et Léa n'a rien de prévu : sa carte en tirets, au texte gris, porte son initiale.
  const semaine = structuredClone(SEMAINE)
  const [midi, soir] = semaine.days[8]!.meals
  midi!.slots[0] = soir!.slots[0]!
  midi!.cards = [{ ...soir!.cards[0]!, person_ids: [soir!.slots[0]!.person_id] }]
  await page.route('**/api/v1/me/week', (route) => route.fulfill({ json: semaine }))
  await page.goto('/semaine')
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)
  // Les cartes sont cachées aux lecteurs d'écran (leur lien les dit) : la pastille se cherche par son attribut, qui n'attend rien.
  const pastilles = page.getByRole('region', { name: 'Les repas' }).locator('[role="img"]')
  await expect(pastilles.and(page.locator('[aria-label="Léa"]')).first()).toBeAttached()

  const initiales = await pastilles
    .evaluateAll((pastilles) => pastilles.map((pastille) => ({ nom: pastille.getAttribute('aria-label'), ...((style) => ({ couleur: style.color, fond: style.backgroundColor }))(getComputedStyle(pastille)) })))
  expect(initiales.map(({ nom }) => nom)).toContain('Léa')
  for (const { nom, couleur, fond } of initiales) expect(rapport(couleur, fond), `l’initiale de ${nom} : ${couleur} sur ${fond}`).toBeGreaterThanOrEqual(4.5)
})

test('à 320 px, l’en-tête tient en entier : rien n’est rogné au bord, « Le bilan » sur une seule ligne', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 })
  await page.goto('/semaine')
  await expect(page.getByRole('heading', { level: 1, name: 'Semaine' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)

  const enTete = page.locator('header').filter({ has: page.getByRole('heading', { level: 1 }) })
  const rognes = await enTete.locator('a, button, h1').evaluateAll((elements) =>
    elements.filter((element) => element.getBoundingClientRect().left < 0 || element.getBoundingClientRect().right > innerWidth).map((element) => element.getAttribute('aria-label') ?? element.textContent),
  )
  expect(rognes).toEqual([])
  const bilan = page.getByRole('link', { name: 'Le bilan' })
  const lignesDuBilan = await bilan.evaluate((lien) => {
    const etendue = document.createRange()
    etendue.selectNodeContents(lien)
    return new Set([...etendue.getClientRects()].map((boite) => Math.round(boite.top))).size
  })
  expect(lignesDuBilan).toBe(1)
})

test('le retour arrière du navigateur ferme la feuille d’un repas et laisse la semaine où elle était ; fermée autrement, le retour suivant quitte la semaine', async ({ page }) => {
  await page.goto('/semaine')
  const repas = page.getByRole('region', { name: 'Les repas' }).getByRole('button', { name: /^samedi 21, midi\s:/ })
  // Les entrées s'attendent une fois la semaine montée : avant, aucune n'est « en cours » et le repas bougerait encore après la mesure.
  await expect(repas).toBeVisible()
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)
  await repas.scrollIntoViewIfNeeded()
  const defilement = await page.evaluate(() => scrollY)
  const feuille = page.getByRole('dialog')

  await repas.click()
  await expect(feuille).toBeVisible()
  await page.goBack()
  await expect(feuille).toBeHidden()
  expect(new URL(page.url()).pathname).toBe('/semaine')
  expect(await page.evaluate(() => scrollY)).toBe(defilement)

  await repas.click()
  await expect(feuille).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(feuille).toBeHidden()
  expect(await page.evaluate(() => scrollY)).toBe(defilement)
  await page.goBack()
  await expect(page).not.toHaveURL(/\/semaine/)
})
