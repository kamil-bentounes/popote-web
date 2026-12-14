import type { Page } from '@playwright/test'
import { popoteColumn } from '../aides/popote.ts'
import { expect, surveille, test as guarded } from '../garde.ts'
import { capturesOf, expectNothingStored } from './journey.ts'
import { SERVER_NOW, TodayWorld, type TodayOptions } from './today-world.ts'

/** Le navigateur de Léa : sa page, et ce que la garde y relève. */
export interface LeaBrowser {
  page: Page
  problems: string[]
}

/**
 * Les scénarios « Aujourd'hui » : un monde neuf par test (`world` règle ce qu'il contient), le navigateur du test (`page`) est celui de
 * Sam, `lea` celui de Léa, ouvert à la demande. Le service worker est bloqué, comme dans `journey.ts`. Après chaque test, rien n'est resté
 * dans le stockage du navigateur (spec § 13, critère 12). L'horloge des deux pages est celle du monde : « demain », c'est le 14 novembre.
 */
export const test = guarded.extend<{ options: TodayOptions; world: TodayWorld; sam: void; lea: LeaBrowser }>({
  options: [{}, { option: true }],
  serviceWorkers: 'block',
  world: async ({ options }, provide) => provide(new TodayWorld(options)),
  sam: [
    async ({ world, context, page }, provide) => {
      await world.connect(context, world.sam)
      await page.clock.setSystemTime(new Date(SERVER_NOW))
      await provide()
      await expectNothingStored(page)
    },
    { auto: true },
  ],
  lea: async ({ world, browser }, provide, info) => {
    const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, locale, timezoneId, baseURL } = info.project.use
    const context = await browser.newContext({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, locale, timezoneId, baseURL, serviceWorkers: 'block' })
    await world.connect(context, world.lea)
    const page = await context.newPage()
    await page.clock.setSystemTime(new Date(SERVER_NOW))
    const problems = await surveille(page)
    await provide({ page, problems })
    await expectNothingStored(page)
    await context.close()
    expect(problems, 'violations de CSP, erreurs de console ou exceptions du navigateur de Léa').toEqual([])
  },
})

export { expect }

/** L'accueil de PC (40) est celui du soir de Sam, la chose à faire dans sa bulle. */
export const capture = capturesOf('aujourdhui', { '09-soir-mission': '40-pc' })

/** Ce que dit la bulle de Popote sur l'accueil, sans le bouton de la chose à faire posé dessous. */
export const bubble = (page: Page) => page.locator('.bulle output')

/** La ligne du repas : son texte et ses boutons. */
export const mealRow = (page: Page) => page.locator('[data-meal-row]')

/** Une tuile de l'accueil, à son nom (« Frigo ») ; le nom du lien reprend sa phrase. */
export const tile = (page: Page, name: string) => page.getByRole('link', { name: new RegExp(`^${name} : `) })

/** Un texte écrit avec des espaces simples, que l'écran rend insécables où le français le veut (« 1 150 € », « 31 g »). */
export const spaced = (text: string) => new RegExp(`^${text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&').replace(/ /g, '\\s')}$`)

/**
 * Tout ce que la bulle a dit depuis l'ouverture de la page, dans l'ordre, relevé à chaque changement : une phrase qui n'a duré qu'un
 * instant y est aussi. À poser avant `page.goto`.
 */
export async function recordBubble(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const said: string[] = []
    Object.assign(window, { said })
    new MutationObserver(() => {
      const text = (document.querySelector('.bulle output')?.textContent ?? '').replace(/\s+/g, ' ').trim()
      if (text !== '' && text !== said.at(-1)) said.push(text)
    }).observe(document, { childList: true, subtree: true, characterData: true })
  })
  return () => page.evaluate(() => (window as unknown as { said: string[] }).said)
}

/** Popote : sa feuille sur un téléphone, ouverte par la barre au besoin ; sa colonne sur PC (spec § 9). */
export async function openPopote(page: Page, isMobile: boolean) {
  if (!isMobile) return popoteColumn(page)
  const sheet = page.getByRole('dialog', { name: 'Dis-moi' })
  if (!(await sheet.isVisible())) await page.getByRole('button', { name: 'Parle-moi, ou écris' }).click()
  await expect(sheet).toBeVisible()
  return sheet
}

