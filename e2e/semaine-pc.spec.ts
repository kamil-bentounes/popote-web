import AxeBuilder from '@axe-core/playwright'
import type { Locator, Page } from '@playwright/test'
import { CONTROLES } from './banc.ts'
import { test, expect, expectNoHorizontalScroll } from './garde.ts'
import { AUJOURDHUI, SEMAINE, simuleLesRepas } from './aides/semaine.ts'
import { FRIGO, simuleLApi as simuleLeFrigo } from './aides/frigo.ts'
import { stockageDeLaPage } from './aides/stockage.ts'
import { anneauAuClavier, HALO_JAUNE, TRAIT_D_ENCRE } from './aides/anneau.ts'

// Sur PC (spec du monde Semaine et Frigo, § 12) : la semaine en grille de sept colonnes-jours et deux lignes, Midi et Soir, où une
// carte se glisse d'une case à l'autre, et le détail d'un jour en panneau ; le frigo ouvert en trois colonnes, sans onglets. Sous 900 px,
// rien ne change.

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const HORS_PC = 'la mise en page du PC se mesure au projet pc ; le téléphone garde sa colonne'

async function tropPetits(page: Page) {
  return page.locator(CONTROLES).evaluateAll((elements) =>
    elements
      .map((element) => ({ nom: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName, boite: element.getBoundingClientRect() }))
      .filter(({ nom, boite }) => nom !== 'Aller au contenu' && boite.width > 0 && (boite.height < 44 || boite.width < 44))
      .map(({ nom, boite }) => `${nom} ${Math.round(boite.width)}×${Math.round(boite.height)}`),
  )
}
const sansMouvement = (page: Page) => page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)
const sansViolation = async (page: Page) => expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])

async function boite(element: Locator) {
  const box = await element.boundingBox()
  if (box === null) throw new Error('élément invisible')
  return box
}
const centre = async (element: Locator) => {
  const { x, y, width, height } = await boite(element)
  return { x: x + width / 2, y: y + height / 2 }
}
const jours = (page: Page) => page.getByRole('region', { name: 'Les repas' })
/** La ligne d'un repas, par la phrase qui la dit : un bouton pour un repas à venir, l'élément de liste pour un repas passé. */
const repas = (page: Page, jour: string, moment: 'midi' | 'soir') =>
  jours(page).locator('.sr-seul').filter({ hasText: new RegExp(`^${jour}, ${moment}\\s:`) }).locator('xpath=..')

/** Les textes qui dépassent à droite de la carte de leur repas. */
const sortentDeLeurCarte = (page: Page) =>
  jours(page)
    .locator('li:has(> .sr-seul), li:has(> button > .sr-seul)')
    .evaluateAll((cartes) =>
      cartes.flatMap((carte) => {
        const bord = carte.getBoundingClientRect().right
        return [...carte.querySelectorAll('span')].filter((texte) => texte.getBoundingClientRect().right > bord + 0.5).map((texte) => texte.textContent?.trim())
      }),
    )

/** Les jours de la semaine montrée, dans l'ordre de la liste. */
const LES_SEPT = ['dimanche 15', 'lundi 16', 'mardi 17', 'mercredi 18', 'jeudi 19', 'vendredi 20', 'samedi 21']

