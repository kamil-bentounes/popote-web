import { copyFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { stockageDeLaPage } from '../aides/stockage.ts'
import { expect, surveille, test as guarded } from '../garde.ts'
import { World, type Device } from './world.ts'

const ROOT = resolve(import.meta.dirname, '../..')

/** Un second navigateur : sa page, l'appareil que le monde lui connaît, et ce que la garde y relève. */
export interface SecondBrowser {
  page: Page
  device: Device
  problems: string[]
}

/**
 * Les scénarios du parcours : un monde neuf par test (`resendAfterSeconds` : l'attente avant un nouveau code que ce monde impose) ; le navigateur du test (`page`) est le téléphone de Sam, `second` un autre navigateur
 * (celui de Léa, ou le PC de Sam). Les deux ont l'appareil du projet. WebAuthn refuse une adresse IP : tout est servi sous `localhost`.
 * Le service worker ferait passer les appels de l'API hors de `context.route` : ces scénarios ne le jouent pas (`pwa.spec.ts` le fait).
 */
export const test = guarded.extend<{ resendAfterSeconds: number; world: World; phone: Device; second: SecondBrowser }>({
  resendAfterSeconds: [60, { option: true }],
  baseURL: async ({ baseURL }, provide) => provide(baseURL?.replace('127.0.0.1', 'localhost')),
  serviceWorkers: 'block',
  world: async ({ baseURL, resendAfterSeconds }, provide) => provide(new World(baseURL ?? '', resendAfterSeconds)),
  phone: [
    async ({ world, context }, provide) => {
      const device: Device = { browser: 'chrome', os: 'android', sessionId: null, proven: false }
      await world.connect(context, device)
      await provide(device)
    },
    { auto: true },
  ],
  second: async ({ world, browser, baseURL }, provide, info) => {
    const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, locale, timezoneId } = info.project.use
    const context = await browser.newContext({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, locale, timezoneId, baseURL, serviceWorkers: 'block' })
    const device: Device = { browser: 'firefox', os: 'windows', sessionId: null, proven: false }
    await world.connect(context, device)
    const page = await context.newPage()
    const problems = await surveille(page)
    await provide({ page, device, problems })
    await context.close()
    expect(problems, 'violations de CSP, erreurs de console ou exceptions du second navigateur').toEqual([])
  },
})

export { expect }

/**
 * La page posée : rendue (chaque écran a son titre), polices chargées, éléments arrivés (ils entrent en grandissant), feuilles ouvertes
 * arrivées à leur place (Motion les fait glisser et ne laisse aucun `transform` au repos) : mesurée avant, une cible n'y a pas sa taille
 * exacte, et la capture montre une feuille à moitié montée.
 */
export async function settle(page: Page) {
  await page.getByRole('heading', { level: 1 }).first().waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(
    () =>
      document.querySelector('[data-entree="en-cours"]') === null &&
      [...document.querySelectorAll('dialog[open]')].every((sheet) => getComputedStyle(sheet).transform === 'none'),
  )
}

/** Chaque morceau de texte d'un élément : le nombre de lignes qu'il prend à l'écran (un mot coupé en prend deux), son haut et son bas. */
export async function textLines(element: Locator) {
  return element.evaluate((root) => {
    const pieces: Record<string, { lines: number; top: number; bottom: number }> = {}
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const text = node.textContent?.trim()
      if (!text) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      const rects = [...range.getClientRects()]
      pieces[text] = {
        lines: new Set(rects.map(({ top }) => Math.round(top))).size,
        top: Math.min(...rects.map(({ top }) => top)),
        bottom: Math.max(...rects.map(({ bottom }) => bottom)),
      }
    }
    return pieces
  })
}

/**
 * La capture de l'écran, rangée dans `captures/<monde>/<projet>/` à côté de sa référence (`<nom>.reference.png`), prise dans
 * `.design/<monde>/captures/` : l'écart est jugé par la session de design, aucun pixel ne fait échouer le test (une référence absente, si : le
 * nom est faux). `desktop` : les écrans que la session de design a aussi dessinés en 1440 px, et le nom de leur référence ; les autres sont à
 * 390 px. Le curseur n'est pas masqué : le masquer injecte une feuille que la CSP refuse.
 * WebKit en injecte une à chaque capture, quoi qu'on demande (pour caler les animations) : l'iPhone, qui a l'écran du téléphone, ne capture
 * donc rien, et le scénario y garde la CSP entière.
 */
