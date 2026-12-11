import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { CONTROLES } from './banc.ts'
import { expect, surveille, test } from './garde.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const PROBLEME = 'application/problem+json'
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam' } }
const HIER = new Date(Date.now() - 86_400_000).toISOString()
const SESSIONS = [
  { id: 's-tel', browser: 'chrome', os: 'android', created_at: HIER, last_seen_at: HIER, opened_with: 'cle' },
  { id: 's-pc', browser: 'firefox', os: 'windows', created_at: HIER, last_seen_at: HIER, opened_with: 'code' },
]
const CLES = [
  { id: 'k-tel', name: 'Téléphone de Sam', created_at: HIER, last_used_at: HIER, device_type: 'multi_device', backed_up: true, transports: ['internal'] },
  { id: 'k-pc', name: 'Clé du 13/11/2026', created_at: HIER, last_used_at: null, device_type: 'single_device', backed_up: false, transports: ['usb'] },
]

/**
 * L'API de ces essais n'existe pas (le relais rend sa `502`) : elle répond ici, à chaque page avec SA session, sur un état partagé.
 * Une session fermée ne s'ouvre plus : sa page reçoit la `401` de l'API.
 */
function simuleLApi() {
  const ouvertes = new Set(SESSIONS.map((session) => session.id))
  const cles = CLES.map((cle) => ({ ...cle }))
  const moi = { ...SAM }
  // L'export demande une preuve récente : il la refuse jusqu'à ce que le code soit donné.
  let prouve = false
  return async (page: Page, session: string) =>
    page.route('**/api/**', async (route) => {
      const requete = route.request()
      const { pathname, searchParams } = new URL(requete.url())
      if (!ouvertes.has(session)) return route.fulfill({ status: 401, contentType: PROBLEME, json: { title: 'x', code: 'non_authentifie' } })
      if (pathname === '/api/v1/me' && requete.method() === 'GET') return route.fulfill({ json: moi })
      if (pathname === '/api/v1/me' && requete.method() === 'PATCH') {
        moi.display_name = (requete.postDataJSON() as { display_name: string }).display_name
        return route.fulfill({ json: moi })
      }
      if (pathname.startsWith('/api/v1/me/export') && !prouve)
        return route.fulfill({ status: 403, contentType: PROBLEME, json: { title: 'x', code: 'reauthentification_requise' } })
      if (pathname === '/api/v1/me/export')
        return route.fulfill({ json: { exported_at: HIER, format_version: 1, sections: [{ name: 'compte', count: 1, href: '/api/v1/me/export/compte' }] } })
      if (pathname === '/api/v1/me/export/compte') return route.fulfill({ json: { section: 'compte', items: [{ email: SAM.email }], next_cursor: null } })
      if (pathname === '/api/v1/me/sessions' && requete.method() === 'GET') {
        const items = SESSIONS.filter(({ id }) => ouvertes.has(id)).map((appareil) => ({ ...appareil, current: appareil.id === session }))
        return route.fulfill({ json: { items, next_cursor: null } })
      }
      if (pathname === '/api/v1/me/sessions' && searchParams.get('scope') === 'others') {
        for (const id of ouvertes) if (id !== session) ouvertes.delete(id)
        return route.fulfill({ status: 204 })
      }
      if (pathname === '/api/v1/me/passkeys' && requete.method() === 'GET') return route.fulfill({ json: { items: cles, next_cursor: null } })
      const cle = cles.find(({ id }) => pathname === `/api/v1/me/passkeys/${id}`)
      if (cle && requete.method() === 'PATCH') {
        cle.name = (requete.postDataJSON() as { name: string }).name
        return route.fulfill({ json: cle })
      }
      // Pas de clé sur ces navigateurs : la preuve passe par le code, que l'API accepte.
      if (pathname === '/api/v1/me/passkey-challenges') return route.fulfill({ status: 409, contentType: PROBLEME, json: { title: 'x', code: 'aucune_cle' } })
      if (pathname === '/api/v1/me/reauthentication-codes') return route.fulfill({ status: 202, json: { code_request_id: 'd1', resend_after_s: 60 } })
      if (pathname === '/api/v1/me/reauthentication') {
        prouve = true
        return route.fulfill({ status: 204 })
      }
      if (pathname === '/api/v1/me' && requete.method() === 'DELETE') {
        ouvertes.clear()
        return route.fulfill({ status: 204 })
      }
      if (pathname.startsWith('/api/v1/me/sessions/') && requete.method() === 'DELETE') {
        const id = pathname.slice('/api/v1/me/sessions/'.length)
        ouvertes.delete(id === 'current' ? session : id)
        return route.fulfill({ status: 204 })
      }
      return route.fulfill({ status: 404, contentType: PROBLEME, json: { title: 'x', code: 'introuvable' } })
    })
}

