import { generateKeyPairSync, randomBytes } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import type { BrowserContext, CDPSession, Page } from '@playwright/test'
import { AUJOURDHUI } from './aides/aujourdhui.ts'
import { CONTROLES } from './banc.ts'
import { test, expect } from './garde.ts'

/*
 * L'empreinte de bout en bout, avec un authentificateur virtuel de Chromium (DevTools, domaine `WebAuthn`) : la vraie bibliothèque, la vraie
 * API du navigateur, la vraie cérémonie. WebKit n'a pas d'authentificateur virtuel : ces essais sont ceux de Chromium. WebAuthn refuse une
 * adresse IP : la page est servie sous `localhost`, l'identifiant du site des défis.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'authentificateur virtuel : Chromium seulement')
test.use({
  baseURL: async ({ baseURL }, fournis) => fournis(baseURL?.replace('127.0.0.1', 'localhost')),
  serviceWorkers: 'block',
})

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const PROBLEME = 'application/problem+json'
const MOI = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const CONNEXION = { options: { challenge: 'AQIDBAUGBwgJCgsMDQ4PEA', rpId: 'localhost', timeout: 60000, userVerification: 'required', allowCredentials: [] } }
const CREATION = {
  options: {
    challenge: 'EA8ODQwLCgkIBwYFBAMCAQ',
    rp: { id: 'localhost', name: 'Popote' },
    user: { id: 'cDE', name: 'sam@exemple.fr', displayName: 'Sam' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    excludeCredentials: [],
  },
}

interface Envoi {
  chemin: string
  corps: unknown
  idempotence?: string
}

const RETOUR = /^http:\/\/[^/]+\/\?mois=11$/

/** L'API répond comme éveillée ; le relevé garde ce que la page a envoyé. */
async function simuleLApi(context: BrowserContext) {
  const envoyes: Envoi[] = []
  await context.route('**/api/**', async (route) => {
    const requete = route.request()
    const chemin = new URL(requete.url()).pathname
    if (requete.method() === 'POST') envoyes.push({ chemin, corps: requete.postDataJSON(), idempotence: await requete.headerValue('idempotency-key') ?? undefined })
    if (chemin === '/api/v1/passkey-challenges') return route.fulfill({ json: CONNEXION })
    if (chemin === '/api/v1/me/passkey-challenges') return route.fulfill({ json: CREATION })
    if (chemin === '/api/v1/me/passkeys') return route.fulfill({ status: 201, json: { id: '0b8a3c1e-6a4f-4d2b-9c7e-1f2a3b4c5d6e', name: 'Clé du 13/11/2026', created_at: '2026-11-13T10:00:00Z' } })
    if (chemin === '/api/v1/sessions') return route.fulfill({ status: 201, json: { id: 's1' } })
    if (chemin === '/api/v1/me') return route.fulfill({ json: MOI })
    if (chemin === '/api/v1/me/today') return route.fulfill({ json: AUJOURDHUI })
    // La tuile Budget de l'accueil ne lit que `tile` de l'état du budget.
    if (chemin === '/api/v1/me/budget') return route.fulfill({ json: { tile: { state: 'not_set' } } })
    return route.fulfill({ status: 404, contentType: PROBLEME, json: { title: 'x', code: 'introuvable' } })
  })
  return envoyes
}

/** Un authentificateur de plateforme (l'empreinte du téléphone) : il vérifie la personne et répond seul. */
async function authentificateur(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable', { enableUI: false })
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  })
  return { cdp, authenticatorId }
}

/** Une clé de Sam déjà sur l'appareil, pour `localhost`. */
async function poseUneCle(cdp: CDPSession, authenticatorId: string) {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const identifiant = randomBytes(16)
  await cdp.send('WebAuthn.addCredential', {
    authenticatorId,
    credential: {
      credentialId: identifiant.toString('base64'),
      isResidentCredential: true,
      rpId: 'localhost',
      privateKey: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
      userHandle: Buffer.from('p1').toString('base64'),
      signCount: 0,
    },
  })
  return identifiant.toString('base64url')
}

/** Le bouton plutôt que le remplissage du champ : un navigateur qui ne sait pas proposer les clés dans le champ. */
async function sansRemplissage(page: Page) {
  await page.addInitScript(() => {
    delete (PublicKeyCredential as { isConditionalMediationAvailable?: unknown }).isConditionalMediationAvailable
  })
}

