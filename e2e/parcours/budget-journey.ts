import type { Browser, BrowserContext, Page, TestInfo } from '@playwright/test'
import { stockageDeLaPage } from '../aides/stockage.ts'
import { expect, test as guarded, surveille } from '../garde.ts'
import { CoupleWorld, type CoupleStart } from './budget-couple-world.ts'
import { MonthWorld, type MonthStart } from './budget-month-world.ts'
import { ReviewWorld, type ReviewStart } from './budget-review-world.ts'
import { BudgetWorld, type Start } from './budget-world.ts'
import { capturesOf } from './journey.ts'

/**
 * Rien du budget ne reste dans le navigateur (spec du monde Budget, § 18) : ni stockage local ou de session (hors le drapeau de session,
 * `aides/stockage.ts`), ni IndexedDB, ni cache.
 */
async function expectNothingStored(page: Page) {
  if (!page.url().startsWith('http')) return
  const stored = {
    ...(await stockageDeLaPage(page)),
    ...(await page.evaluate(async () => ({ databases: (await indexedDB.databases()).length, caches: (await caches.keys()).length }))),
  }
  expect(stored, 'rien dans le stockage du navigateur').toEqual({
    local: 0,
    session: 0,
    databases: 0,
    caches: 0,
  })
}

/**
 * Les scénarios du Budget sur téléphone (spec du monde Budget, § 19) : un monde neuf par test, où le brouillon part de `start` ; le
 * navigateur du test est celui de Sam ; `lea`, celui de Léa, s'ouvre à la demande. Le service worker est bloqué, comme dans
 * `journey.ts`.
 */
export const test = guarded.extend<{
  start: Start
  world: BudgetWorld
  sam: void
  lea: Page
}>({
  start: [{ step: 'incomes' }, { option: true }],
  serviceWorkers: 'block',
  world: async ({ start }, provide) => provide(new BudgetWorld(start)),
  sam: [
    async ({ world, context, page }, provide) => {
      await world.connect(context, world.sam)
      await provide()
      await expectNothingStored(page)
    },
    { auto: true },
  ],
  lea: async ({ world, browser }, provide, info) => openLea(world, browser, info, provide),
})

/**
 * Les scénarios du mois (9 à 15, 18, 19, 23, 25, 30, 31 et 37 à 39) : le budget est posé, la banque branchée ; `month` dit le jour et
 * ce que la banque a lu. Le navigateur du test est celui de Sam ; `lea`, celui de Léa, s'ouvre à la demande.
 */
export const monthTest = guarded.extend<{
  month: MonthStart
  world: MonthWorld
  sam: void
  lea: Page
}>({
  month: [{ day: 13 }, { option: true }],
  serviceWorkers: 'block',
  world: async ({ month }, provide) => provide(new MonthWorld(month)),
  sam: [
    async ({ world, context, page }, provide) => {
      await world.connect(context, world.sam)
      await provide()
      await expectNothingStored(page)
    },
    { auto: true },
  ],
  lea: async ({ world, browser }, provide, info) => openLea(world, browser, info, provide),
})

/** Le navigateur de Léa : un second contexte sur le même appareil et la même API, gardé comme celui du test. */
async function openLea(
  world: { lea: string; connect: (context: BrowserContext, personId: string) => Promise<void> },
  browser: Browser,
  info: TestInfo,
  provide: (page: Page) => Promise<void>,
) {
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
  await world.connect(context, world.lea)
  const page = await context.newPage()
  const problems = await surveille(page)
  await provide(page)
  await expectNothingStored(page)
  await context.close()
  expect(problems, 'violations de CSP, erreurs de console ou exceptions du navigateur de Léa').toEqual([])
}

/**
 * Les scénarios du point (12, 32, 33, 34) : le 1er décembre, novembre est à boucler ; `review` dit la règle du foyer pour le reste.
 * Le navigateur du test est celui de Sam ; `lea`, celui de Léa, s'ouvre à la demande, sur le même appareil et la même API.
 */
export const reviewTest = guarded.extend<{ review: ReviewStart; world: ReviewWorld; sam: void; lea: Page }>({
  review: [{ rule: 'ask' }, { option: true }],
  serviceWorkers: 'block',
  world: async ({ review }, provide) => provide(new ReviewWorld(review)),
  sam: [
    async ({ world, context, page }, provide) => {
      await world.connect(context, world.sam)
      await provide()
      await expectNothingStored(page)
    },
    { auto: true },
  ],
  lea: async ({ world, browser }, provide, info) => openLea(world, browser, info, provide),
})

/**
 * Les scénarios à deux (13, 17 et 22) : le budget que Sam a posé, en novembre ; `couple` dit le jour et si Léa y a déjà dit
 * « D'accord ». Le navigateur du test est celui de Sam ; `lea`, celui de Léa, s'ouvre à la demande.
 */
export const coupleTest = guarded.extend<{ couple: CoupleStart; world: CoupleWorld; sam: void; lea: Page }>({
  couple: [{ day: 20, leaAgreed: true }, { option: true }],
  serviceWorkers: 'block',
  world: async ({ couple }, provide) => provide(new CoupleWorld(couple)),
  sam: [
    async ({ world, context, page }, provide) => {
      await world.connect(context, world.sam)
      await provide()
      await expectNothingStored(page)
    },
    { auto: true },
  ],
  lea: async ({ world, browser }, provide, info) => openLea(world, browser, info, provide),
})

export { expect }

export const capture = capturesOf('budget', {})

/** Les montants, les pour cent et la ponctuation s'écrivent avec des espaces insécables (« 2 600 € », « 27 % », « Payée deux fois ? ») : le texte attendu, pris à la lettre, les accepte. */
export const spaced = (text: string) => new RegExp(text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&').replace(/(?<=\d) (?=\d{3}\b)|(?<=«) | (?=€|%|»|\\?[:;?!])/g, '\\s'))

/** La bulle de Popote, sur chaque écran du Budget. */
export const bubble = (page: Page) => page.locator('.bulle')
