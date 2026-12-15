import { readFileSync } from 'node:fs'
import type { BrowserContext, Page, TestInfo } from '@playwright/test'
import type { components } from '../../src/api/schema.d.ts'
import { encodeWav, WAV_RATE } from '../../src/today/voice/wav.ts'
import { FRIGO } from '../aides/frigo.ts'
import { capture, expect } from '../garde.ts'
import { ask, MEAL_SENTENCE, noted, pendingRecap, signIn, textOf, type Run } from './scenarios.ts'

type Schemas = components['schemas']

/**
 * Les fichiers des jeux que la passe fait lire sur l'essai, hors du dépôt (docs/exploitation-front.md). Sur le banc, `null` : le clip et
 * les photos sont fabriqués, le routeur factice ne les lit pas.
 */
export interface Samples {
  /** Un clip WAV du jeu `dictee` qui dit un repas. */
  dictation: string
  /** Un clip WAV qui dit la dépense du scénario 8 (`EXPENSE_SENTENCE`). */
  expense: string
  /** Une photo du jeu `etiquette`. */
  label: string
  /** Une photo du jeu `ticket`. */
  receipt: string
}

const TRANSCRIPTIONS = '**/api/v1/assistant/transcriptions'
const LABELS = '**/api/v1/assistant/etiquettes'
const STOCK_PHOTOS = '**/api/v1/stock-photo-recaps'

// Ce que le routeur factice lit sur l'étiquette et sur le ticket fabriqués.
const LABEL_READ: Schemas['LabelReading'] = { name: 'Skyr nature', basis: 'per_100g', kcal: 62, protein_g: 10.5, portion_g: null, unit: null }
const receiptLine = (name: string, quantity: number | null, unit: string | null): Schemas['PhotoRecapProduct'] => ({
  type: 'product',
  name,
  place: 'fridge',
  quantity,
  unit,
  values: 'none',
  already_there: false,
  confidence: 'sure',
})
const RECEIPT_SEEN: Schemas['StockPhotoRecap'] = {
  understood: true,
  items: [receiptLine('Lait demi-écrémé', 1, 'L'), receiptLine('Compote de pommes', 4, 'pots'), receiptLine('Pâtes penne', 500, 'g')],
  warnings: [],
}

/**
 * Ce que les scénarios 5 et 6 demandent en plus au routeur factice : la dictée rend la phrase du repas (scénario 3), l'étiquette et le
 * ticket rendent leur lecture, et le frigo se lit. Enregistré après `routeFakeApi`, il passe avant lui ; le reste lui revient.
 */
export async function routeFakeReadings(context: BrowserContext) {
  await context.route('**/api/**', async (route) => {
    const request = route.request()
    switch (`${request.method()} ${new URL(request.url()).pathname}`) {
      case 'GET /api/v1/me/preferences':
        return route.fulfill({ json: { person: { speak_replies: false }, device: { hands_free: false } } })
      case 'POST /api/v1/assistant/transcriptions':
        return route.fulfill({ json: { text: MEAL_SENTENCE } })
      case 'POST /api/v1/assistant/etiquettes':
        return route.fulfill({ json: LABEL_READ })
      case 'POST /api/v1/stock-photo-recaps':
        return route.fulfill({ json: RECEIPT_SEEN })
      case 'GET /api/v1/me/fridge':
        return route.fulfill({ json: FRIGO })
      case 'GET /api/v1/foods':
        return route.fulfill({ json: { items: [], next_cursor: null } })
      default:
        return route.fallback()
    }
  })
}

/**
 * 5. Une dictée : le clip passe par le micro de la page, la dictée le lit une fois, et sa phrase part comme un tour ; le mode vocal
 * montre le texte compris et le récapitulatif, et le fil relu garde la phrase une fois, le récapitulatif en attente, rien de noté.
 */
export async function dictation(run: Run, samples: Samples | null, info: TestInfo) {
  const { page, server } = run
  await playInMicrophone(page, samples === null ? await fakeClip() : readFileSync(samples.dictation))
  await signIn(run)
  const before = await server.today()
  const heard = page.waitForResponse(TRANSCRIPTIONS)
  await page.getByRole('button', { name: 'Parler', exact: true }).click()
  const mode = page.getByRole('dialog', { name: 'Mode vocal' })

  const response = await heard
  const sent = response.request()
  expect(sent.headers()['content-type'], 'le son part en WAV').toBe('audio/wav')
  expect(sent.postDataBuffer()?.subarray(0, 4).toString('latin1'), 'le corps est un WAV').toBe('RIFF')
  expect(response.status(), 'la dictée lit le clip').toBe(200)
  const { text } = (await response.json()) as Schemas['Transcription']
  await expect(mode, 'le mode vocal montre le texte compris').toContainText(text.trim())
  await expect(mode.getByRole('button', { name: 'Valider', exact: true }), 'puis le récapitulatif').toBeVisible()
  await capture(page, info, '5-dictee.png')

  const thread = await server.thread()
  const said = (thread?.messages ?? []).filter(({ role, segments }) => role === 'person' && textOf(segments) === text.trim())
  expect(said, 'le fil relu garde la phrase dictée une fois').toHaveLength(1)
  const block = await pendingRecap(server)
  for (const { label } of block.content.lines) await expect(mode, 'le récapitulatif affiché est celui du fil relu').toContainText(label)
  expect(noted(await server.today()), 'rien n’est noté avant « Valider »').toEqual(noted(before))
}

/**
 * 6. Une étiquette, puis un ticket : les valeurs lues sont proposées, aucune n'est retenue sans « Enregistrer » ; les lignes du ticket
 * arrivent décochées, et rien n'est rangé. La base relue le confirme : aucun produit appris, le récapitulatif intact, le frigo inchangé.
 */