async function pose(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  // Les éléments arrivent en grandissant : on mesure une fois posés.
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)
}

// Le service worker de l'appli ferait passer les appels de l'API hors de `page.route` (WebKit, en CI) : ces essais ne le jouent pas (`pwa.spec.ts` le fait).
test.use({ serviceWorkers: 'block' })

test('le téléphone déconnecte l’ordinateur : l’ordinateur, rechargé, retrouve la porte ; puis le téléphone se déconnecte', async ({ page, context }) => {
  const connecte = simuleLApi()
  const ordinateur = await context.newPage()
  const problemesDeLOrdinateur = await surveille(ordinateur)
  await connecte(page, 's-tel')
  await connecte(ordinateur, 's-pc')
  await ordinateur.goto('/compte')
  await expect(ordinateur.getByRole('heading', { name: 'Mon compte', level: 1 })).toBeVisible()
  await expect(ordinateur.getByText('Cet ordinateur')).toBeVisible()

  await page.goto('/compte')
  const appareils = page.getByRole('list', { name: 'Mes appareils' }).getByRole('listitem')
  await expect(appareils).toHaveText([/^Ce téléphone.*ici$/, /^Firefox sur Windows/])
  await page.getByRole('button', { name: 'Déconnecter Firefox sur Windows' }).click()
  await expect(page.getByText('Firefox sur Windows est déconnecté.')).toBeVisible()
  await expect(appareils).toHaveCount(1)
  await expect(page.getByRole('heading', { name: 'Mes appareils', level: 2 })).toBeFocused()

  await ordinateur.reload()
  await expect(ordinateur).toHaveURL(/\/entrer\?retour=%2Fcompte$/)
  // Le navigateur journalise lui-même la `401` de la session fermée : c'est le seul message admis.
  expect(problemesDeLOrdinateur).toEqual([expect.stringMatching(/status of 401/)])

  await page.getByRole('button', { name: 'Me déconnecter' }).click()
  await expect(page).toHaveURL(/\/entrer$/)
})

test('une empreinte se renomme dans sa feuille : le nouveau nom s’affiche et le focus revient à « Renommer »', async ({ page }) => {
  await simuleLApi()(page, 's-tel')
  await page.goto('/compte')
  const empreintes = page.getByRole('list', { name: 'Mes empreintes' }).getByRole('listitem')
  await expect(empreintes).toHaveText([/^Téléphone de Sam/, /^Clé du 13\/11\/2026/])
  await page.getByRole('button', { name: 'Renommer Clé du 13/11/2026' }).click()
  const feuille = page.getByRole('dialog', { name: 'Renommer Clé du 13/11/2026' })
  await feuille.getByRole('textbox', { name: 'Son nom' }).fill('  Clé USB  ')
  await feuille.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(feuille).toBeHidden()
  await expect(empreintes.nth(1)).toHaveText(/^Clé USB/)
  await expect(page.getByText('Elle s’appelle maintenant Clé USB.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Renommer Clé USB' })).toBeFocused()
})

