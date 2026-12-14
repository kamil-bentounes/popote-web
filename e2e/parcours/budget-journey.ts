import type { Page } from '@playwright/test'
import { expect, test as guarded } from '../garde.ts'
import { MonthWorld, type MonthStart } from './budget-month-world.ts'
import { BudgetWorld, type Start } from './budget-world.ts'
import { capturesOf } from './journey.ts'

/** Rien du budget ne reste dans le navigateur (spec du monde Budget, § 18) : ni stockage local ou de session, ni IndexedDB, ni cache. */
async function expectNothingStored(page: Page) {
  if (!page.url().startsWith('http')) return
  const stored = await page.evaluate(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    databases: (await indexedDB.databases()).length,
    caches: (await caches.keys()).length,
  }))
  expect(stored, 'rien dans le stockage du navigateur').toEqual({
    local: 0,
    session: 0,
    databases: 0,
    caches: 0,
  })
}

/**
 * Les scénarios du Budget sur téléphone (spec du monde Budget, § 19) : un monde neuf par test, où le brouillon part de `start` ; le
 * navigateur du test est celui de Sam. Le service worker est bloqué, comme dans `journey.ts`.
 */
export const test = guarded.extend<{
  start: Start
  world: BudgetWorld
  sam: void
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
})

/** Les scénarios du mois (9 à 15) : le budget est posé, la banque branchée ; `month` dit le jour et ce que la banque a lu. */
export const monthTest = guarded.extend<{
  month: MonthStart
  world: MonthWorld
  sam: void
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
})

export { expect }

export const capture = capturesOf('budget', {})

/** Les montants s'écrivent avec des espaces insécables (« 2 600 € ») : le texte attendu, pris à la lettre, les accepte. */
export const spaced = (text: string) => new RegExp(text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&').replace(/(?<=\d) (?=\d{3}\b)| (?=€)/g, '\\s'))

/** La bulle de Popote, sur chaque écran du Budget. */
export const bubble = (page: Page) => page.locator('.bulle')
