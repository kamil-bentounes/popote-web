import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { CONTROLES } from './banc.ts'
import { expect, expectNoHorizontalScroll, test } from './garde.ts'
import { isClearOfPopote, QUIET_POPOTE } from './aides/popote.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const DANS_SEPT_JOURS = new Date(Date.now() + 7 * 86_400_000).toISOString()
const SAM_MOI = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam' }, role: 'owner' }
const SAM = { id: 'p1', first_name: 'Sam', role: 'owner', is_me: true }
const LEA = { id: 'p2', first_name: 'Léa', role: 'member', is_me: false }
const PROBLEME = 'application/problem+json'
const LIEN = 'https://notre-popote.fr/invitation#jeton-de-secours'
const maintenant = () => new Date().toISOString()
const invitationDeLea = (autres: object = {}) => ({
  id: 'i1',
  first_name: 'Léa',
  email: 'lea@exemple.fr',
  status: 'sent',
  mail: { state: 'accepted_by_provider' },
  created_at: maintenant(),
  expires_at: DANS_SEPT_JOURS,
  last_sent_at: maintenant(),
  resend_count: 0,
  renewal_requested_at: null,
  ...autres,
})

interface Simulation {
  membres?: { id: string }[]
  invitations?: object[]
  /** Le renvoi répond `429 renvoi_trop_proche`, à attendre 481 s (9 min entamées). */
  renvoiTropProche?: boolean
}

/**
 * L'API de ces essais n'existe pas (le relais rend sa `502`) : elle répond ici. Une invitation créée entre dans la liste, une retirée
 * en sort ; le lien de secours est rendu. Un membre retiré sort du foyer, une fois la preuve faite (par code : pas de clé ici).
 */
async function simuleLApi(page: Page, { membres: presents = [SAM], invitations: depart = [], renvoiTropProche = false }: Simulation = {}) {
  let invitations = [...depart]
  let membres = [...presents]
  let prouve = false
  await page.route('**/api/**', async (route) => {
    const requete = route.request()
    const { pathname } = new URL(requete.url())
    if (pathname === '/api/v1/me') return route.fulfill({ json: SAM_MOI })
    if (pathname === '/api/v1/household') return route.fulfill({ json: { id: 'f1', name: 'Foyer de Sam', seats: 2, members: membres } })
    if (pathname === '/api/v1/me/invitations' && requete.method() === 'GET') return route.fulfill({ json: { items: invitations, next_cursor: null } })
    if (pathname === '/api/v1/me/invitations' && requete.method() === 'POST') {
      const { first_name, email } = requete.postDataJSON() as { first_name: string; email: string }
      const creee = { id: 'i1', first_name, email, status: 'sent', mail: { state: 'queued' }, expires_at: DANS_SEPT_JOURS }
      invitations.unshift(invitationDeLea(creee))
      return route.fulfill({ status: 201, json: creee })
    }
    if (pathname === '/api/v1/me/invitations/i1/deliveries' && renvoiTropProche) {
      return route.fulfill({ status: 429, contentType: PROBLEME, headers: { 'Retry-After': '481' }, json: { title: 'x', code: 'renvoi_trop_proche' } })
    }
    if (pathname === '/api/v1/me/invitations/i1/links') return route.fulfill({ status: 201, json: { link: LIEN, expires_at: DANS_SEPT_JOURS } })
    if (pathname === '/api/v1/me/invitations/i1' && requete.method() === 'DELETE') {
      invitations = []
      return route.fulfill({ status: 204 })
    }
    if (pathname === '/api/v1/me/passkey-challenges') return route.fulfill({ status: 409, contentType: PROBLEME, json: { title: 'x', code: 'aucune_cle' } })
    if (pathname === '/api/v1/me/reauthentication-codes') return route.fulfill({ status: 202, json: { code_request_id: 'd1', resend_after_s: 60 } })
    if (pathname === '/api/v1/me/reauthentication') {
      prouve = true
      return route.fulfill({ status: 204 })
    }
    if (pathname.startsWith('/api/v1/household/members/') && requete.method() === 'DELETE') {
      if (!prouve) return route.fulfill({ status: 403, contentType: PROBLEME, json: { title: 'x', code: 'reauthentification_requise' } })
      membres = membres.filter(({ id }) => pathname !== `/api/v1/household/members/${id}`)
      return route.fulfill({ status: 204 })
    }
    if (pathname in QUIET_POPOTE) return route.fulfill({ json: QUIET_POPOTE[pathname] })
    return route.fulfill({ status: 404, contentType: PROBLEME, json: { title: 'x', code: 'introuvable' } })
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
  await expectNoHorizontalScroll(page)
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
  await expect(page.getByText('Invitation envoyée à Léa. Je te préviens à son arrivée.')).toBeVisible()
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
  await simuleLApi(page, { membres: [SAM, LEA] })
  await page.goto('/foyer')
  await expect(page.getByText('Le foyer est au complet.')).toBeVisible()
  await verifieLaPage(page)
})

test('le suivi lancé, expiré avec une demande de nouveau lien, puis la confirmation d’annuler : aucune violation, des zones de 44 px', async ({ page }) => {
  await simuleLApi(page, { invitations: [invitationDeLea()] })
  await page.goto('/foyer')
  await expect(page.getByRole('list', { name: 'Suivi de l’invitation' })).toBeVisible()
  await verifieLaPage(page)
  await page.getByRole('button', { name: 'Annuler' }).click()
  await expect(page.getByRole('group', { name: 'Annuler l’invitation de Léa ?' })).toBeVisible()
  await verifieLaPage(page)

  await page.unrouteAll()
  await simuleLApi(page, { invitations: [invitationDeLea({ status: 'expired', renewal_requested_at: maintenant() })] })
  await page.goto('/foyer')
  await expect(page.getByText('Léa demande un nouveau lien')).toBeVisible()
  await verifieLaPage(page)
})

test('annuler au clavier : « Non » d’abord, puis « Oui » ; la place redevient libre et le focus va à « Inviter »', async ({ page }) => {
  await simuleLApi(page, { invitations: [invitationDeLea()] })
  await page.goto('/foyer')
  await page.getByRole('button', { name: 'Annuler' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Non' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Annuler' })).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Shift+Tab')
  await expect(page.getByRole('button', { name: 'Oui' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Deux places en cuisine. Une est libre.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Inviter' })).toBeFocused()
})

test('renvoyer trop tôt : « Renvoyer dans 9 min », le bouton garde le focus', async ({ page, problemes }) => {
  await simuleLApi(page, { invitations: [invitationDeLea()], renvoiTropProche: true })
  await page.goto('/foyer')
  await page.getByRole('button', { name: 'Renvoyer' }).click()
  const enPause = page.getByRole('button', { name: 'Renvoyer dans 9 min' })
  await expect(enPause).toBeFocused()
  await expect(enPause).toHaveAttribute('aria-disabled', 'true')
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 429/)])
})