test('la preuve par code, puis 2 s de maintien : le compte est supprimé ; l’adieu, vérifié comme les autres pages, se ferme sur la porte', async ({ page, problemes }) => {
  await simuleLApi()(page, 's-tel')
  await page.goto('/compte')
  await page.getByRole('link', { name: 'Supprimer mon compte' }).click()
  await expect(page.getByRole('heading', { name: 'Supprimer ton compte', level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: "Confirme ton identité d'abord" })).toHaveAttribute('aria-disabled', 'true')
  await page.getByRole('button', { name: 'Prouve que c’est toi' }).click()
  await page.getByRole('dialog').getByRole('textbox').first().pressSequentially('123456')
  await expect(page.getByRole('button', { name: 'C’est bien toi' })).toBeVisible()
  await expect(page.getByRole('dialog')).toBeHidden()

  await pose(page)
  await page.getByRole('button', { name: 'Maintiens pour supprimer' }).hover()
  await page.mouse.down()
  await expect(page.getByRole('heading', { name: 'C’est supprimé', level: 1 })).toBeVisible({ timeout: 5000 })
  await page.mouse.up()
  await expect(page).toHaveURL(/\/adieu$/)
  await verifieLaPage(page)
  await page.getByRole('link', { name: 'Fermer' }).click()
  await expect(page).toHaveURL(/\/entrer$/)
  // Le navigateur journalise lui-même le `409 aucune_cle` qui mène au code : c'est le seul message admis.
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 409/)])
})

test('le prénom se change dans sa feuille ; « Télécharger mes données » demande la preuve, puis donne le fichier', async ({ page, problemes }) => {
  await simuleLApi()(page, 's-tel')
  await page.goto('/compte')
  await page.getByRole('button', { name: 'Modifier ton prénom' }).click()
  const feuille = page.getByRole('dialog', { name: 'Modifier ton prénom' })
  await expect(feuille.getByRole('textbox', { name: 'Ton prénom' })).toHaveValue('Sam')
  await verifieLaPage(page)
  await feuille.getByRole('textbox', { name: 'Ton prénom' }).fill('Samuel')
  await feuille.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(feuille).toBeHidden()
  await expect(page.getByText('Ton prénom est maintenant Samuel.')).toBeVisible()
  await expect(page.getByRole('main').getByText('Samuel', { exact: true })).toBeVisible()

  const telecharger = page.getByRole('button', { name: 'Télécharger mes données' })
  await telecharger.click()
  await page.getByRole('button', { name: 'Prouve que c’est toi' }).click()
  await page.getByRole('dialog').getByRole('textbox').first().pressSequentially('123456')
  await expect(page.getByRole('dialog')).toBeHidden()
  const [telechargement] = await Promise.all([page.waitForEvent('download'), telecharger.click()])
  expect(telechargement.suggestedFilename()).toMatch(/^popote-mes-donnees-\d{4}-\d{2}-\d{2}\.json$/)
  const fichier = JSON.parse(await readFile(await telechargement.path(), 'utf8')) as unknown
  expect(fichier).toEqual({ format_version: 1, exported_at: HIER, sections: { compte: [{ email: SAM.email }] } })
  await expect(page.getByText('Tes données sont téléchargées.')).toBeVisible()
  // Le navigateur journalise lui-même le `403` qui demande la preuve et le `409 aucune_cle` qui mène au code : les seuls messages admis.
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 403/), expect.stringMatching(/status of 409/)])
})

/** Une page posée : aucune violation axe, aucun défilement horizontal, et toute zone touchable fait 44 px au moins. */
async function verifieLaPage(page: Page) {
  await pose(page)
  const { violations } = await new AxeBuilder({ page }).withTags(BALISES).analyze()
  expect(violations).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'aucun défilement horizontal').toBe(true)
  const tropPetits = await page.locator(CONTROLES).evaluateAll((elements) =>
    elements
      .map((element) => ({ nom: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName, boite: element.getBoundingClientRect() }))
      .filter(({ nom, boite }) => nom !== 'Aller au contenu' && boite.width > 0 && (boite.height < 44 || boite.width < 44))
      .map(({ nom, boite }) => `${nom} ${Math.round(boite.width)}×${Math.round(boite.height)}`),
  )
  expect(tropPetits).toEqual([])
}

test('« Mon compte » et « Supprimer ton compte » : aucune violation axe, aucun défilement horizontal, des zones de 44 px', async ({ page }) => {
  await simuleLApi()(page, 's-tel')
  await page.goto('/compte')
  await page.getByRole('heading', { name: 'Mon compte', level: 1 }).waitFor()
  await verifieLaPage(page)
  await page.getByRole('link', { name: 'Supprimer mon compte' }).click()
  await page.getByRole('heading', { name: 'Supprimer ton compte', level: 1 }).waitFor()
  await verifieLaPage(page)
})
