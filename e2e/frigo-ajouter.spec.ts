import type { BrowserContext, Page } from '@playwright/test'
import { FRIGO, simuleLApi } from './aides/frigo.ts'
import { expect, test } from './garde.ts'

// « Ajouter » du frigo au clavier (défauts du second passage) : « Envoyer » ne part pas à vide, « Modifier » et « Réessayer » gardent le
// focus dans la feuille, et une unité d'un mot s'accorde avec sa quantité.

test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ context }) => {
  await simuleLApi(context)
})

const unavailable = { status: 503, contentType: 'application/problem+json', json: { title: 'x', code: 'service_indisponible' } }

/** Ce que Popote a compris de « Le dire » : quatre pots de skyr, l'unité au singulier comme l'étiquette la donne. */
async function understandSkyr(context: BrowserContext) {
  await context.route('**/api/v1/stock-recaps', (route) =>
    route.fulfill({
      json: {
        understood: true,
        warnings: [],
        items: [{ type: 'product', name: 'Essai skyr', place: 'fridge', quantity: 4, unit: 'pot', values: 'known' }],
      },
    }),
  )
}

/** Une photo que le navigateur sait décoder et réduire. */
async function decodablePhoto(page: Page) {
  const pixels = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(600, 800)
    canvas.getContext('2d')!.fillRect(0, 0, 600, 800)
    return [...new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg' })).arrayBuffer())]
  })
  return { name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(pixels) }
}

async function openAdd(page: Page, tile: string) {
  await page.goto('/frigo/ajouter')
  const sheet = page.getByRole('dialog', { name: 'Ajouter' })
  await sheet.getByRole('button', { name: tile }).press('Enter')
  return sheet
}

test('« Le dire » : « Envoyer » reste éteint tant que rien n’est écrit', async ({ page }) => {
  const sheet = await openAdd(page, 'Le dire')
  const field = sheet.getByRole('textbox', { name: 'Ce que tu ranges' })
  const send = sheet.getByRole('button', { name: 'Envoyer' })

  await expect(field).toBeFocused()
  await expect(send).toBeDisabled()
  await field.fill('  \n ')
  await expect(send).toBeDisabled()
  await field.fill('4 pots de skyr')
  await expect(send).toBeEnabled()
})

test('le ticket de « Le dire » : « 4 pots », puis « Modifier » pose le focus sur le nom de la première ligne', async ({ page, context }) => {
  await understandSkyr(context)
  const sheet = await openAdd(page, 'Le dire')
  await sheet.getByRole('textbox', { name: 'Ce que tu ranges' }).fill('4 pots de skyr')
  await sheet.getByRole('button', { name: 'Envoyer' }).press('Enter')

  await expect(sheet.getByText('Si j’ai bien compris')).toBeFocused()
  await expect(sheet.getByRole('button', { name: /^Essai skyr Frigo 4\spots connu$/ })).toBeVisible()
  await sheet.getByRole('button', { name: 'Modifier' }).press('Enter')
  await expect(sheet.getByRole('textbox', { name: 'Nom' })).toBeFocused()
})

test('l’étagère dit « 4 pots » d’un produit rangé au pot, « 1 pot » d’un seul, et ne touche pas aux grammes', async ({ page, context }) => {
  const [spinach] = FRIGO.places.fridge.products
  const products = [
    { ...spinach!, product_id: '00000000-0000-4000-8000-0000000000a1', label: 'Essai skyr', quantity: 4, unit: 'pot' },
    { ...spinach!, product_id: '00000000-0000-4000-8000-0000000000a2', label: 'Essai crème', quantity: 1, unit: 'pot' },
    { ...spinach!, product_id: '00000000-0000-4000-8000-0000000000a3', label: 'Essai feta', quantity: 200, unit: 'g' },
  ]
  await context.route('**/api/v1/me/fridge', (route) =>
    route.fulfill({ json: { ...FRIGO, places: { ...FRIGO.places, fridge: { ...FRIGO.places.fridge, products } } } }),
  )
  await page.goto('/frigo')

  await expect(page.getByRole('button', { name: /^Essai skyr 4\spots$/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Essai crème 1\spot$/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Essai feta 200\sg$/ })).toBeVisible()
})

for (const { tile, path, start } of [
  { tile: 'Le dire', path: 'stock-recaps', start: 'Envoyer' },
  { tile: 'Photo du frigo', path: 'stock-photo-recaps', start: 'Prendre la photo' },
  { tile: 'Une étiquette', path: 'assistant/etiquettes', start: 'Photographier l’étiquette' },
]) {
  test(`« ${tile} », Popote ne répond pas : « Réessayer » rend le focus au bouton qui lit, sans le perdre`, async ({ page, context, problemes }) => {
    let calls = 0
    await context.route(`**/api/v1/${path}`, (route) => {
      calls += 1
      return route.fulfill(unavailable)
    })
    const sheet = await openAdd(page, tile)
    if (tile === 'Le dire') {
      await sheet.getByRole('textbox', { name: 'Ce que tu ranges' }).fill('4 pots de skyr')
      await sheet.getByRole('button', { name: start }).press('Enter')
    } else {
      await sheet.locator('input[type="file"]').setInputFiles(await decodablePhoto(page))
    }
    const said = sheet.getByText('Popote ne répond pas.')
    await expect(said).toBeVisible()

    await sheet.getByRole('button', { name: 'Réessayer' }).press('Enter')
    await expect.poll(() => calls).toBe(2)
    // Le navigateur consigne le second 503 après que l'application l'a reçu : sans cette attente, la lecture ci-dessous passe devant.
    await expect.poll(() => problemes.length).toBe(2)
    await expect(said).toBeVisible()
    await expect(sheet.getByRole('button', { name: start })).toBeFocused()
    expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 503/), expect.stringMatching(/status of 503/)])
  })
}