test('copier le lien : le presse-papiers le reçoit, et le bloc le dit à côté du geste, sans défiler', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'seul Chromium laisse un essai lire le presse-papiers')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await simuleLApi(page, { invitations: [invitationDeLea()] })
  await page.goto('/foyer')
  const copier = page.getByRole('button', { name: 'Copier le lien' })
  await copier.click()
  const confirmation = page.getByRole('status').filter({ hasText: 'Lien copié. Celui du mail ne marche plus : avec celui-ci, il faudra taper un code reçu par mail.' })
  await expect(confirmation).toBeInViewport({ ratio: 1 })
  const [bouton, texte] = await Promise.all([copier.boundingBox(), confirmation.boundingBox()])
  expect(texte!.y - (bouton!.y + bouton!.height)).toBeLessThan(80)
  await expect(copier).toBeFocused()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(LIEN)
})

test('copier le lien au téléphone, deux prénoms longs : la phrase paraît sous la barre « Parle-moi », l’écran la remonte pour qu’elle se lise en entier', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'seul Chromium laisse un essai lire le presse-papiers')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  // 844 px moins la barre d'adresse du navigateur : la hauteur que la page a vraiment sur le téléphone.
  await page.setViewportSize({ width: 390, height: 740 })
  const samAuLongPrenom = { ...SAM, first_name: 'Samuel-Alexandre-Maximilien-Jo' }
  await simuleLApi(page, { membres: [samAuLongPrenom], invitations: [invitationDeLea({ first_name: 'Léa-Marie-Chantal-Bernadette-X' })] })
  await page.goto('/foyer')
  const copier = page.getByRole('button', { name: 'Copier le lien' })
  await expect(copier).toBeVisible()
  // Sam est allé au bas de la page : le bouton est juste au-dessus de la barre, et rien ne défile tout seul.
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  await expect.poll(async () => isClearOfPopote(page, (await copier.boundingBox())!)).toBe(true)
  await copier.click()
  const confirmation = page.getByRole('status').filter({ hasText: 'Lien copié.' })
  await expect(confirmation).toBeVisible()
  await expect.poll(async () => isClearOfPopote(page, (await confirmation.boundingBox())!)).toBe(true)
  await expect(copier).toBeFocused()
})

test('Sam retire Léa : « Retirer du foyer » sous son bloc, la preuve par code, 2 s de maintien ; sa place est libre et la bulle le dit', async ({ page, problemes }) => {
  await simuleLApi(page, { membres: [SAM, LEA] })
  await page.goto('/foyer')
  await expect(page.getByText('Le foyer est au complet.')).toBeVisible()
  const places = page.getByRole('list', { name: 'Les places du foyer' }).getByRole('listitem')
  await expect(places.first().getByRole('link', { name: 'Retirer du foyer' })).toHaveCount(0)
  await places.nth(1).getByRole('link', { name: 'Retirer du foyer' }).click()
  await expect(page.getByRole('heading', { name: 'Retirer Léa du foyer ?', level: 1 })).toBeVisible()
  await verifieLaPage(page)
  await page.getByRole('button', { name: 'Prouve que c’est toi' }).click()
  await page.getByRole('dialog').getByRole('textbox').first().pressSequentially('123456')
  await expect(page.getByRole('dialog')).toBeHidden()

  await pose(page)
  await page.getByRole('button', { name: 'Maintiens pour retirer Léa' }).hover()
  await page.mouse.down()
  await expect(page.getByRole('heading', { name: 'Notre foyer', level: 1 })).toBeVisible({ timeout: 5000 })
  await page.mouse.up()
  await expect(page).toHaveURL(/\/foyer$/)
  await expect(page.getByText('Léa n’est plus dans le foyer.')).toBeFocused()
  await expect(page.getByText('Deux places en cuisine. Une est libre.')).toBeVisible()
  await verifieLaPage(page)
  // Le navigateur journalise lui-même le `409 aucune_cle` qui mène au code : c'est le seul message admis.
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 409/)])
})
