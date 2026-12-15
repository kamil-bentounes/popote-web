import { expect, test as base, type Page, type TestInfo } from '@playwright/test'

/**
 * Relève ce qu'une page ne doit jamais produire : une violation de CSP, une erreur de console, une exception non
 * attrapée. Posée AVANT toute navigation : l'écouteur `securitypolicyviolation` est dans un script d'amorce.
 * Une seule fois par page (`exposeFunction` refuse un second nom identique) : le `test` ci-dessous l'appelle déjà ;
 * un test qui veut lire les problèmes demande la fixture `problemes`, il n'appelle pas `surveille` lui-même.
 */
export async function surveille(page: Page): Promise<string[]> {
  const problemes: string[] = []
  await page.exposeFunction('signaleViolationCsp', (detail: string) => problemes.push(`CSP : ${detail}`))
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (evenement) => {
      const { violatedDirective, blockedURI, disposition } = evenement
      void (window as unknown as { signaleViolationCsp: (d: string) => void }).signaleViolationCsp(
        `${violatedDirective} ${blockedURI || 'en ligne'} (${disposition ?? 'inconnue'})`,
      )
    })
  })
  page.on('console', (message) => {
    if (message.type() === 'error') problemes.push(`console : ${message.text()}`)
  })
  page.on('pageerror', (erreur) => {
    if (!isRequestCancelledByLeaving(page, erreur)) problemes.push(`exception : ${erreur.message}`)
  })
  return problemes
}

/**
 * WebKit consigne en erreur la requête qu'il annule parce que la page s'en va (un préchargement au survol, puis un `goto`), sous le
 * message d'un refus CORS. Vers notre origine, aucun contrôle CORS ne peut refuser : c'est cette annulation, pas un défaut de la page.
 * Le message entier est dans `stack` : Playwright coupe `message` au premier « : », celui de « http: ».
 */
function isRequestCancelledByLeaving(page: Page, error: Error): boolean {
  const firstLine = error.stack?.split('\n', 1)[0] ?? ''
  const url = /^Fetch API cannot load (\S+) due to access control checks\.$/.exec(firstLine)?.[1]
  return url !== undefined && URL.canParse(url) && new URL(url).origin === new URL(page.url()).origin
}

/** `test` de nos e2e : en plus de `@playwright/test`, il échoue si la garde a relevé quelque chose. */
export const test = base.extend<{ problemes: string[] }, { warmUp: void }>({
  /*
   * Au départ d'une part du banc, les trois workers lancent leur navigateur ensemble et le relais sert ses premiers fichiers : le
   * premier essai de chaque worker durait 15 à 18 s au lieu de 4 et ses 5 s d'attente y passaient (l'accueil encore sur « Un
   * instant… », accueil.spec.ts:63 sur iphone). Une page ouverte une fois par worker, hors des essais, paie ce départ à leur place :
   * elle va jusqu'à la première demande de l'application à l'API, signe qu'elle a démarré, puis la quitte avant de fermer, pour
   * qu'aucune demande ne file au relais pendant la fermeture (il n'a pas d'API derrière lui et consignerait une erreur).
   */
  warmUp: [
    async ({ browser }, use, workerInfo) => {
      const context = await browser.newContext({ baseURL: workerInfo.project.use.baseURL, serviceWorkers: 'block' })
      await context.route('**/api/**', (route) => route.abort())
      const page = await context.newPage()
      await Promise.all([page.waitForRequest('**/api/**'), page.goto('/')])
      await page.goto('about:blank')
      await context.close()
      await use()
    },
    { scope: 'worker', auto: true },
  ],
  problemes: [
    async ({ page }, use) => {
      const problemes = await surveille(page)
      await use(problemes)
      expect(problemes, 'violations de CSP, erreurs de console ou exceptions').toEqual([])
    },
    { auto: true },
  ],
})

/**
 * Une capture de la page (entière, ou ce que l'écran en montre), à regarder. WebKit en prend une en injectant une feuille de style,
 * que la CSP du banc refuse et que la garde relèverait (une violation par capture, voir `comparaison.spec.ts`) : là, pas de capture,
 * et la page reste gardée.
 */
export async function capture(page: Page, info: TestInfo, name: string, { fullPage = true } = {}) {
  if (page.context().browser()?.browserType().name() === 'webkit') return
  await page.screenshot({ path: info.outputPath(name), fullPage })
}

/**
 * Rien ne déborde de la largeur posée de la fenêtre. Pas `innerWidth` : un téléphone (`isMobile`) élargit sa fenêtre de mise en page à
 * ce qui déborde, et `innerWidth` le suit, si bien qu'une page trop large y passait.
 */
export async function expectNoHorizontalScroll(page: Page, message = 'aucun défilement horizontal') {
  const { width } = page.viewportSize()!
  expect(await page.evaluate(() => document.documentElement.scrollWidth), message).toBeLessThanOrEqual(width)
}

export { expect }
