import type { Page } from '@playwright/test'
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
export const spaced = (text: string) => new RegExp(`^${text.replace(/[?()]/g, '\\$&').replace(/ /g, '\\s')}$`)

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