async function ouvreLaSemaine(page: Page) {
  await page.goto('/semaine')
  await expect(repas(page, 'mardi 17', 'soir')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await sansMouvement(page)
}

test.use({ serviceWorkers: 'block' })

for (const largeur of [900, 1440]) {
  test(`à ${largeur} px, la semaine en grille : sept colonnes-jours, Midi au-dessus de Soir ; 44 px, rien ne déborde, aucune violation axe`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'pc', HORS_PC)
    await simuleLesRepas(context)
    await page.setViewportSize({ width: largeur, height: 900 })
    await ouvreLaSemaine(page)

    const midis = await Promise.all(LES_SEPT.map((jour) => boite(repas(page, jour, 'midi'))))
    const soirs = await Promise.all(LES_SEPT.map((jour) => boite(repas(page, jour, 'soir'))))
    for (let colonne = 1; colonne < 7; colonne++) {
      expect(midis[colonne]!.x, `${LES_SEPT[colonne]} à droite de la veille`).toBeGreaterThan(midis[colonne - 1]!.x + midis[colonne - 1]!.width)
      expect(Math.abs(midis[colonne]!.y - midis[0]!.y), 'les midis sur une ligne').toBeLessThanOrEqual(1)
      expect(Math.abs(soirs[colonne]!.y - soirs[0]!.y), 'les soirs sur une ligne').toBeLessThanOrEqual(1)
    }
    for (const [colonne, midi] of midis.entries()) {
      expect(soirs[colonne]!.x, 'le soir sous le midi du même jour').toBe(midi.x)
      expect(soirs[colonne]!.y).toBeGreaterThan(midi.y + midi.height)
    }
    // Les lignes se nomment à gauche de la grille, à hauteur de leurs cases.
    const etiquetteMidi = await boite(jours(page).getByText('Midi', { exact: true }))
    const etiquetteSoir = await boite(jours(page).getByText('Soir', { exact: true }))
    expect(etiquetteMidi.x + etiquetteMidi.width).toBeLessThanOrEqual(midis[0]!.x)
    expect(etiquetteSoir.y).toBeGreaterThan(etiquetteMidi.y)
    // La grille montre déjà les sept jours : le bandeau, qui sert à y sauter, n'a plus lieu d'être.
    await expect(page.getByRole('navigation', { name: 'Les jours' })).toBeHidden()

    await expectNoHorizontalScroll(page)
    expect(await sortentDeLeurCarte(page), 'un nom de plat se coupe plutôt que sortir de sa carte').toEqual([])
    expect(await tropPetits(page)).toEqual([])
    await sansViolation(page)
    await page.screenshot({ path: info.outputPath(`semaine-pc-${largeur}.png`), fullPage: true })

    // Les sept jours d'avant prennent une rangée au-dessus, aux mêmes colonnes.
    await page.getByRole('button', { name: 'Les sept jours d’avant' }).click()
    const [avant, aujourdhui] = [await boite(repas(page, 'dimanche 8', 'midi')), await boite(repas(page, 'dimanche 15', 'midi'))]
    expect(avant.x).toBe(aujourdhui.x)
    expect(aujourdhui.y).toBeGreaterThan(avant.y + avant.height)
    await expectNoHorizontalScroll(page)
    await sansViolation(page)
    expect(await stockageDeLaPage(page)).toEqual({ local: 0, session: 0 })
  })
}

test('à 899 px, la semaine garde sa liste de téléphone et son bandeau', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'pc', HORS_PC)
  await simuleLesRepas(context)
  await page.setViewportSize({ width: 899, height: 900 })
  await ouvreLaSemaine(page)
  const [mardi, mercredi] = [await boite(repas(page, 'mardi 17', 'midi')), await boite(repas(page, 'mercredi 18', 'midi'))]
  expect(mercredi.x).toBe(mardi.x)
  expect(mercredi.y).toBeGreaterThan(mardi.y + mardi.height)
  await expect(page.getByRole('navigation', { name: 'Les jours' })).toBeVisible()
})

test('à 900 px, une carte se glisse d’une case à l’autre à la souris, et se déplace au clavier', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'pc', HORS_PC)
  const envois = await simuleLesRepas(context)
  await page.setViewportSize({ width: 900, height: 900 })
  await ouvreLaSemaine(page)
  const bulle = page.locator('.bulle')
  const cible = jours(page).getByRole('button', { name: 'Mettre ici : mercredi 18, midi' })

  const depart = await centre(repas(page, 'mardi 17', 'soir'))
  await page.mouse.move(depart.x, depart.y)
  await page.mouse.down()
  await page.mouse.move(depart.x, depart.y + 20)
  await expect(cible).toBeVisible()
  const arrivee = await centre(cible)
  for (let pas = 1; pas <= 10; pas++) await page.mouse.move(depart.x + ((arrivee.x - depart.x) * pas) / 10, depart.y + ((arrivee.y - depart.y) * pas) / 10)
  await expect(cible).toHaveAttribute('data-over')
  await page.mouse.up()
  await expect(bulle).toHaveText('Gratin mercredi midi.')
  await expect(repas(page, 'mercredi 18', 'midi')).toHaveAccessibleName(/^mercredi 18, midi : Gratin, pour Sam et Léa/)
  expect(envois.map(({ chemin, corps }) => ({ chemin, corps }))).toMatchObject([
    { chemin: '/meal-moves', corps: { from: { day: '2026-11-17', meal: 'dinner' }, to: { day: '2026-11-18', meal: 'lunch' } } },
  ])

  // Au clavier, la même case : « Déplacer » dans la feuille du repas, puis « Mettre ici ».
  await page.reload()
  await ouvreLaSemaine(page)
  await repas(page, 'mardi 17', 'soir').focus()
  await page.keyboard.press('Enter')
  await page.getByRole('dialog', { name: 'Mardi soir' }).getByRole('button', { name: 'Déplacer' }).focus()
  await page.keyboard.press('Enter')
  await expect(bulle).toBeFocused()
  await cible.focus()
  await page.keyboard.press('Enter')
  await expect(bulle).toHaveText('Gratin mercredi midi.')
  expect(envois).toHaveLength(2)
})