test('activer : l’empreinte crée la clé de l’appareil, l’API la reçoit une fois, « C’est activé ! », puis l’adresse demandée', async ({ page, context }) => {
  const envoyes = await simuleLApi(context)
  const { cdp, authenticatorId } = await authentificateur(page)
  await page.goto('/entrer/cle?retour=%2F%3Fmois%3D11')
  await page.getByRole('button', { name: 'Activer' }).click()

  await expect(page.getByRole('button', { name: 'C’est activé !' })).toBeVisible()
  await expect(page).toHaveURL(RETOUR)

  const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId })
  expect(credentials).toHaveLength(1)
  expect(credentials[0]!.rpId).toBe('localhost')
  expect(envoyes.map((envoi) => envoi.chemin)).toEqual(['/api/v1/me/passkey-challenges', '/api/v1/me/passkeys'])
  expect(envoyes[0]!.corps).toEqual({ purpose: 'registration' })
  const enregistrement = envoyes[1]!
  expect(enregistrement.idempotence).toMatch(/^"[\w-]+"$/)
  expect(enregistrement.corps).toMatchObject({ credential: { id: Buffer.from(credentials[0]!.credentialId, 'base64').toString('base64url'), type: 'public-key' } })
})

test('entrer avec l’empreinte : le bouton de la porte, la clé de l’appareil, puis l’adresse demandée', async ({ page, context }) => {
  const envoyes = await simuleLApi(context)
  await sansRemplissage(page)
  const { cdp, authenticatorId } = await authentificateur(page)
  const cle = await poseUneCle(cdp, authenticatorId)
  await page.goto('/entrer?retour=%2F%3Fmois%3D11')
  await page.getByRole('button', { name: 'Entrer avec mon empreinte' }).click()

  await expect(page).toHaveURL(RETOUR)
  await expect(page.getByRole('heading', { name: 'Aujourd’hui', level: 1 })).toBeVisible()
  expect(envoyes.map((envoi) => envoi.chemin)).toEqual(['/api/v1/passkey-challenges', '/api/v1/sessions'])
  expect(envoyes[1]!.corps).toMatchObject({ method: 'passkey', credential: { id: cle, type: 'public-key', response: { userHandle: Buffer.from('p1').toString('base64url') } } })
})

test('entrer par le remplissage : la clé proposée dans le champ e-mail suffit, sans bouton', async ({ page, context }) => {
  const envoyes = await simuleLApi(context)
  const { cdp, authenticatorId } = await authentificateur(page)
  const cle = await poseUneCle(cdp, authenticatorId)
  // L'authentificateur virtuel choisit seul la clé dans la liste du champ, comme la personne l'aurait touchée.
  await page.goto('/entrer?retour=%2F%3Fmois%3D11')

  await expect(page).toHaveURL(RETOUR)
  expect(envoyes.map((envoi) => envoi.chemin)).toEqual(['/api/v1/passkey-challenges', '/api/v1/sessions'])
  expect(envoyes[1]!.corps).toMatchObject({ method: 'passkey', credential: { id: cle } })
})

test('l’empreinte annulée : la marmite le dit, sans alerte, et le code reste là', async ({ page, context }) => {
  await simuleLApi(context)
  await sansRemplissage(page)
  const { cdp, authenticatorId } = await authentificateur(page)
  await poseUneCle(cdp, authenticatorId)
  await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false })
  await page.goto('/entrer')
  await page.getByRole('button', { name: 'Entrer avec mon empreinte' }).click()

  await expect(page.getByText('Pas grave. Réessaie, ou reçois un code.').first()).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page).toHaveURL(/\/entrer$/)
  await expect(page.getByRole('button', { name: 'Continuer' })).toBeEnabled()
})

test('aucune violation axe et 44 px au moins sur la porte du bouton et sur la proposition d’empreinte', async ({ page, context }) => {
  await simuleLApi(context)
  await sansRemplissage(page)
  for (const adresse of ['/entrer', '/entrer/cle']) {
    await page.goto(adresse)
    await page.getByRole('button', { name: adresse === '/entrer' ? 'Entrer avec mon empreinte' : 'Activer' }).waitFor()
    await page.evaluate(() => document.fonts.ready)
    // Les éléments arrivent en rebondissant : on mesure une fois posés.
    await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)
    const { violations } = await new AxeBuilder({ page }).withTags(BALISES).analyze()
    expect(violations, adresse).toEqual([])
    const tropPetits = await page.locator(CONTROLES).evaluateAll((elements) =>
      elements
        .map((element) => ({ nom: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName, boite: element.getBoundingClientRect() }))
        .filter(({ nom, boite }) => nom !== 'Aller au contenu' && boite.width > 0 && (boite.height < 44 || boite.width < 44))
        .map(({ nom, boite }) => `${nom} ${Math.round(boite.width)}×${Math.round(boite.height)}`),
    )
    expect(tropPetits, adresse).toEqual([])
  }
})