/** Ferme la feuille de Popote et attend qu'elle soit partie ; sur PC, sa colonne reste. */
export async function closePopote(page: Page, isMobile: boolean) {
  if (!isMobile) return
  const sheet = page.getByRole('dialog', { name: 'Dis-moi' })
  await sheet.getByRole('button', { name: 'Fermer' }).click()
  await expect(sheet).toBeHidden()
}

/** Sam écrit `request` à Popote, qui répond dans sa feuille (ou sa colonne), rendue pour la suite. */
export async function tellPopote(page: Page, isMobile: boolean, request: string) {
  const popote = await openPopote(page, isMobile)
  const field = popote.getByRole('textbox', { name: 'Ta demande' })
  await field.fill(request)
  await field.press('Enter')
  return popote
}

/** Ce que la voix simulée expose à la page (voir `fakeVoice`). */
type Voiced = Window & { fakeVoice: VoiceHandle }
interface VoiceHandle {
  talk: (ms: number) => Promise<void>
  listening: () => boolean
  said: () => string[]
  speaking: () => boolean
  finishSpeaking: () => void
}

/**
 * Le micro et la voix de l'appareil, simulés pour le mode vocal (Chromium seulement) : `talk` fait parler Sam (un son franc, puis le
 * silence), le micro rendu étant celui d'un oscillateur ; la voix de Popote retient ce qu'elle dit et ne finit sa phrase qu'à
 * `finishSpeaking`, pour qu'un essai parle pendant qu'elle parle. Ce que la dictée comprend, c'est `world.dictations`. À poser avant
 * `page.goto`.
 */
export async function fakeVoice(page: Page) {
  await page.addInitScript(() => {
    let gain: GainNode | null = null
    const tracks: MediaStreamTrack[] = []
    const said: string[] = []
    let speech: SpeechSynthesisUtterance | null = null
    const end = () => {
      const ended = speech
      speech = null
      ended?.onend?.(new SpeechSynthesisEvent('end', { utterance: ended }))
    }
    navigator.mediaDevices.getUserMedia = async () => {
      if (gain === null) {
        const context = new AudioContext()
        await context.resume()
        const oscillator = context.createOscillator()
        gain = context.createGain()
        gain.gain.value = 0
        const destination = context.createMediaStreamDestination()
        oscillator.connect(gain).connect(destination)
        oscillator.start()
        tracks.push(...destination.stream.getAudioTracks())
      }
      const track = tracks[0]!.clone()
      tracks.push(track)
      return new MediaStream([track])
    }
    speechSynthesis.speak = (utterance) => {
      said.push(utterance.text)
      speech = utterance
    }
    speechSynthesis.cancel = end
    const voice: VoiceHandle = {
      talk: (ms) =>
        new Promise((resolve) => {
          gain!.gain.value = 1
          setTimeout(() => {
            gain!.gain.value = 0
            resolve()
          }, ms)
        }),
      listening: () => tracks.slice(1).some((track) => track.readyState === 'live'),
      said: () => said,
      speaking: () => speech !== null,
      finishSpeaking: end,
    }
    Object.assign(window, { fakeVoice: voice })
  })
  return {
    /** Sam parle `ms` millisecondes ; le silence qui suit (1,5 s) finit sa phrase. */
    talk: (ms = 1_000) => page.evaluate((duration) => (window as unknown as Voiced).fakeVoice.talk(duration), ms),
    listening: () => page.evaluate(() => (window as unknown as Voiced).fakeVoice.listening()),
    said: () => page.evaluate(() => (window as unknown as Voiced).fakeVoice.said()),
    speaking: () => page.evaluate(() => (window as unknown as Voiced).fakeVoice.speaking()),
    finishSpeaking: () => page.evaluate(() => (window as unknown as Voiced).fakeVoice.finishSpeaking()),
  }
}
