import type { APIRequestContext, Page } from '@playwright/test'
import { test, expect } from './garde.ts'

/**
 * Après un déploiement : jamais de page blanche, jamais de boucle, et une appli ouverte passe à la nouvelle version sans qu'on le lui
 * demande, sauf pendant une saisie (`public/startup-failure.js`, `src/pwa/MiseAJour.tsx`).
 */

const MOI = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: null }

// L'API de ces essais n'existe pas (le relais rend sa `502`) : elle répond ici, comme une API éveillée dont la personne est connectée.
test.beforeEach(async ({ context }) => {
  await context.route('**/api/**', (route) => route.fulfill({ json: new URL(route.request().url()).pathname === '/api/v1/me' ? MOI : {} }))
})

/** L'adresse du code d'entrée de l'appli, telle que la page la demande (son nom porte l'empreinte du build). */
async function entreeDeLAppli(request: APIRequestContext) {
  const page = await (await request.get('/')).text()
  return `**${/<script type="module"[^>]* src="([^"]+)"/.exec(page)![1]}`
}

/** Ouvre `chemin` sous le service worker de l'appli. */
async function ouvreSousServiceWorker(page: Page, chemin: string) {
  await page.goto(chemin)
  await page.evaluate(async () => (await navigator.serviceWorker.ready).active?.state)
  await page.reload()
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
}

/** Compte les chargements de la page (ses demandes au serveur : un rechargement fait tôt coupe le précédent avant son `load`). */
function compteLesChargements(page: Page) {
  const chargements = { nombre: 0 }
  page.on('request', (requete) => {
    if (requete.resourceType() === 'document') chargements.nombre++
  })
  return chargements
}

test.describe('le démarrage', () => {
  // Sans service worker : chaque chargement demande l'entrée au réseau, où l'essai la retire.
  test.use({ serviceWorkers: 'block' })

  test('l’entrée de l’appli reçoit la page au lieu du code (un déploiement en cours) : la page se recharge seule, une fois, et l’appli démarre', async ({
    page,
    context,
    request,
    problemes,
  }) => {
    let demandes = 0
    await context.route(await entreeDeLAppli(request), (route) => (demandes++ === 0 ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Popote</title>' }) : route.fallback()))
    const chargements = compteLesChargements(page)
    await page.goto('/')
    await expect(page.locator('#coque')).toBeAttached()
    expect(chargements.nombre).toBe(2)
    expect(demandes).toBe(2)
    await expect(page.locator('#startup-failure')).toBeHidden()
    // Le navigateur dit le code refusé : c'est celui qu'on vient de retirer, et lui seul. Chromium l'écrit en console, WebKit le lève.
    expect(problemes.splice(0)).toEqual([expect.stringMatching(/^(console|exception) : .*MIME/)])
  })

  test('l’entrée manque encore après le rechargement : la page dit l’échec et propose « Recharger », sans boucler', async ({ page, context, request, problemes }) => {
    await context.route(await entreeDeLAppli(request), (route) => route.fulfill({ status: 404, body: '' }))
    const chargements = compteLesChargements(page)
    await page.goto('/')
    const echec = page.getByRole('heading', { name: 'Popote n’a pas pu se charger.' })
    await expect(echec).toBeVisible()
    expect(chargements.nombre).toBe(2)
    await page.getByRole('button', { name: 'Recharger' }).click()
    await expect.poll(() => chargements.nombre).toBe(3)
    await expect(echec).toBeVisible()
    // Toujours trois : la page ne se recharge plus seule.
    await page.waitForLoadState('networkidle')
    expect(chargements.nombre).toBe(3)
    expect(problemes.splice(0)).toEqual(Array.from({ length: 3 }, () => expect.stringMatching(/^console : .*404/)))
  })
})

test.describe('une nouvelle version, l’appli ouverte', () => {
  // Un service worker se joue dans Chromium seul : WebKit sous Playwright n'en garantit pas l'installation.
  test.skip(({ browserName }) => browserName !== 'chromium', 'service worker : Chromium seul')

  /**
   * Un déploiement : un nouveau service worker s'installe et prend la main sur la page ouverte. Playwright ne voit pas la requête par
   * laquelle Chromium vérifie `sw.js` : le même script sous une autre adresse en fait un nouveau. Ce qui déclenche la vérification (le
   * retour à l'écran, l'heure, la page introuvable) est gardé par `src/pwa/new-version.test.ts`, `MiseAJour.test.tsx`, `NonTrouvee.test.tsx`.
   */
  const deploieUneNouvelleVersion = (page: Page) => page.evaluate(() => navigator.serviceWorker.register('/sw.js?nouvelle-version').then(() => undefined))

  /** Marque la page présente : un rechargement l'efface. */
  const marque = (page: Page) => page.evaluate(() => Object.assign(window, { pageDAvant: true }))
  const estLaPageDAvant = (page: Page) => page.evaluate(() => 'pageDAvant' in window)

  test('la nouvelle version prend la main : la page se recharge seule, sur la nouvelle version, sans bandeau', async ({ page }) => {
    await ouvreSousServiceWorker(page, '/')
    const rechargee = page.waitForEvent('load', { timeout: 15_000 })
    await deploieUneNouvelleVersion(page)
    await rechargee
    expect(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toMatch(/nouvelle-version$/)
    await expect(page.locator('#coque')).toBeAttached()
    await expect(page.getByText('Une nouvelle version de Popote est prête.')).toBeHidden()
  })

  test('une saisie en cours retient le rechargement : le bandeau le dit, et la saisie effacée, la page se recharge', async ({ page }) => {
    await ouvreSousServiceWorker(page, '/entrer')
    const champ = page.getByLabel('Ton e-mail')
    await champ.fill('sam@exemple.fr')
    await marque(page)
    await deploieUneNouvelleVersion(page)
    await expect(page.getByText('Une nouvelle version de Popote est prête.')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText('Termine ta saisie avant de recharger.')).toBeVisible()
    expect(await estLaPageDAvant(page)).toBe(true)
    await expect(champ).toHaveValue('sam@exemple.fr')
    const rechargee = page.waitForEvent('load')
    await champ.clear()
    await rechargee
  })
})

test.describe('le précache vidé, le service worker toujours là', () => {
  // Un service worker se joue dans Chromium seul : WebKit sous Playwright n'en garantit pas l'installation.
  test.skip(({ browserName }) => browserName !== 'chromium', 'service worker : Chromium seul')

  // Un navigateur peut vider le stockage d'un site sans désinscrire son service worker (verif-monde-budget, tour 6, sur iPhone).
  test('un rechargement et une adresse de l’appli ouverte de zéro s’ouvrent encore', async ({ page }) => {
    await ouvreSousServiceWorker(page, '/entrer')
    await page.evaluate(async () => Promise.all((await caches.keys()).map((nom) => caches.delete(nom))))

    await page.reload()
    await expect(page.locator('#coque')).toBeAttached()
    await page.goto('/recettes')
    await expect(page.locator('#coque')).toBeAttached()
    expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
  })
})
