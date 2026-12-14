import type { CDPSession, Page } from '@playwright/test'
import { virtualAuthenticator } from '../aides/webauthn.ts'
import { expect, test } from '../garde.ts'
import { creeUnFoyer, sql, tapeLeCode, type Personne } from './aides/pile.ts'

/*
 * L'entrée sans mot de passe dans un vrai navigateur, contre la vraie API (plan 0.4bis, S16, part web). Le code vient de la boîte de la
 * pile ; la clé d'accès, de l'authentificateur virtuel de Chromium. Ce que l'API émet est ce que `navigator.credentials` consomme, et ce
 * que le navigateur rend est ce que l'API vérifie : aucune des deux moitiés n'est simulée.
 */

const SESSION = '__Host-popote_session'
const ORIGINE_ETRANGERE = 'https://popote.exemple.com'

async function sessionDuNavigateur(page: Page): Promise<string | undefined> {
  return (await page.context().cookies()).find((cookie) => cookie.name === SESSION)?.value
}

/** Après le code, « Activer » : l'API émet le défi, l'authentificateur crée la clé, l'API l'enregistre, puis l'accueil. */
async function activeSonEmpreinte(page: Page, personne: Personne) {
  await tapeLeCode(page, personne)
  await page.getByRole('button', { name: 'Activer' }).click()
  await expect(page.getByRole('heading', { name: 'Aujourd’hui', level: 1 })).toBeVisible()
}

/** « Me déconnecter » dans « Mon compte » : la porte revient, et l'empreinte y est proposée (la clé est connue ici). */
async function seDeconnecte(page: Page) {
  await page.goto('/compte')
  await page.getByRole('button', { name: 'Me déconnecter' }).click()
  await expect(page.getByRole('heading', { name: 'Content de te revoir' })).toBeVisible()
}

const sessionsOuvertes = (personne: Personne) =>
  sql(`select opened_with from public.login_session where person_id = :'id' and revoked_at is null order by created_at`, { id: personne.id })

test('Sam active son empreinte après le code, se déconnecte, puis rentre avec elle sans taper son adresse', async ({ page, request }) => {
  const sam = creeUnFoyer()
  const { cdp, authenticatorId } = await virtualAuthenticator(page)

  await activeSonEmpreinte(page, sam)
  const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId })
  // Une clé découvrable, pour le RP ID de la page, liée à Sam : c'est elle qui permet d'entrer sans adresse.
  expect(credentials).toEqual([expect.objectContaining({ isResidentCredential: true, rpId: 'localhost' })])
  expect(sessionsOuvertes(sam)).toBe('code')
  const parLeCode = await sessionDuNavigateur(page)

  await seDeconnecte(page)
  expect(await sessionDuNavigateur(page)).toBeUndefined()
  await page.getByRole('button', { name: 'Entrer avec mon empreinte' }).click()

  await expect(page.getByRole('heading', { name: 'Aujourd’hui', level: 1 })).toBeVisible()
  const parLaCle = await sessionDuNavigateur(page)
  expect(parLaCle).toBeDefined()
  expect(parLaCle).not.toBe(parLeCode)
  expect(sessionsOuvertes(sam)).toBe('cle')
  await page.goto('/compte')
  await expect(page.getByText(/, empreinte activée$/)).toBeVisible()
  await expect(page.getByText(/^utilisée aujourd’hui à /)).toBeVisible()
  // Le cookie de la session fermée ne rouvre rien, même présenté à la main.
  const fermee = await request.get('/api/v1/me', { headers: { cookie: `${SESSION}=${parLeCode}` } })
  expect(fermee.status()).toBe(401)
})

test('le remplissage : la clé proposée dans le champ e-mail ouvre la session, sans bouton ni adresse', async ({ page }) => {
  const sam = creeUnFoyer()
  await virtualAuthenticator(page)
  await activeSonEmpreinte(page, sam)
  await seDeconnecte(page)
  // Un navigateur qui ne se souvient pas de la clé : la porte de l'adresse, dont le champ propose les clés de l'appareil.
  await page.evaluate(() => localStorage.removeItem('popote:cle-connue'))
  await page.reload()

  // L'authentificateur virtuel choisit seul la clé de la liste du champ, comme la personne l'aurait touchée.
  await expect(page.getByRole('heading', { name: 'Aujourd’hui', level: 1 })).toBeVisible()
  expect(sessionsOuvertes(sam)).toBe('cle')
})

/** Remet le compteur de signature de la seule clé de l'authentificateur à zéro : la clé se comporte comme une copie. */
async function clone(cdp: CDPSession, authenticatorId: string) {
  const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId })
  const [cle] = credentials
  if (cle === undefined || cle.signCount === 0) throw new Error('aucune clé dont le compteur a avancé')
  await cdp.send('WebAuthn.removeCredential', { authenticatorId, credentialId: cle.credentialId })
  await cdp.send('WebAuthn.addCredential', { authenticatorId, credential: { ...cle, signCount: 0 } })
}

test('une clé dont le compteur recule est refusée et notée suspecte : pas de session, la marmite le dit, la clé est oubliée ici', async ({ page, problemes }) => {
  const sam = creeUnFoyer()
  const { cdp, authenticatorId } = await virtualAuthenticator(page)
  await activeSonEmpreinte(page, sam)
  await seDeconnecte(page)
  await page.getByRole('button', { name: 'Entrer avec mon empreinte' }).click()
  await expect(page.getByRole('heading', { name: 'Aujourd’hui', level: 1 })).toBeVisible()
  await seDeconnecte(page)
  await clone(cdp, authenticatorId)

  await page.getByRole('button', { name: 'Entrer avec mon empreinte' }).click()

  await expect(page.getByRole('status').filter({ hasText: 'Pas grave. Réessaie, ou reçois un code.' })).toBeAttached()
  await expect(page).toHaveURL(/\/entrer/)
  expect(await sessionDuNavigateur(page)).toBeUndefined()
  expect(await page.evaluate(() => localStorage.getItem('popote:cle-connue'))).toBeNull()
  expect(sql(`select count(*) from public.security_event where person_id = :'id' and kind = 'cle_suspecte'`, { id: sam.id })).toBe('1')
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 401/)])
})

test('à travers le relais, la garde d’origine refuse une écriture sans la preuve d’une page de Popote', async ({ request, baseURL }) => {
  const sam = creeUnFoyer()
  const demande = (entetes: Record<string, string>) =>
    request.post('/api/v1/login-codes', { headers: entetes, data: { email: sam.email } })

  expect((await demande({ Origin: ORIGINE_ETRANGERE, 'X-Popote-Client': 'web' })).status()).toBe(403)
  expect((await demande({ Origin: baseURL! })).status()).toBe(403)
  expect((await demande({ Origin: baseURL!, 'X-Popote-Client': 'web', 'Sec-Fetch-Site': 'cross-site' })).status()).toBe(403)
  expect(sql(`select count(*) from public.login_code where person_id = :'id'`, { id: sam.id })).toBe('0')
  // Le témoin : avec les trois preuves, la même demande passe et le code est créé.
  expect((await demande({ Origin: baseURL!, 'X-Popote-Client': 'web', 'Sec-Fetch-Site': 'same-origin' })).ok()).toBe(true)
  await expect.poll(() => sql(`select count(*) from public.login_code where person_id = :'id'`, { id: sam.id })).toBe('1')
})
