import type { Browser, Locator, Page, TestInfo } from '@playwright/test'
import { surveille } from '../garde.ts'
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
