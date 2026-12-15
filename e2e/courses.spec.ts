import AxeBuilder from '@axe-core/playwright'
import type { Locator, Page } from '@playwright/test'
import { http, HttpResponse } from 'msw'
import { API, connect, fresh, household, problem, retained, SAM, session, shopping } from './aides/cuisiner.ts'
import { rapport } from './aides/contraste.ts'
import { bubbleSaying, lineRow } from './aides/ecrans-cuisiner.ts'
import { expect, test } from './garde.ts'

// Les Courses au clavier et à l'œil (défauts du second passage) : le ticket lu se lit sur la nuit, et chaque geste dont le bouton
// disparaît pose le focus sur ce qui suit, au lieu de le laisser tomber sur `body`.

test.use({ serviceWorkers: 'block' })

const DRAFT_ID = '00000000-0000-4000-a000-0000000000b1'

type Line = { label: string; quantity: null; unit: null; price_cents: number | null }

const line = (label: string, price_cents: number | null, food_id: string | null = null, needs_check = false) => ({
  label,
  quantity: null,
  unit: null,
  price_cents,
  food_id,
  line_key: null,
  needs_check,
  confidence: 0.9,
})

/**
 * Un ticket lu, que l'écran corrige : chaque `PATCH` remplace ses lignes à la version vue. `readings` dit, dans l'ordre, ce que rendent
 * les lectures (`503`, puis le brouillon) ; `gone`, que le brouillon a échu avant la première correction.
 */
function receipt({ readings = ['draft'], gone = false }: { readings?: ('draft' | 'unavailable')[]; gone?: boolean } = {}) {
  let draft = {
    id: DRAFT_ID,
    version: 1,
    expires_at: '2026-12-22T10:00:00Z',
    receipt_id: null,
    store: 'Essai Marché',
    total_cents: 365,
    needs_check: true,
    lines: [line('ESSAI NOIX 200G', 415, 'f1'), line('ESSAI POMMES', 250, null, true), line('REMISE', -300)],
  }
  const left = [...readings]
  return [
    http.post(`${API}/receipt-readings`, () =>
      left.shift() === 'unavailable'
        ? problem(503, 'service_indisponible')
        : HttpResponse.json(draft, { status: 201, headers: { ETag: `"v${draft.version}"` } }),
    ),
    http.get(`${API}/receipt-drafts/:id`, () => (gone ? problem(404, 'brouillon_introuvable') : fresh(draft))),
    http.patch(`${API}/receipt-drafts/:id`, async ({ request }) => {
      if (gone) return problem(404, 'brouillon_introuvable')
      const { lines } = (await request.json()) as { lines: Line[] }
      draft = { ...draft, version: draft.version + 1, lines: lines.map((each) => line(each.label, each.price_cents)) }
      return fresh(draft, { headers: { ETag: `"v${draft.version}"` } })
    }),
  ]
}

/** Les Courses de Sam, une session en courses pour les lasagnes, et le ticket donné. */
async function openShopping(page: Page, ticket = receipt(), atHomeRefusal: string | null = null) {
  const unexpected: string[] = []
  const api = household([session(1, { state: 'shopping', recipes: [retained(1, 4)] })])
  await connect(page, SAM, [...api.handlers, ...shopping(api, { atHomeRefusal }), ...ticket], unexpected)
  return unexpected
}

