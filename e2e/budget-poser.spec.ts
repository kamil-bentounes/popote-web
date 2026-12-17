import AxeBuilder from '@axe-core/playwright'
import type { Locator, Page } from '@playwright/test'
import { test, expect, expectNoHorizontalScroll } from './garde.ts'
import { CONTROLES } from './banc.ts'
import { BROUILLON, LEA, PROBLEME, SAM, charge, euros, simuleLApi } from './aides/budget-poser.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

// Aux crédits : le crédit auto, dit dans la voiture, s'y montre en pointillés (§ 5.2, « charge déjà dite ailleurs »).
const AUX_CREDITS = {
  ...BROUILLON,
  theme: 2,
  charges: [...BROUILLON.charges, charge('00000000-0000-4000-8000-0000000000c1', 'car_loan', 'Crédit auto', 'shared', null, 25_000, 3)],
  totals: { ...BROUILLON.totals, shared: euros(34_000) },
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

// L'anneau de focus déborde du curseur (contour décalé, ombre jaune) : il ne doit cacher aucun texte autour.
async function textesSousLAnneau(curseur: Locator) {
  return curseur.evaluate((input) => {
    const style = getComputedStyle(input)
    const ombre = Math.max(0, ...[...style.boxShadow.matchAll(/(-?[\d.]+)px/g)].map((nombre) => Number(nombre[1])))
    const debord = Math.max(ombre, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset))
    const boite = input.getBoundingClientRect()
    const anneau = { haut: boite.top - debord, bas: boite.bottom + debord, gauche: boite.left - debord, droite: boite.right + debord }
    const textes: string[] = []
    const parcours = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let noeud = parcours.nextNode(); noeud !== null; noeud = parcours.nextNode()) {
      if (noeud.textContent?.trim() === '') continue
      const plage = document.createRange()
      plage.selectNodeContents(noeud)
      const touche = [...plage.getClientRects()].some(
        (ligne) => ligne.bottom > anneau.haut && ligne.top < anneau.bas && ligne.right > anneau.gauche && ligne.left < anneau.droite,
      )
      if (touche) textes.push(noeud.textContent?.trim() ?? '')
    }
    return textes
  })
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
  await expectNoHorizontalScroll(page)
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])

  // « Loyer ou crédit » demande lequel, avant tout.
  await carte.getByRole('button', { name: 'Loyer ou crédit' }).click()
  await expect(carte.getByRole('group', { name: 'Loyer, ou crédit ?' })).toBeVisible()
  await expectNoHorizontalScroll(page)
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])

  // La ligne la plus haute : par an, avec ses douze mois.
  await carte.getByRole('button', { name: 'Copropriété' }).click()
  await carte.getByText('Par an', { exact: true }).click()
  await expect(carte.getByRole('group', { name: 'Elle tombe quand, la prochaine fois ?' }).getByRole('radio')).toHaveCount(12)
  await expectNoHorizontalScroll(page)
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
  await expectNoHorizontalScroll(page)
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
})

test('le récapitulatif : « Modifier » et « C’est tout bon » tiennent chacun sur une ligne', async ({ page, context }) => {
  await simuleLApi(context, { ...BROUILLON, theme: null, forgotten: [] })
  await page.goto('/budget/poser')
  await page.getByRole('button', { name: 'Rien de tout ça' }).click()
  await page.evaluate(() => document.fonts.ready)
  for (const name of ['Modifier', 'C’est tout bon']) {
    const button = page.getByRole('button', { name, exact: true })
    await expect(button).toBeVisible()
    const lines = await button.evaluate((element) => {
      const range = document.createRange()
      range.selectNodeContents(element)
      return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size
    })
    expect(lines, name).toBe(1)
  }
  await expectNoHorizontalScroll(page)
})

// Au partage (§ 5.4), 90 € par mois à deux. Les parts, comme l'API les rend : la première place d'abord.
const AU_PARTAGE = { ...BROUILLON, plan_version: 7, step: 'share', theme: null }
const TOTAL = 9_000
function parts(firstCents: number) {
  const [sam, lea] = [firstCents, TOTAL - firstCents]
  return [
    { seat_id: SAM, slot: 1, share: euros(sam), effort_percent: Math.round((sam * 100) / 260_000) },
    { seat_id: LEA, slot: 2, share: euros(lea), effort_percent: Math.round((lea * 100) / 140_000) },
  ]
}