test('à 1440 px, au clavier, la carte d’un repas, prévu ou vide, porte l’anneau du système : trait d’encre de 4 px, halo jaune de 11 px', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'pc', HORS_PC)
  await simuleLesRepas(context)
  await page.setViewportSize({ width: 1440, height: 900 })
  await ouvreLaSemaine(page)
  for (const [jour, moment] of [['mardi 17', 'soir'], ['jeudi 19', 'midi']] as const) {
    const anneau = await anneauAuClavier(repas(page, jour, moment))
    expect(anneau.trait, `${jour}, ${moment}`).toBe(TRAIT_D_ENCRE)
    expect(anneau.halo, `${jour}, ${moment}`).toContain(HALO_JAUNE)
  }
})

test('sous 900 px, au clavier, « Plus de choix » et les pastilles des jours portent l’anneau du système, l’ombre gardée', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'pc', 'le focus au clavier se mesure au projet pc')
  await simuleLesRepas(context)
  await page.setViewportSize({ width: 800, height: 900 })
  await ouvreLaSemaine(page)
  const pastilles = page.getByRole('navigation', { name: 'Les jours' }).getByRole('button')
  for (const [nom, bouton] of [
    ['Plus de choix', page.getByRole('button', { name: 'Plus de choix' })],
    ['la pastille d’aujourd’hui', pastilles.and(page.locator('[aria-current="date"]'))],
    ['une autre pastille', pastilles.and(page.locator(':not([aria-current])')).first()],
  ] as const) {
    const anneau = await anneauAuClavier(bouton)
    expect(anneau.trait, nom).toBe(TRAIT_D_ENCRE)
    expect(anneau.halo, nom).toContain(HALO_JAUNE)
    expect(anneau.halo, `${nom} : son ombre dure`).toContain('0px 5px 0px 0px')
  }
})

test('à 1440 px, le nom d’un jour ouvre son détail en panneau à droite, la grille lisible à côté ; Échap le referme et rend le focus au jour', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'pc', HORS_PC)
  await simuleLesRepas(context)
  await page.setViewportSize({ width: 1440, height: 900 })
  await ouvreLaSemaine(page)
  const jour = jours(page).getByRole('link', { name: 'Aujourd’hui' })

  await jour.click()
  const panneau = page.getByRole('dialog', { name: 'Dimanche 15 novembre' })
  await expect(panneau.getByRole('region', { name: 'Midi' })).toContainText('yaourt nature')
  await expect(page).toHaveURL(/\/semaine\/jour\/2026-11-15$/)
  // Le panneau a fini de glisser quand il touche le bord droit ; il prend toute la hauteur.
  await expect.poll(async () => Math.round((await boite(panneau)).x + (await boite(panneau)).width)).toBe(1440)
  const cote = await boite(panneau)
  expect(cote).toMatchObject({ y: 0, width: 480, height: 900 })
  const lundi = await boite(repas(page, 'lundi 16', 'midi'))
  expect(lundi.x + lundi.width, 'les premiers jours de la grille restent à gauche du panneau').toBeLessThan(cote.x)
  await expect(page.getByRole('heading', { level: 1, name: 'Dimanche 15 novembre' })).toHaveCount(0)
  expect(await tropPetits(page)).toEqual([])
  await sansViolation(page)
  await page.screenshot({ path: info.outputPath('semaine-pc-jour.png') })

  await page.keyboard.press('Escape')
  await expect(panneau).toHaveCount(0)
  await expect(page).toHaveURL(/\/semaine$/)
  await expect(jour).toBeFocused()
})