/** Une photo que le navigateur sait décoder, choisie après « Prendre le ticket en photo » touché au clavier. */
async function takeReceiptPhoto(page: Page) {
  await page.getByRole('button', { name: 'Prendre le ticket en photo' }).focus()
  await page.keyboard.press('Enter')
  const pixels = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(600, 1200)
    canvas.getContext('2d')!.fillRect(0, 0, 600, 1200)
    return [...new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg' })).arrayBuffer())]
  })
  await page.locator('input[type="file"]').setInputFiles({ name: 'IMG_0003.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(pixels) })
}

/** La couleur d'un texte, et celle du premier fond peint derrière lui. */
const inkAndGround = (text: Locator) =>
  text.evaluate((element) => {
    let painted: Element | null = element
    while (painted !== null && getComputedStyle(painted).backgroundColor === 'rgba(0, 0, 0, 0)') painted = painted.parentElement
    return [getComputedStyle(element).color, painted === null ? 'rgb(255, 255, 255)' : getComputedStyle(painted).backgroundColor] as const
  })

const ticketLines = (page: Page) => page.getByRole('list', { name: 'Les lignes du ticket' }).getByRole('button')

/** La feuille ouverte au clavier sur une ligne du ticket. */
async function correct(page: Page, label: string) {
  await page.getByRole('button', { name: `Corriger ${label},` }).press('Enter')
  return page.getByRole('dialog', { name: 'Corriger la ligne' })
}

test('le ticket lu se lit sur la nuit : l’en-tête, le magasin, le total et les lignes sont à l’encre', async ({ page }) => {
  const unexpected = await openShopping(page)
  await page.goto('/courses/ticket')
  await takeReceiptPhoto(page)
  await expect(bubbleSaying(page, '1 ligne reconnue.')).toBeVisible()

  for (const text of [
    page.getByRole('heading', { name: 'Le ticket', level: 1 }),
    page.getByRole('heading', { name: 'Essai Marché' }),
    page.getByText('Total', { exact: true }),
    page.getByText(/^3,65\s€$/),
    page.getByText('Le total ne tombe pas juste : à vérifier.'),
    page.getByText('ESSAI NOIX 200G'),
    page.getByText('ESSAI POMMES'),
  ]) {
    await expect(text).toBeVisible()
    const [ink, ground] = await inkAndGround(text)
    expect(rapport(ink, ground), `${await text.textContent()} : ${ink} sur ${ground}`).toBeGreaterThanOrEqual(4.5)
  }
  expect((await new AxeBuilder({ page }).withRules(['color-contrast']).analyze()).violations).toEqual([])
  expect(unexpected).toEqual([])
})

test('chaque ligne du ticket se nomme par tout ce qu’elle montre : son texte, « à vérifier » et son prix', async ({ page }) => {
  const unexpected = await openShopping(page)
  await page.goto('/courses/ticket')
  await takeReceiptPhoto(page)
  await expect(ticketLines(page)).toHaveCount(3)

  const names = [/^Corriger ESSAI NOIX 200G, 4,15\s€$/, /^Corriger ESSAI POMMES, à vérifier, 2,50\s€$/, /^Corriger REMISE, -3\s€$/]
  for (const [index, name] of names.entries()) await expect(ticketLines(page).nth(index)).toHaveAccessibleName(name)
  const axe = await new AxeBuilder({ page }).include('ul[aria-label="Les lignes du ticket"]').withRules(['label-content-name-mismatch']).analyze()
  expect(axe.violations).toEqual([])
  expect(unexpected).toEqual([])
})

test('le ticket au clavier : lu, relu après « Réessayer », le focus va à la phrase de Popote', async ({ page, problemes }) => {
  const unexpected = await openShopping(page, receipt({ readings: ['unavailable', 'draft'] }))
  await page.goto('/courses/ticket')
  await takeReceiptPhoto(page)
  const failed = bubbleSaying(page, 'Je n’ai pas réussi à lire.')
  await expect(failed).toBeVisible()
  await expect(failed).toBeFocused()
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 503/)])

  await page.getByRole('button', { name: 'Réessayer' }).press('Enter')
  const read = bubbleSaying(page, '1 ligne reconnue.')
  await expect(read).toBeVisible()
  await expect(read).toBeFocused()
  expect(unexpected).toEqual([])
})

test('« Retirer la ligne » au clavier : le focus va à la ligne qui la précède sur le ticket', async ({ page }) => {
  const unexpected = await openShopping(page)
  await page.goto('/courses/ticket')
  await takeReceiptPhoto(page)
  await expect(ticketLines(page)).toHaveCount(3)

  const sheet = await correct(page, 'REMISE')
  await sheet.getByRole('button', { name: 'Retirer la ligne' }).press('Enter')
  await expect(ticketLines(page)).toHaveCount(2)
  await expect(sheet).toBeHidden()
  await expect(page.getByRole('button', { name: 'Corriger ESSAI POMMES,' })).toBeFocused()
  expect(unexpected).toEqual([])
})

test('un ticket lu qui a échu à la correction : la phrase de Popote prend le focus et dit de reprendre la photo', async ({ page, problemes }) => {
  const unexpected = await openShopping(page, receipt({ gone: true }))
  await page.goto('/courses/ticket')
  await takeReceiptPhoto(page)
  await expect(ticketLines(page)).toHaveCount(3)

  const sheet = await correct(page, 'REMISE')
  await sheet.getByRole('button', { name: 'Retirer la ligne' }).press('Enter')
  await expect(page.getByText('Ce ticket lu n’existe plus : reprends la photo.')).toBeVisible()
  await expect(sheet).toBeHidden()
  await expect(bubbleSaying(page, 'Prends le ticket en photo,')).toBeFocused()
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 404/)])
  expect(unexpected).toEqual([])
})

