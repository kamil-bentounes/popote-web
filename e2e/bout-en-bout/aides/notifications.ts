import { expect, type BrowserContext, type Page } from '@playwright/test'

export interface Montree {
  title: string
  body: string
  navigate: string
}

interface ServiceWorkerSuivi {
  registration: ServiceWorkerRegistration
  affichages: Promise<void>[]
}

/**
 * Les notifications que montre le service worker de l'appli, lues sans les effacer.
 *
 * Chromium écrit une notification dans sa base, puis la remet à l'affichage. Entre les deux, `getNotifications()` la croit fermée et
 * l'efface de sa base (`platform_notification_context_impl.cc`) : lue trop tôt, elle ne revient jamais. On ne lit donc qu'une fois
 * résolus les `showNotification` du service worker, qui ne rendent la main qu'après la remise à l'affichage. `showNotification` est
 * suivi, pas remplacé : l'affichage reste celui du navigateur.
 */
export async function suisLesNotifications(context: BrowserContext, page: Page) {
  const serviceWorker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
  await serviceWorker.evaluate(() => {
    const scope = self as unknown as ServiceWorkerSuivi
    const montre = scope.registration.showNotification.bind(scope.registration)
    scope.affichages = []
    scope.registration.showNotification = (...args) => {
      const affichage = montre(...args)
      scope.affichages.push(affichage)
      return affichage
    }
  })

  /** Les notifications à l'écran, une fois que le service worker en a montré `combien` depuis le début du suivi. */
  return async function montrees(combien: number, { timeout }: { timeout?: number } = {}): Promise<Montree[]> {
    await expect.poll(() => serviceWorker.evaluate(() => (self as unknown as ServiceWorkerSuivi).affichages.length), { timeout }).toBe(combien)
    await serviceWorker.evaluate(() => Promise.all((self as unknown as ServiceWorkerSuivi).affichages))
    return page.evaluate(async () =>
      (await (await navigator.serviceWorker.ready).getNotifications()).map(({ title, body, data }) => ({
        title,
        body,
        navigate: (data as { navigate: string }).navigate,
      })),
    )
  }
}