export function capturesOf(world: string, desktop: Record<string, string>) {
  return async (page: Page, name: string) => {
    if (page.context().browser()?.browserType().name() === 'webkit') return
    const { project } = guarded.info()
    const folder = resolve(ROOT, 'captures', world, project.name)
    await mkdir(folder, { recursive: true })
    await settle(page)
    await screenshotWholePage(page, resolve(folder, `${name}.png`))
    const reference = resolve(ROOT, '.design', world, 'captures', `${(project.name === 'pc' && desktop[name]) || name}.png`)
    await copyFile(reference, resolve(folder, `${name}.reference.png`))
  }
}

/**
 * Rien ne reste dans le navigateur hors les exceptions de la spec (le cookie de session et son drapeau, le précache, l'abonnement) : ce
 * banc n'a que le drapeau de session (`aides/stockage.ts`).
 */
export async function expectNothingStored(page: Page) {
  if (!page.url().startsWith('http')) return
  const stored = {
    ...(await stockageDeLaPage(page)),
    ...(await page.evaluate(async () => ({ databases: (await indexedDB.databases()).length, caches: (await caches.keys()).length }))),
  }
  expect(stored, 'rien dans le stockage du navigateur').toEqual({ local: 0, session: 0, databases: 0, caches: 0 })
}

/**
 * La capture de toute la page, sans la déranger : pour une page plus haute que la fenêtre, `fullPage` fait passer Chromium, le temps de la
 * prise, par une fenêtre d'un pixel. La page y franchit le seuil du PC (900 px), et un écran qui change de structure avec la largeur (le
 * panneau du jour sur PC devient sa page) perd ce qu'il avait d'ouvert. La fenêtre prend donc la hauteur de la page, à sa largeur, le temps
 * de la prise.
 */
export async function screenshotWholePage(page: Page, path: string) {
  const viewport = page.viewportSize()
  if (viewport === null) throw new Error('capture : la page n’a pas de taille de fenêtre')
  const height = await page.evaluate(() => document.documentElement.scrollHeight)
  const taller = height > viewport.height
  if (taller) await page.setViewportSize({ width: viewport.width, height })
  try {
    await page.screenshot({ path, caret: 'initial' })
  } finally {
    if (taller) await page.setViewportSize(viewport)
  }
}

export const capture = capturesOf('entrer', { '01-porte': '34-pc-porte', '07-foyer': '35-pc-foyer' })

/** Un code de six chiffres qui n'est pas `code`. */
export const wrongCode = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0')

/** Un navigateur qui sait créer une clé la propose une fois la session ouverte, avant `returnTo` : la personne passe (WebKit de Linux ne le sait pas). */
export async function declineTheKey(page: Page, returnTo = '/bienvenue') {
  if (!(await page.evaluate(() => typeof PublicKeyCredential === 'function'))) return
  await expect(page).toHaveURL((url) => url.pathname === '/entrer/cle' && url.searchParams.get('retour') === returnTo)
  await page.getByRole('button', { name: 'Plus tard' }).click()
}

/** Sam, sur « Notre foyer », invite quelqu'un par la feuille ; la marmite le confirme. */
export async function invite(page: Page, firstName: string, email: string) {
  await page.getByRole('button', { name: 'Inviter' }).click()
  const sheet = page.getByRole('dialog', { name: 'Qui cuisine avec toi ?' })
  await sheet.getByRole('textbox', { name: 'Son prénom' }).fill(firstName)
  await sheet.getByRole('textbox', { name: 'Son e-mail' }).fill(email)
  await sheet.getByRole('button', { name: 'Envoyer l’invitation' }).click()
  await expect(page.getByText(`Invitation envoyée à ${firstName}. Je te préviens à son arrivée.`)).toBeVisible()
}

/**
 * Ce que le navigateur a journalisé des lectures refusées (`status`) qui ramènent à la porte. Une page en lit plusieurs à la fois (le foyer
 * et ses invitations) : une ligne par réponse reçue, la porte pouvant abandonner les autres avant la leur. Entre une et `most` lignes.
 */
export function expectRefusals(problems: string[], status: number, most: number) {
  const refused = problems.splice(0)
  expect(refused.length, `entre 1 et ${most} lectures refusées`).toBeGreaterThanOrEqual(1)
  expect(refused.length, `entre 1 et ${most} lectures refusées`).toBeLessThanOrEqual(most)
  expect(refused).toEqual(refused.map(() => expect.stringMatching(new RegExp(`status of ${status}`))))
}