test('à 900 px, un nom de plat trop long pour sa colonne ne se coupe qu’avec un trait d’union', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'pc', HORS_PC)
  await simuleLesRepas(context)
  const longue = JSON.parse(JSON.stringify(SEMAINE).replaceAll('"Gratin"', '"Gratin dauphinois aux trois fromages et lardons fumés maison"')) as typeof SEMAINE
  await page.route('**/api/v1/me/week', (route) => route.fulfill({ json: longue }))
  await page.setViewportSize({ width: 900, height: 900 })
  await ouvreLaSemaine(page)

  // Le navigateur ne dit pas où il pose un trait d'union : un mot coupé d'une ligne à l'autre doit l'être là où la césure est permise.
  const coupesSansTrait = await jours(page).evaluate((liste) => {
    const coupes: string[] = []
    const marcheur = document.createTreeWalker(liste, NodeFilter.SHOW_TEXT)
    for (let noeud = marcheur.nextNode(); noeud !== null; noeud = marcheur.nextNode()) {
      const parent = noeud.parentElement
      if (parent === null || parent.closest('[aria-hidden="true"]') === null || getComputedStyle(parent).hyphens === 'auto') continue
      for (const mot of (noeud.textContent ?? '').matchAll(/\S+/g)) {
        const etendue = document.createRange()
        etendue.setStart(noeud, mot.index)
        etendue.setEnd(noeud, mot.index + mot[0].length)
        if (new Set([...etendue.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top))).size > 1) coupes.push(mot[0])
      }
    }
    return coupes
  })
  expect(coupesSansTrait).toEqual([])
  await expect(repas(page, 'mardi 17', 'soir')).toContainText('dauphinois')
})

test('à 1440 px, dans le panneau du jour, une ligne au nom fait d’un seul long mot se coupe à sa largeur', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'pc', HORS_PC)
  await simuleLesRepas(context)
  const nom = 'a'.repeat(61)
  const lunch = AUJOURDHUI.blocks.lunch
  const jour = { ...AUJOURDHUI, blocks: { ...AUJOURDHUI.blocks, lunch: { ...lunch, lines: [{ ...lunch.lines[0]!, label: nom }] } } }
  await page.route((url) => url.pathname === '/api/v1/days/2026-11-15', (route) => route.fulfill({ json: jour }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await ouvreLaSemaine(page)

  await jours(page).getByRole('link', { name: 'Aujourd’hui' }).click()
  const panneau = page.getByRole('dialog', { name: 'Dimanche 15 novembre' })
  const ligne = panneau.getByRole('region', { name: 'Midi' }).getByRole('button', { name: new RegExp(`^${nom}`) })
  await expect(ligne).toBeVisible()
  await expect.poll(async () => Math.round((await boite(panneau)).x + (await boite(panneau)).width)).toBe(1440)
  expect(await ligne.evaluate((bouton) => bouton.scrollWidth <= bouton.clientWidth)).toBe(true)
  expect((await boite(ligne)).x + (await boite(ligne)).width).toBeLessThanOrEqual((await boite(panneau)).x + (await boite(panneau)).width)
})

