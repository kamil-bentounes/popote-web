import type { Browser, Locator, Page, TestInfo } from '@playwright/test'
import { expect, surveille } from '../garde.ts'
import { household, retained, session, titleOf } from './cuisiner.ts'

// Ce que les scénarios au clic du monde Cuisiner partagent : le second téléphone, les sessions de départ et la lecture des écrans.

/** Le téléphone de Léa : un autre navigateur, réglé comme celui du projet. */
export async function secondPhone(browser: Browser, info: TestInfo) {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, locale, timezoneId, baseURL } = info.project.use
  const context = await browser.newContext({
    viewport,
    userAgent,
    deviceScaleFactor,
    isMobile,
    hasTouch,
    locale,
    timezoneId,
    baseURL,
    serviceWorkers: 'block',
  })
  const page = await context.newPage()
  return { context, page, problems: await surveille(page) }
}

export const bubbleSaying = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text })

/** Les recettes de l’exemple de la spec (§ 20) : 6 parts de lasagnes, 4 de curry. */
export const EXAMPLE = [retained(1, 6), retained(2, 4)]

export const inKitchen = () => household([session(1, { state: 'cooking', recipes: EXAMPLE })])

export const kitchenOf = (id: string) => `/cuisiner/session/${id}/cuisine`

export const cardSaying = (page: Page, text: string) => page.getByRole('heading', { level: 2, name: text })

export const ring = (page: Page, done: number, total: number) =>
  page.getByText(`${done} ${done > 1 ? 'étapes faites' : 'étape faite'} sur ${total}`, { exact: true })

export const timers = (page: Page) => page.getByRole('list', { name: 'Pendant ce temps' }).getByRole('listitem')

export const alarm = (page: Page) => page.getByRole('dialog', { name: 'Un minuteur sonne' })

export const OVEN_TIMER = `Four · ${titleOf(1)}`
export const HOB_TIMER = `Plaques · ${titleOf(2)}`

export const toStore = () => household([session(1, { state: 'to_store', recipes: EXAMPLE })])

export const storingOf = (id: string) => `/cuisiner/session/${id}/ranger`

export const dressingCard = (page: Page, rank: number) => page.getByRole('region', { name: titleOf(rank) })

/** Les poids d'une carte du dressage, « Sam : 3 × 246 g · Léa : 148 g + 148 g + 146 g », barquette par barquette. */
export async function containerWeights(card: Locator) {
  const shares = (await card.getByRole('paragraph').first().textContent()) ?? ''
  return [...shares.matchAll(/(?:(\d+) × )?(\d+)\sg/g)].flatMap(([, count, grams]) => Array(Number(count ?? 1)).fill(Number(grams)))
}
export const sum = (weights: number[]) => weights.reduce((total, weight) => total + weight, 0)

/** La case d'un article de la liste de courses, et sa ligne. */
export const box = (page: Page, name: string) => page.getByRole('checkbox', { name, exact: true })
export const lineRow = (page: Page, name: string) => page.getByRole('listitem').filter({ has: box(page, name) })

/** Coche ces articles, un à un, chacun attendu coché avant le suivant. */
export async function check(page: Page, ...names: string[]) {
  for (const name of names) {
    await box(page, name).click()
    await expect(box(page, name)).toBeChecked()
  }
}

/** Glisser la ligne au doigt, de `dx` pixels : le geste du téléphone, que la souris ne fait pas. */
export async function swipe(row: Locator, dx: number) {
  const { x, y, width, height } = (await row.boundingBox())!
  const at = (clientX: number) => ({ pointerType: 'touch', pointerId: 1, isPrimary: true, clientX, clientY: y + height / 2 })
  await row.dispatchEvent('pointerdown', at(x + width / 2))
  await row.dispatchEvent('pointermove', at(x + width / 2 + dx))
  await row.dispatchEvent('pointerup', at(x + width / 2 + dx))
}

/**
 * La reconnaissance de la parole de l'appareil, simulée : elle écoute de `start` à `stop`, et entend alors la phrase suivante de
 * `heard`. Ce que dit la voix de l'appareil va dans `said`.
 */
export async function deviceSpeech(page: Page) {
  await page.addInitScript(() => {
    const heard: string[] = []
    const said: string[] = []
    const microphone = { listening: false }
    Object.assign(window, { heard, said, microphone })
    // Sur le prototype : WebKit remplace l'objet `speechSynthesis` de la page après les scripts d'amorce, et la voix d'un remplacement
    // posé sur lui seul resterait celle de l'appareil.
    SpeechSynthesis.prototype.speak = (utterance) => void said.push(utterance.text)
    class Recognition {
      onresult: ((event: unknown) => void) | null = null
      onerror: ((event: unknown) => void) | null = null
      onend: (() => void) | null = null
      start() {
        microphone.listening = true
      }
      stop() {
        microphone.listening = false
        const transcript = heard.shift() ?? ''
        this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript }], { isFinal: true })] })
        this.onend?.()
      }
      abort() {
        microphone.listening = false
      }
    }
    Object.assign(window, { SpeechRecognition: Recognition })
  })
  type Speech = { heard: string[]; said: string[]; microphone: { listening: boolean } }
  const listening = () => page.evaluate(() => (window as unknown as Speech).microphone.listening)
  return {
    /** Poser le doigt sur le micro pour dire `sentence` : il écoute tant que `release` ne l'a pas levé. */
    press: async (sentence: string) => {
      await page.evaluate((each) => (window as unknown as Speech).heard.push(each), sentence)
      await page.getByRole('button', { name: 'Maintenir pour parler' }).hover()
      await page.mouse.down()
      expect(await listening()).toBe(true)
    },
    release: async () => {
      await page.mouse.up()
      expect(await listening()).toBe(false)
    },
    /** Garder le doigt sur le micro le temps de dire `sentence`. */
    async say(sentence: string) {
      await this.press(sentence)
      await this.release()
    },
    said: () => page.evaluate(() => (window as unknown as Speech).said),
  }
}