// Chaque ligne d'un libellé de choix, mesurée dans la boîte de son bouton : décentrée, ou collée au bord.
async function libellesDecentres(carte: Locator) {
  return carte.locator('label:has(> input[type=radio])').evaluateAll((labels) =>
    labels.flatMap((label) => {
      const boite = label.getBoundingClientRect()
      const dedans = { haut: boite.top + label.clientTop, bas: boite.top + label.clientTop + label.clientHeight, gauche: boite.left + label.clientLeft }
      const droite = dedans.gauche + label.clientWidth
      const lignes = [...label.childNodes]
        .filter((noeud) => noeud.nodeType === Node.TEXT_NODE)
        .flatMap((noeud) => {
          const plage = document.createRange()
          plage.selectNodeContents(noeud)
          return [...plage.getClientRects()]
        })
      const haut = Math.min(...lignes.map((ligne) => ligne.top))
      const bas = Math.max(...lignes.map((ligne) => ligne.bottom))
      const nom = label.textContent?.trim() ?? ''
      return [
        ...lignes
          .filter((ligne) => Math.abs(ligne.left - dedans.gauche - (droite - ligne.right)) > 2)
          .map((ligne) => `${nom} : ligne à ${Math.round(ligne.left - dedans.gauche)} px de la gauche, ${Math.round(droite - ligne.right)} px de la droite`),
        ...(haut - dedans.haut < 2 || dedans.bas - bas < 2 ? [`${nom} : collé au bord (${Math.round(haut - dedans.haut)} px en haut, ${Math.round(dedans.bas - bas)} px en bas)`] : []),
      ]
    }),
  )
}

test('le partage : « Selon les revenus », sur deux lignes à 390 px, reste centré dans son bouton comme ses voisins', async ({ page, context }) => {
  await simuleLApi(context, AU_PARTAGE)
  await context.route('**/api/v1/budget/share**', (route) =>
    route.fulfill({
      json: {
        total: euros(TOTAL),
        custom_bps: null,
        rules: [
          { rule: 'income', available: true, sum: euros(TOTAL), parts: parts(5_850) },
          { rule: 'half', available: true, sum: euros(TOTAL), parts: parts(4_500) },
        ],
      },
    }),
  )
  await page.goto('/budget/poser')
  const carte = page.getByRole('region', { name: 'Le partage' })
  await expect(carte.getByRole('list', { name: 'Les parts' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  expect(await libellesDecentres(carte)).toEqual([])
})

test('« Autre » au clavier : les flèches font bouger les deux curseurs liés, « C’est bon » attend le calcul ; 44 px, axe, anneau qui ne cache rien', async ({ page, context }) => {
  const writes: string[] = []
  let answer = () => {}
  const held = new Promise<void>((resolve) => (answer = resolve))
  await simuleLApi(context, AU_PARTAGE)
  await context.route('**/api/v1/budget/share**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/budget/share') {
      writes.push(route.request().method())
      return route.fulfill({ status: 500, contentType: PROBLEME, json: { title: 'x' } })
    }
    const bps = url.searchParams.get('custom_bps')
    // Le calcul de 53 % tarde : « C'est bon » doit rester en pause jusqu'à sa réponse.
    if (bps === '5300') await held
    const custom = bps === null ? [] : [{ rule: 'custom', available: true, sum: euros(TOTAL), parts: parts((TOTAL * Number(bps)) / 10_000) }]
    return route.fulfill({
      json: {
        total: euros(TOTAL),
        custom_bps: bps === null ? null : Number(bps),
        rules: [
          { rule: 'income', available: true, sum: euros(TOTAL), parts: parts(5_850) },
          { rule: 'half', available: true, sum: euros(TOTAL), parts: parts(4_500) },
          ...custom,
        ],
      },
    })
  })
  await page.goto('/budget/poser')
  const carte = page.getByRole('region', { name: 'Le partage' })
  await expect(carte.getByRole('list', { name: 'Les parts' })).toBeVisible()
  await carte.getByText('Autre', { exact: true }).click()
  const mine = carte.getByRole('slider', { name: 'Ta part' })
  const theirs = carte.getByRole('slider', { name: 'La part de Léa' })
  await expect(carte.getByRole('list', { name: 'Les parts' })).toBeVisible()

  await mine.focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(mine).toHaveValue('53')
  await expect(theirs).toHaveValue('47')
  expect(await mine.evaluate((curseur) => curseur.matches(':focus-visible'))).toBe(true)
  expect(await textesSousLAnneau(mine)).toEqual([])
  await expect(theirs).toHaveAttribute('aria-valuetext', '47\u202f%')
  await expect(carte.getByText('Je calcule…')).toBeVisible()
  const confirm = carte.getByRole('button', { name: 'C’est bon' })
  await confirm.focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Space')
  await expect(confirm).toHaveAttribute('aria-disabled', 'true')
  expect(writes).toEqual([])

  answer()
  await expect(carte.getByRole('listitem').first()).toContainText(/47,70\s€/)
  await expect(confirm).not.toHaveAttribute('aria-disabled')
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)
  await expectNoHorizontalScroll(page)
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])

  await theirs.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(theirs).toHaveValue('46')
  await expect(mine).toHaveValue('54')
  expect(await textesSousLAnneau(theirs)).toEqual([])
})
