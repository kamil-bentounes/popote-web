import type { BrowserContext, Page } from '@playwright/test'
import { expect, surveille, test as guarded } from '../garde.ts'
import { capturesOf } from './journey.ts'
import { SettingsWorld, type Device } from './settings-world.ts'

/** Le navigateur de Léa : sa page, son appareil, et ce que la garde y relève. */
export interface LeaBrowser {
  page: Page
  device: Device
  problems: string[]
}

/** L'appareil de chaque projet, tel que l'API le lit des en-têtes. */
const DEVICES: Record<string, Pick<Device, 'browser' | 'os'>> = {
  telephone: { browser: 'chrome', os: 'android' },
  pc: { browser: 'chrome', os: 'windows' },
  iphone: { browser: 'safari', os: 'ios' },
}

/**
 * Le faux service de notifications du navigateur : le service worker est bloqué (sinon les appels de l'API passeraient hors de
 * `context.route`), son enregistrement est donc simulé, avec un `pushManager` qui garde l'abonnement en mémoire de la page. Un abonnement
 * ne survit donc pas à un rechargement : après « Activer », le scénario navigue au clic. La permission aussi est simulée : Chromium sans
 * écran la refuse d'office, la personne d'ici n'a encore rien répondu, et dit oui quand on lui demande. Chromium seulement : sur
 * l'iPhone, Popote non installée ne touche pas au service worker.
 */
async function fakePushService(context: BrowserContext) {
  await context.addInitScript(() => {
    type FakeSubscription = Pick<PushSubscription, 'endpoint' | 'options' | 'toJSON' | 'unsubscribe'>
    let current: FakeSubscription | null = null
    let permission: NotificationPermission = 'default'
    Object.defineProperty(Notification, 'permission', { get: () => permission })
    Notification.requestPermission = async () => (permission = 'granted')
    const subscribe = async ({ applicationServerKey }: PushSubscriptionOptionsInit) => {
      const key = new Uint8Array(applicationServerKey as Uint8Array).slice().buffer
      const endpoint = `https://push.exemple.fr/${crypto.randomUUID()}`
      const subscription: FakeSubscription = {
        endpoint,
        options: { applicationServerKey: key, userVisibleOnly: true },
        toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh: 'BPp256dh', auth: 'auth' } }),
        unsubscribe: async () => {
          current = null
          return true
        },
      }
      current = subscription
      return subscription as PushSubscription
    }
    const pushManager = { getSubscription: async () => current as PushSubscription | null, subscribe }
    const registration = { pushManager, scope: `${location.origin}/`, active: null, addEventListener() {}, removeEventListener() {}, update: async () => {} }
    ServiceWorkerContainer.prototype.getRegistration = async () => registration as unknown as ServiceWorkerRegistration
    Object.defineProperty(ServiceWorkerContainer.prototype, 'ready', { get: () => Promise.resolve(registration) })
  })
}

/** Rien ne reste dans le navigateur hors les trois exceptions de la spec (cookie de session, précache, abonnement) : ce banc n'en a aucune. */
async function expectNothingStored(page: Page) {
  if (!page.url().startsWith('http')) return
  const stored = await page.evaluate(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    databases: (await indexedDB.databases()).length,
    caches: (await caches.keys()).length,
  }))
  expect(stored, 'rien dans le stockage du navigateur').toEqual({ local: 0, session: 0, databases: 0, caches: 0 })
}

/**
 * Les scénarios « Foyer et réglages » : un monde neuf par test (`goalsSet: false` : Sam et Léa sans objectifs), le navigateur du test
 * (`page`) est celui de Sam, `lea` celui de Léa, ouvert à la demande. Le service worker est bloqué, comme dans `journey.ts`.
 */
export const test = guarded.extend<{ goalsSet: boolean; world: SettingsWorld; sam: Device; lea: LeaBrowser }>({
  goalsSet: [true, { option: true }],
  serviceWorkers: 'block',
  world: async ({ goalsSet }, provide) => provide(new SettingsWorld({ goals: goalsSet })),
  sam: [
    async ({ world, context, page, browserName }, provide, info) => {
      const device: Device = { ...DEVICES[info.project.name]!, personId: world.sam }
      await world.connect(context, device)
      if (browserName === 'chromium') await fakePushService(context)
      await provide(device)
      await expectNothingStored(page)
    },
    { auto: true },
  ],
  lea: async ({ world, browser, browserName }, provide, info) => {
    const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, locale, timezoneId, baseURL } = info.project.use
    const context = await browser.newContext({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, locale, timezoneId, baseURL, serviceWorkers: 'block' })
    const device: Device = { ...DEVICES[info.project.name]!, personId: world.lea }
    await world.connect(context, device)
    if (browserName === 'chromium') await fakePushService(context)
    const page = await context.newPage()
    const problems = await surveille(page)
    await provide({ page, device, problems })
    await expectNothingStored(page)
    await context.close()
    expect(problems, 'violations de CSP, erreurs de console ou exceptions du navigateur de Léa').toEqual([])
  },
})

export { expect }

/** Les écrans que la session de design a dessinés sur PC (47 à 50) : les objectifs, ouverts dans les réglages à deux colonnes. */
export const capture = capturesOf('foyer-reglages', {
  '06-objectifs': '47-pc',
  '08-objectifs-1900': '48-pc-glisse',
  '09-objectifs-recap': '49-pc-recap',
  '10-objectifs-regle': '50-pc-fin',
})

/** La personne touche « Activer » et dit oui au navigateur : la carte dit que cet appareil reçoit. */
export async function enableNotifications(page: Page) {
  await page.getByRole('button', { name: 'Activer' }).click()
  await expect(page.getByRole('switch', { name: 'Sur cet appareil : activées' })).toBeChecked()
}
