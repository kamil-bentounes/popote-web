import { test, expect } from './garde.ts'
import { ouvreLeBanc, tabJusqua } from './banc.ts'

const ESSAI_COULEURS = '[data-cas="À essayer : au clavier comme au toucher"]'
const SANS_IMAGE = '[data-cas="Sans image : le choix s’ouvre"]'
const AVEC_IMAGE = '[data-cas="L’image choisie, montrée et retirable"]'

test('les couleurs se parcourent au clavier, la prise comprise ; Entrée et Espace choisissent une libre, jamais la prise', async ({ page }) => {
  await ouvreLeBanc(page)
  const couleurs = page.locator(ESSAI_COULEURS)
  const pastille = (nom: string) => couleurs.getByRole('button', { name: nom, exact: true })
  await tabJusqua(page, `${ESSAI_COULEURS} .pastille-couleur`)
  await expect(pastille('Jaune')).toBeFocused()
  await expect(pastille('Jaune')).toHaveAttribute('aria-pressed', 'true')

  await page.keyboard.press('Tab')
  await expect(pastille('Menthe, celle de Léa')).toBeFocused()
  expect(await pastille('Menthe, celle de Léa').evaluate((bouton) => [getComputedStyle(bouton).opacity, getComputedStyle(bouton).borderStyle])).toEqual(['0.35', 'dashed'])
  await page.keyboard.press('Enter')
  await expect(pastille('Menthe, celle de Léa')).toHaveAttribute('aria-pressed', 'false')
  await expect(pastille('Jaune')).toHaveAttribute('aria-pressed', 'true')

  await page.keyboard.press('Tab')
  await page.keyboard.press('Space')
  await expect(pastille('Ciel')).toHaveAttribute('aria-pressed', 'true')
  await expect(pastille('Ciel')).toBeFocused()
  await expect(pastille('Jaune')).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(pastille('Rose')).toHaveAttribute('aria-pressed', 'true')
})

test('le champ d’image ouvre le choix au clavier, montre l’image décodée, et la retire en rendant le focus au choix', async ({ page }) => {
  await ouvreLeBanc(page)
  const champ = page.locator(SANS_IMAGE)
  // Une image dessinée par la page, pas une capture d'écran : sous WebKit, la capture pose un style en ligne que la CSP refuse.
  const dataUrl = await page.evaluate(() => {
    const toile = document.createElement('canvas')
    toile.width = 120
    toile.height = 80
    toile.getContext('2d')!.fillRect(0, 0, 120, 80)
    return toile.toDataURL('image/png')
  })
  const image = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64')
  await tabJusqua(page, `${SANS_IMAGE} button`)
  const choix = page.waitForEvent('filechooser')
  await page.keyboard.press('Enter')
  const selecteur = await choix
  expect(selecteur.isMultiple()).toBe(false)
  await selecteur.setFiles({ name: 'capture.png', mimeType: 'image/png', buffer: image })

  const apercu = champ.getByRole('img', { name: 'La capture que Sam joint' })
  // Un canvas qui n'a rien dessiné garde sa taille par défaut (300 × 150) : celle de l'image prouve qu'elle a été décodée.
  await expect.poll(() => apercu.evaluate((toile: HTMLCanvasElement) => [toile.width, toile.height])).toEqual([120, 80])
  await expect(champ.getByRole('button', { name: 'Retirer l’image' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(apercu).toHaveCount(0)
  await expect(champ.getByRole('button', { name: 'Joindre une capture' })).toBeFocused()
})

test('l’aperçu est l’image choisie, dessinée à sa taille et à ses couleurs', async ({ page }) => {
  await ouvreLeBanc(page)
  const toile = page.locator(AVEC_IMAGE).getByRole('img', { name: 'La capture que Sam joint' })
  await expect.poll(() => toile.evaluate((element: HTMLCanvasElement) => [element.width, element.height])).toEqual([240, 150])
  // La première des six bandes, le jaune du système (#FFC62E).
  expect(await toile.evaluate((element: HTMLCanvasElement) => [...element.getContext('2d')!.getImageData(10, 75, 1, 1).data])).toEqual([255, 198, 46, 255])
})

test('le tableau étroit range la chose et sa durée sur une ligne, la suite dessous, sans en-têtes visibles', async ({ page }) => {
  await ouvreLeBanc(page)
  const tableau = page.getByRole('table', { name: 'Ce que Popote garde' })
  await tableau.scrollIntoViewIfNeeded()
  const ligne = tableau.getByRole('row', { name: /^Les tickets de caisse lus/ })
  const [boiteLigne, chose, duree, suite] = await Promise.all([
    ligne.boundingBox(),
    ligne.getByRole('rowheader').boundingBox(),
    ligne.getByRole('cell', { name: '30 jours' }).boundingBox(),
    ligne.getByRole('cell', { name: 'Effacés aussitôt' }).boundingBox(),
  ])
  expect(duree!.y).toBeCloseTo(chose!.y, 0)
  expect(duree!.x + duree!.width).toBeCloseTo(boiteLigne!.x + boiteLigne!.width, 0)
  expect(suite!.y).toBeGreaterThanOrEqual(chose!.y + chose!.height)
  expect(suite!.width).toBeCloseTo(boiteLigne!.width, 0)
  expect((await tableau.getByRole('rowgroup').first().boundingBox())!.width).toBeLessThanOrEqual(1)
})

test('le tableau large aligne son montant à droite, en-tête compris, et le garde sur une ligne', async ({ page }) => {
  await ouvreLeBanc(page)
  const tableau = page.getByRole('table', { name: 'Les courses de la semaine' })
  const alignement = (cellule: Element) => [getComputedStyle(cellule).textAlign, getComputedStyle(cellule).whiteSpace]
  expect(await tableau.getByRole('columnheader', { name: 'Montant' }).evaluate(alignement)).toEqual(['right', 'nowrap'])
  expect(await tableau.getByRole('cell', { name: '+250,00 €' }).evaluate(alignement)).toEqual(['right', 'nowrap'])
  expect(await tableau.getByRole('cell', { name: 'MARCHÉ DES LICES' }).evaluate(alignement)).toEqual(['left', 'normal'])
})
