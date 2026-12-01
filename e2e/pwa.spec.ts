import { test, expect } from './garde.ts'

// Un service worker se joue dans Chromium seul : WebKit sous Playwright n'en garantit ni l'installation ni la coupure du réseau.
test.skip(({ browserName }) => browserName !== 'chromium', 'service worker : Chromium seul')

// L'API de ces essais n'existe pas (le relais rend sa `502`, que la console signale comme une erreur) : elle répond ici, comme une API
// éveillée dont la personne est connectée. Peu importe ce qu'elle dit, seul compte ce que le navigateur en garde (rien).
test.beforeEach(async ({ context }) => {
  await context.route('**/api/**', (route) =>
    route.fulfill({ json: new URL(route.request().url()).pathname === '/api/v1/me' ? { id: 'p1', email: 'lea@exemple.fr', display_name: 'Léa', household: null } : {} }),
  )
})

/** Les adresses de tout ce que les caches du navigateur gardent, tous caches confondus. */
const adressesEnCache = (page: import('@playwright/test').Page) =>
  page.evaluate(async () => {
    const adresses: string[] = []
    for (const nom of await caches.keys()) {
      for (const requete of await (await caches.open(nom)).keys()) adresses.push(requete.url)
    }
    return adresses
  })

/** Ouvre l'appli, attend que son service worker soit actif, puis recharge pour que la page soit sous son contrôle. */
async function ouvreSousServiceWorker(page: import('@playwright/test').Page) {
  await page.goto('/')
  await page.evaluate(async () => (await navigator.serviceWorker.ready).active?.state)
  await page.reload()
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
}

test('le service worker s’active, précache la coquille et les polices, et ne garde rien de l’API', async ({ page }) => {
  await ouvreSousServiceWorker(page)
  // Un appel à l'API, qui échoue ou non (le relais n'a pas d'amont) : peu importe, rien n'en doit rester.
  await page.evaluate(() => fetch('/api/healthz').then((r) => r.status, () => 0))
  await page.evaluate(() => fetch('/api/v1/me').then((r) => r.status, () => 0))
  const adresses = await adressesEnCache(page)
  expect(await page.evaluate(() => caches.keys())).toEqual(expect.arrayContaining([expect.stringContaining('workbox-precache')]))
  expect(adresses.length).toBeGreaterThan(10)
  expect(adresses.filter((adresse) => new URL(adresse).pathname.startsWith('/api/'))).toEqual([])
  expect(adresses.filter((adresse) => new URL(adresse).pathname.startsWith('/mail/'))).toEqual([])
  expect(adresses.some((adresse) => new URL(adresse).pathname === '/index.html' || adresse.includes('index.html'))).toBe(true)
  expect(adresses.filter((adresse) => adresse.endsWith('.woff2'))).toHaveLength(4)
})

test('sous le service worker, une navigation vers /api/ ou /mail/ reçoit la réponse du réseau, jamais la page de l’appli', async ({ page, context }) => {
  await ouvreSousServiceWorker(page)
  await context.route('**/mail/ticket.png', (route) => route.fulfill({ body: 'image-du-mail', contentType: 'text/plain' }))
  const api = await page.goto('/api/v1/me')
  expect(await api?.text()).toContain('lea@exemple.fr')
  const mail = await page.goto('/mail/ticket.png')
  expect(await mail?.text()).toBe('image-du-mail')
  await page.goto('/')
  expect(await page.locator('#coque').count()).toBe(1)
})

test('hors ligne, la coquille s’ouvre, le bandeau le dit, et un appel à l’API échoue au lieu d’être servi du cache', async ({ page, context, problemes }) => {
  await ouvreSousServiceWorker(page)
  // Plus de réponse simulée : une réponse de `route` passerait pour une réponse du réseau, et l'essai ne prouverait rien.
  await context.unrouteAll()
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('#coque')).toBeAttached()
  await expect(page.getByRole('status').filter({ hasText: 'plus de réseau' })).toHaveText(/Tu n’as plus de réseau/)
  const issue = await page.evaluate(() => fetch('/api/healthz').then(() => 'servi', () => 'échoué'))
  expect(issue).toBe('échoué')
  // La console signale l'appel coupé : c'est celui qu'on vient de provoquer, et lui seul.
  expect(problemes.splice(0)).toEqual(['console : Failed to load resource: net::ERR_INTERNET_DISCONNECTED'])
})

test('le manifeste est servi, installable, aux couleurs du fond de l’appli', async ({ page, request }) => {
  await page.goto('/')
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest')
  const reponse = await request.get('/manifest.webmanifest')
  expect(reponse.ok()).toBe(true)
  const manifeste = (await reponse.json()) as { display: string; theme_color: string; background_color: string; icons: { src: string }[] }
  expect(manifeste).toMatchObject({ display: 'standalone', theme_color: '#FFF3D9', background_color: '#FFF3D9' })
  for (const icone of manifeste.icons) expect((await request.get(icone.src)).ok(), icone.src).toBe(true)
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#FFF3D9')
})
