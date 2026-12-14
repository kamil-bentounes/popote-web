import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect, test } from '@playwright/test'
import { creeUnFoyer, entreParLeCode } from './aides/pile.ts'

/*
 * Les notifications avec le vrai service de push (plan des notifications push, N14 étape 1) : à la main seulement, jamais en CI, par
 * `PUSH_REEL=1 npm run e2e:bout-en-bout -- push.reel.spec.ts` (réseau requis). Le Chromium libre s'abonne chez `jmt17.google.com`, que
 * la liste blanche de l'API ignore : le harnais ne l'admet que par le réglage local de l'API, jamais en production. La coquille sans
 * interface de Playwright n'a pas de service de push : il faut le Chromium complet et un profil qui autorise les notifications (N0, E2).
 */
test.skip(process.env.PUSH_REEL !== '1', 'à la main seulement, avec PUSH_REEL=1 : le service de push de Google, par le réseau')

const ECRAN = '/reglages/notifications'

test('un vrai Chromium s’abonne chez Google : l’essai de l’API lui arrive et le service worker le montre', async ({ baseURL }) => {
  const profil = mkdtempSync(join(tmpdir(), 'popote-push-reel-'))
  mkdirSync(join(profil, 'Default'))
  writeFileSync(join(profil, 'Default', 'Preferences'), JSON.stringify({ profile: { default_content_setting_values: { notifications: 1 } } }))
  const context = await chromium.launchPersistentContext(profil, { channel: 'chromium', headless: true, baseURL, locale: 'fr-FR' })
  try {
    await context.grantPermissions(['notifications'], { origin: baseURL })
    const page = context.pages()[0] ?? (await context.newPage())
    await entreParLeCode(page, creeUnFoyer(), ECRAN)

    const ecoute = (fin: string) => page.waitForResponse((reponse) => reponse.url().endsWith(fin) && reponse.request().method() === 'POST')
    const [abonnement] = await Promise.all([ecoute('/api/v1/me/push-subscriptions'), page.getByRole('button', { name: 'Activer' }).click()])
    expect(abonnement.status()).toBe(201)
    // L'hôte seul : l'adresse entière vaut un secret
    const hote = await page.evaluate(async () => {
      const inscription = await (await navigator.serviceWorker.ready).pushManager.getSubscription()
      return inscription === null ? null : new URL(inscription.endpoint).hostname
    })
    expect(hote).toBe('jmt17.google.com')

    const [essai] = await Promise.all([ecoute('/test-notifications'), page.getByRole('button', { name: 'Envoyer un essai' }).click()])
    expect(essai.status()).toBe(202)
    await expect
      .poll(() => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map(({ title, body }) => ({ title, body }))), {
        timeout: 30_000,
      })
      .toEqual([{ title: 'Popote', body: "Notification d'essai : Popote peut te prévenir sur cet appareil." }])
  } finally {
    await context.close()
    rmSync(profil, { recursive: true, force: true })
  }
})
