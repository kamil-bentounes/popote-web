import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { CONTROLES } from './banc.ts'
import { expect, test } from './garde.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const DANS_SEPT_JOURS = new Date(Date.now() + 7 * 86_400_000).toISOString()
const SAM_MOI = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam' }, role: 'owner' }
const SAM = { id: 'p1', first_name: 'Sam', role: 'owner', is_me: true }
const LEA = { id: 'p2', first_name: 'Léa', role: 'member', is_me: false }

/** L'API de ces essais n'existe pas (le relais rend sa `502`) : elle répond ici. Une invitation créée entre dans la liste. */
async function simuleLApi(page: Page, membres: object[] = [SAM]) {
  const invitations: object[] = []
  await page.route('**/api/**', async (route) => {
    const requete = route.request()
    const { pathname } = new URL(requete.url())
    if (pathname === '/api/v1/me') return route.fulfill({ json: SAM_MOI })
    if (pathname === '/api/v1/household') return route.fulfill({ json: { id: 'f1', name: 'Foyer de Sam', seats: 2, members: membres } })
    if (pathname === '/api/v1/me/invitations' && requete.method() === 'GET') return route.fulfill({ json: { items: invitations, next_cursor: null } })
    if (pathname === '/api/v1/me/invitations' && requete.method() === 'POST') {
      const { first_name, email } = requete.postDataJSON() as { first_name: string; email: string }
      const creee = { id: 'i1', first_name, email, status: 'sent', mail: { state: 'queued' }, expires_at: DANS_SEPT_JOURS }
      const maintenant = new Date().toISOString()
      invitations.unshift({ ...creee, created_at: maintenant, last_sent_at: maintenant, resend_count: 0, renewal_requested_at: null })
      return route.fulfill({ status: 201, json: creee })
    }
    return route.fulfill({ status: 404, contentType: 'application/problem+json', json: { title: 'x', code: 'introuvable' } })
  })
}

async function pose(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)
}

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

// Le service worker de l'appli ferait passer les appels de l'API hors de `page.route` (WebKit, en CI) : ces essais ne le jouent pas (`pwa.spec.ts` le fait).
test.use({ serviceWorkers: 'block' })

test('Sam invite Léa : la feuille s’ouvre sur le prénom, se ferme à l’envoi, et le focus va au prénom de l’invitée', async ({ page }) => {
  await simuleLApi(page)
  await page.goto('/foyer')
  await expect(page.getByText('Deux places en cuisine. Une est libre.')).toBeVisible()
  await page.getByRole('button', { name: 'Inviter' }).click()
  const feuille = page.getByRole('dialog', { name: 'Qui cuisine avec toi ?' })
  await expect(feuille.getByRole('textbox', { name: 'Son prénom' })).toBeFocused()
  await page.keyboard.type('Léa')
  await page.keyboard.press('Tab')
  await page.keyboard.type('lea@exemple.fr')
  await page.keyboard.press('Enter')
  await expect(feuille).toBeHidden()
  await expect(page.getByText('Léa est invitée. Je te préviens quand elle arrive.')).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Je lui écris !' })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Les places du foyer' }).getByText('Léa', { exact: true })).toBeFocused()
})

test('« Notre foyer » seul, feuille ouverte, puis au complet : aucune violation axe, aucun défilement horizontal, des zones de 44 px', async ({ page }) => {
  await simuleLApi(page)
  await page.goto('/foyer')
  await page.getByRole('heading', { name: 'Notre foyer', level: 1 }).waitFor()
  await verifieLaPage(page)
  await page.getByRole('button', { name: 'Inviter' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await verifieLaPage(page)

  await page.unrouteAll()
  await simuleLApi(page, [SAM, LEA])
  await page.goto('/foyer')
  await expect(page.getByText('Le foyer est au complet.')).toBeVisible()
  await verifieLaPage(page)
})