test('« Corriger la ligne » avec un prix faux : le focus va au champ du prix, qui dit son erreur', async ({ page }) => {
  const unexpected = await openShopping(page)
  await page.goto('/courses/ticket')
  await takeReceiptPhoto(page)

  const sheet = await correct(page, 'ESSAI POMMES')
  await sheet.getByRole('textbox', { name: 'Prix' }).fill('abc')
  await sheet.getByRole('button', { name: 'Valider' }).press('Enter')
  const price = sheet.getByRole('textbox', { name: 'Prix' })
  await expect(price).toBeFocused()
  await expect(price).toHaveAccessibleDescription('Un prix comme « 2,95 », entre -999,99 et 999,99.')

  await sheet.getByRole('textbox', { name: 'Ce qui est écrit' }).fill(' ')
  await sheet.getByRole('button', { name: 'Valider' }).press('Enter')
  await expect(sheet.getByRole('textbox', { name: 'Ce qui est écrit' })).toBeFocused()
  expect(unexpected).toEqual([])
})

test('« Ajouter un article » refusé : le focus va au premier champ en erreur, qui la dit', async ({ page }) => {
  const unexpected = await openShopping(page)
  await page.goto('/courses')
  await page.getByRole('button', { name: 'Ajouter un article' }).press('Enter')
  const sheet = page.getByRole('dialog', { name: 'Ajouter un article' })
  const name = sheet.getByRole('textbox', { name: 'L’article' })
  const amount = sheet.getByRole('textbox', { name: 'Combien ? (facultatif)' })
  const add = sheet.getByRole('button', { name: 'Ajouter' })

  await amount.fill('4,5')
  await add.press('Enter')
  await expect(name).toBeFocused()
  await expect(name).toHaveAccessibleDescription('Dis-moi quoi acheter.')

  await name.fill('Essai noix')
  await add.press('Enter')
  await expect(amount).toBeFocused()
  await expect(amount).toHaveAccessibleDescription('Un nombre entier de pièces.')
  expect(unexpected).toEqual([])
})

test('« Changer de rayon » au clavier : le focus suit la ligne dans son nouveau rayon, sur son « … »', async ({ page }) => {
  const unexpected = await openShopping(page)
  await page.goto('/courses')
  const produce = page.getByRole('region', { name: 'Fruits et légumes', exact: true })
  await produce.getByRole('button', { name: 'Plus d’actions pour Épinards' }).press('Enter')
  const sheet = page.getByRole('dialog', { name: 'Épinards' })
  await sheet.getByRole('button', { name: 'Changer de rayon' }).press('Enter')
  await page.getByRole('dialog', { name: 'Dans quel rayon ?' }).getByRole('button', { name: 'Frais' }).press('Enter')

  const chilled = page.getByRole('region', { name: 'Frais', exact: true })
  await expect(lineRow(page, 'Épinards')).toHaveCount(1)
  await expect(chilled.getByRole('button', { name: 'Plus d’actions pour Épinards' })).toBeFocused()
  expect(unexpected).toEqual([])
})

for (const [refusal, phrase] of [
  ['pas_une_recette', 'Plus aucune recette ne demande cette ligne.'],
  ['ligne_changee', 'Cette ligne vient de changer.'],
]) {
  test(`« Non, j’en ai » refusé (${refusal}) : la bulle dit pourquoi, le focus revient au « … » de la ligne restée`, async ({ page, problemes }) => {
    const unexpected = await openShopping(page, receipt(), refusal)
    await page.goto('/courses')
    const more = page.getByRole('button', { name: 'Plus d’actions pour Épinards' })
    await more.press('Enter')
    await page.getByRole('dialog', { name: 'Épinards' }).getByRole('button', { name: 'Retirer' }).press('Enter')
    const question = page.getByRole('dialog', { name: 'Sans épinards, pas de lasagnes aux épinards et ricotta.' })
    await question.getByRole('button', { name: 'Non, j’en ai' }).press('Enter')

    await expect(bubbleSaying(page, phrase)).toBeVisible()
    await expect(more).toBeFocused()
    expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 409/)])
    expect(unexpected).toEqual([])
  })
}