test('à 900 et 1440 px, le frigo ouvert en trois colonnes, sans onglets ; à 899 px, ses onglets reviennent', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'pc', HORS_PC)
  await simuleLeFrigo(context)
  await page.goto('/frigo')
  await expect(page.locator('.bulle')).toHaveText('2 parts de lasagnes périmées depuis le 14 novembre : à jeter.')
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => document.querySelector('[data-door]')?.getAnimations().length === 0)

  for (const largeur of [1440, 900]) {
    await page.setViewportSize({ width: largeur, height: 900 })
    await expect(page.getByRole('tablist')).toHaveCount(0)
    const colonnes = await Promise.all(['Frigo', 'Congélateur', 'Placard'].map((coin) => boite(page.getByRole('region', { name: coin }))))
    for (let colonne = 1; colonne < 3; colonne++) {
      expect(colonnes[colonne]!.x, `colonne ${colonne + 1} à droite de la précédente`).toBeGreaterThan(colonnes[colonne - 1]!.x + colonnes[colonne - 1]!.width)
      expect(Math.abs(colonnes[colonne]!.y - colonnes[0]!.y), 'les trois colonnes commencent à la même hauteur').toBeLessThanOrEqual(1)
    }
    await expect(page.getByRole('region', { name: 'Congélateur' }).getByRole('list', { name: 'Les plats' })).toBeVisible()
    await expectNoHorizontalScroll(page, `aucun défilement horizontal à ${largeur} px`)
    expect(await tropPetits(page)).toEqual([])
    await sansViolation(page)
  }
  await page.screenshot({ path: info.outputPath('frigo-pc.png'), fullPage: true })
  expect(await stockageDeLaPage(page)).toEqual({ local: 0, session: 0 })

  // L'écran suit la fenêtre qu'on rétrécit : les onglets reviennent, sur le coin choisi.
  await page.setViewportSize({ width: 899, height: 900 })
  await expect(page.getByRole('tab', { name: 'Frigo' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('region', { name: 'Congélateur' })).toHaveCount(0)
})

test('à 900, 1366 et 1440 px, chaque étiquette d’un produit tient dans son cadre, sous son ruban, au frigo comme au placard, sans sortir du placard', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'pc', HORS_PC)
  await simuleLeFrigo(context)
  const jambon = { product_id: '00000000-0000-4000-8000-0000000000eb', label: 'Jambon blanc', quantity: 5, unit: 'tranches', due_on: null, to_check: false }
  const sauce = { product_id: '00000000-0000-4000-8000-0000000000ec', label: 'Sauce Worcestershire', quantity: 1, unit: 'flacon', due_on: null, to_check: false }
  // Un nom trop long pour l'étiquette se coupe proprement ; sa quantité reste dessus (§ 8).
  const bocal = { product_id: '00000000-0000-4000-8000-0000000000ed', label: 'Sauce tomate basilic bio en bocal de verre recyclable 750 g', quantity: 99999, unit: 'g', due_on: null, to_check: false }
  await context.route('**/api/v1/me/fridge', (route) =>
    route.fulfill({ json: { ...FRIGO, places: { ...FRIGO.places, pantry: { products: [jambon, sauce, bocal, ...FRIGO.places.pantry.products] } } } }),
  )
  await page.goto('/frigo')
  await expect(page.getByRole('region', { name: 'Placard' }).getByRole('button', { name: 'Jambon blanc 5\u00a0tranches' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)

  for (const largeur of [1440, 1366, 900]) {
    await page.setViewportSize({ width: largeur, height: 900 })
    const debordent = await page.locator('[data-product-id]').evaluateAll((etiquettes) =>
      etiquettes.filter((etiquette) => etiquette.scrollWidth > etiquette.clientWidth).map((etiquette) => etiquette.textContent),
    )
    expect(debordent, `à ${largeur} px`).toEqual([])
    // Le dessin d'une étiquette du placard (nom, quantité) commence sous son ruban, au bas de sa marge, et finit avant son bord.
    const horsDeLEtiquette = await page
      .getByRole('region', { name: 'Placard' })
      .locator('[data-product-id]')
      .evaluateAll((etiquettes) =>
        etiquettes
          .filter((etiquette) => {
            const cadre = etiquette.getBoundingClientRect()
            const texte = etiquette.querySelector('[aria-hidden="true"]')!.getBoundingClientRect()
            return texte.top < cadre.top + parseFloat(getComputedStyle(etiquette).paddingTop) - 0.5 || texte.bottom > cadre.bottom + 0.5
          })
          .map((etiquette) => etiquette.textContent),
      )
    expect(horsDeLEtiquette, `à ${largeur} px`).toEqual([])
    const horsDuPlacard = await page
      .getByRole('region', { name: 'Placard' })
      .locator('li:has([data-product-id])')
      .evaluateAll((cases) =>
        cases
          .filter((place) => {
            const planche = place.parentElement!.getBoundingClientRect()
            const etiquette = place.getBoundingClientRect()
            return etiquette.left < planche.left - 0.5 || etiquette.right > planche.right + 0.5
          })
          .map((place) => place.textContent),
      )
    expect(horsDuPlacard, `à ${largeur} px`).toEqual([])
  }
})