export async function labelAndReceipt(run: Run, samples: Samples | null, info: TestInfo) {
  const { page, server } = run
  await signIn(run)
  const foodsBefore = await server.foods()
  await ask(page, MEAL_SENTENCE)
  const block = await pendingRecap(server)
  const estimated = block.content.lines.find(({ mark }) => mark === 'estime')
  if (estimated === undefined) throw new Error('le récapitulatif relu n’a pas de ligne estimée, que l’étiquette préciserait')
  const line = page.locator('[data-block]').last().getByRole('listitem').filter({ hasText: estimated.label })

  const read = page.waitForResponse(LABELS)
  const chooser = page.waitForEvent('filechooser')
  await line.getByRole('button', { name: 'Photo de l’étiquette' }).click()
  await (await chooser).setFiles(samples === null ? await fakePhoto(page, 'etiquette.jpg') : samples.label)
  const response = await read
  expect(response.status(), 'l’étiquette est lue').toBe(200)
  const reading = (await response.json()) as Schemas['LabelReading']
  expect([reading.kcal, reading.protein_g], 'une valeur au moins est lisible').not.toEqual([null, null])
  const proposed = line.getByRole('spinbutton')
  await expect(proposed.first(), 'les valeurs lues sont proposées, à relire').toHaveValue(shown(reading.kcal))
  await expect(proposed.nth(1)).toHaveValue(shown(reading.protein_g))
  await capture(page, info, '6-etiquette.png')
  expect(await server.foods(), 'aucun produit appris sans « Enregistrer »').toEqual(foodsBefore)
  expect((await pendingRecap(server)).version, 'le récapitulatif relu n’a pas changé').toBe(block.version)

  const fridgeBefore = await server.fridge()
  await page.goto('/frigo')
  await page.getByRole('link', { name: 'Ajouter', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'Ajouter' })
  await sheet.getByRole('button', { name: 'Photo du frigo' }).click()
  await sheet.locator('label').filter({ has: page.getByRole('radio', { name: 'Un ticket de caisse' }) }).click()
  const seen = page.waitForResponse(STOCK_PHOTOS)
  await sheet.locator('input[type="file"]').setInputFiles(samples === null ? await fakePhoto(page, 'ticket.jpg') : samples.receipt)
  const recap = (await (await seen).json()) as Schemas['StockPhotoRecap']
  expect(recap.items.length, 'le ticket est lu').toBeGreaterThan(0)
  const ticket = sheet.getByRole('region', { name: 'À ranger' })
  await expect(ticket.getByRole('checkbox'), 'une ligne par chose lue').toHaveCount(recap.items.length)
  for (const box of await ticket.getByRole('checkbox').all()) await expect(box, 'aucune ligne cochée d’avance').not.toBeChecked()
  await expect(sheet.getByRole('button', { name: 'Ajouter 0 produit' }), 'rien à ranger sans un geste').toBeDisabled()
  await capture(page, info, '6-ticket.png')
  expect(await server.fridge(), 'rien n’est rangé sans un geste').toEqual(fridgeBefore)
}

const shown = (value: number | null) => (value === null ? '' : String(value))

/**
 * Le micro de la page joue le clip une fois, puis se tait : rouvert après la réponse, il n'est plus que silence. Playwright ne pose
 * `--use-file-for-fake-audio-capture` qu'au lancement du navigateur, que le banc partage avec toutes ses pages : le clip passe donc
 * par `getUserMedia`, juste avant l'écoute de l'appli. À poser avant `page.goto`.
 */
export async function playInMicrophone(page: Page, clip: Buffer) {
  await page.addInitScript((base64) => {
    // Une page d'erreur du navigateur (serveur injoignable) n'a pas de micro : rien à remplacer.
    if (navigator.mediaDevices === undefined) return
    let clip: Uint8Array | null = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext()
      await context.resume()
      const destination = context.createMediaStreamDestination()
      if (clip !== null) {
        const source = context.createBufferSource()
        source.buffer = await context.decodeAudioData(clip.buffer as ArrayBuffer)
        clip = null
        source.connect(destination)
        // L'écoute se branche une fois le micro rendu : le clip part un peu après, pour ne pas perdre son premier mot.
        setTimeout(() => source.start(), 300)
      }
      return destination.stream
    }
  }, clip.toString('base64'))
}

/** Un clip fabriqué : une voix (des harmoniques au rythme des syllabes), puis le silence qui finit la phrase. */
export async function fakeClip(): Promise<Buffer> {
  const voice = Float32Array.from({ length: WAV_RATE * 1.2 }, (_, index) => {
    const time = index / WAV_RATE
    const syllables = 0.5 + 0.5 * Math.sin(2 * Math.PI * 4 * time)
    return 0.3 * syllables * [1, 2, 3].reduce((sum, harmonic) => sum + Math.sin(2 * Math.PI * 160 * harmonic * time) / harmonic, 0)
  })
  const silence = new Float32Array(WAV_RATE * 2)
  return Buffer.from(await encodeWav([new Float32Array(WAV_RATE * 0.2), voice, silence], WAV_RATE).arrayBuffer())
}

/** Une photo que le navigateur sait décoder et réduire ; le routeur factice ne la lit pas. */
async function fakePhoto(page: Page, name: string) {
  const pixels = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(800, 600)
    const context = canvas.getContext('2d')!
    context.fillStyle = '#f4ecd8'
    context.fillRect(0, 0, 800, 600)
    return [...new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg' })).arrayBuffer())]
  })
  return { name, mimeType: 'image/jpeg', buffer: Buffer.from(pixels) }
}
