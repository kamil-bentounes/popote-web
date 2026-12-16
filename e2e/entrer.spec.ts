import AxeBuilder from '@axe-core/playwright'
import type { BrowserContext } from '@playwright/test'
import { test, expect, expectNoHorizontalScroll } from './garde.ts'
import { AUJOURDHUI } from './aides/aujourdhui.ts'
import { CONTROLES } from './banc.ts'
import { QUIET_POPOTE } from './aides/popote.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const PROBLEME = 'application/problem+json'
const DEMANDE = { code_request_id: '8f0f3a52-5b0e-4a63-9a5c-0d4b9f0f6c11', expires_in_s: 600, resend_after_s: 60, message: 'x' }
const MOI = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
// Chromium sait demander une clé : la porte prépare le remplissage du champ dès qu'elle s'ouvre. Un défi pour un autre site, que le navigateur refuse sans bruit.
const DEFI = { options: { challenge: 'AQID', rpId: 'popote.invalid', userVerification: 'required', allowCredentials: [] } }

/**
 * L'API de ces essais n'existe pas (le relais rend sa `502`) : elle répond ici, comme une API éveillée. Le premier code est refusé, le second
 * est bon ; le relevé garde ce que la page a envoyé (la preuve que rien ne passe par l'adresse de la page).
 */
async function simuleLApi(context: BrowserContext) {
  const envoyes: Array<{ chemin: string; corps: unknown }> = []
  let essais = 0
  await context.route('**/api/**', async (route) => {
    const requete = route.request()
    const chemin = new URL(requete.url()).pathname
    if (requete.method() === 'POST') envoyes.push({ chemin, corps: requete.postDataJSON() })
    if (chemin === '/api/v1/login-codes') return route.fulfill({ status: 202, json: DEMANDE })
    if (chemin === '/api/v1/passkey-challenges') return route.fulfill({ json: DEFI })
    if (chemin === '/api/v1/sessions') {
      essais += 1
      return essais === 1
        ? route.fulfill({ status: 401, contentType: PROBLEME, json: { title: 'x', code: 'code_incorrect' } })
        : route.fulfill({ status: 201, json: { id: 's1' } })
    }
    if (chemin === '/api/v1/me') return route.fulfill({ json: MOI })
    if (chemin === '/api/v1/me/today') return route.fulfill({ json: AUJOURDHUI })
    if (chemin in QUIET_POPOTE) return route.fulfill({ json: QUIET_POPOTE[chemin] })
    return route.fulfill({ status: 404, contentType: PROBLEME, json: { title: 'x', code: 'introuvable' } })
  })
  return envoyes
}

// Le service worker de l'appli ferait passer les appels de l'API hors de `context.route` (WebKit, en CI) : ces essais ne le jouent pas (`pwa.spec.ts` le fait).
test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ context }) => {
  await simuleLApi(context)
})

test('la porte : la marque, l’adresse et « Continuer » ; au téléphone l’un sous l’autre, sur un PC deux moitiés', async ({ page }, info) => {
  await page.goto('/entrer')
  const titre = page.getByRole('heading', { name: 'Popote', level: 1 })
  const champ = page.getByLabel('Ton e-mail')
  await expect(titre).toBeVisible()
  await expect(page.getByRole('button', { name: 'Continuer' })).toBeVisible()
  // Les éléments arrivent en grandissant : on mesure une fois posés.
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)
  await expectNoHorizontalScroll(page)
  const [boiteTitre, boiteChamp] = [await titre.boundingBox(), await champ.boundingBox()]
  if (info.project.name === 'pc') {
    // Deux moitiés : la marque à gauche, le champ à droite, et la colonne du champ fait 340 px.
    expect(boiteTitre!.x + boiteTitre!.width).toBeLessThan(boiteChamp!.x)
    expect(boiteChamp!.width).toBeGreaterThan(320)
    expect(boiteChamp!.width).toBeLessThanOrEqual(341)
    await expect(page.getByRole('heading', { name: 'Entrer', level: 2 })).toBeVisible()
  } else {
    expect(boiteTitre!.y + boiteTitre!.height).toBeLessThan(boiteChamp!.y)
    await expect(page.getByRole('heading', { name: 'Entrer', level: 2 })).toBeHidden()
  }
})

test('aucune violation axe sur la porte ni sur le code (le contraste sur le soleil, que axe juge « incomplet », se lit à l’œil)', async ({ page }) => {
  await page.goto('/entrer')
  await page.getByLabel('Ton e-mail').waitFor()
  await page.evaluate(() => document.fonts.ready)
  for (const etape of ['la porte', 'le code']) {
    if (etape === 'le code') {
      await page.getByLabel('Ton e-mail').fill('sam@exemple.fr')
      await page.getByRole('button', { name: 'Continuer' }).click()
      await page.getByRole('heading', { name: 'Regarde tes mails' }).waitFor()
    }
    // Les éléments arrivent en rebondissant : on mesure une fois posés.
    await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)
    const { violations } = await new AxeBuilder({ page }).withTags(BALISES).analyze()
    expect(violations, etape).toEqual([])
  }
})

test('entrer : l’adresse, un code refusé (les cases se vident), un code bon, puis l’accueil ; rien n’est dans l’adresse de la page', async ({ page, context, problemes }) => {
  const envoyes = await simuleLApi(context)
  await page.goto('/entrer?retour=%2F')
  await page.getByLabel('Ton e-mail').fill('sam@exemple.fr')
  await page.getByRole('button', { name: 'Continuer' }).click()
  await page.getByRole('heading', { name: 'Regarde tes mails' }).waitFor()
  await expectNoHorizontalScroll(page)
  expect(page.url()).not.toMatch(/sam|exemple|8f0f3a52/)

  const code = page.getByLabel('Code à 6 chiffres')
  await code.pressSequentially('135790')
  await expect(page.getByText('Ce code ne marche pas (faux ou expiré).')).toBeVisible()
  await expect(code).toHaveValue('')
  await expect(code).toBeFocused()

  await code.pressSequentially('482913')
  await expect(page.getByText('C’est le bon !')).toBeVisible()
  // Un navigateur qui sait créer une clé la propose après le code (`/entrer/cle`) : la personne passe.
  if (await page.evaluate(() => typeof PublicKeyCredential === 'function')) {
    await expect(page).toHaveURL(/\/entrer\/cle\?retour=%2F$/)
    await page.getByRole('button', { name: 'Plus tard' }).click()
  }
  await expect(page).toHaveURL(/^http:\/\/[^/]+\/$/)
  await expect(page.getByRole('heading', { name: 'Aujourd’hui', level: 1 })).toBeVisible()
  await expect(page.getByRole('link', { name: /^Budget : 1\s150\s€ pour finir novembre$/ })).toBeVisible()

  // Le navigateur journalise lui-même la `401` d'un code refusé : c'est le comportement voulu, le seul message admis ici.
  const refus = problemes.findIndex((probleme) => /status of 401/.test(probleme))
  expect(refus, 'le refus est journalisé par le navigateur').toBeGreaterThanOrEqual(0)
  problemes.splice(refus, 1)

  // Le défi du remplissage part dès l'ouverture de la porte, au rythme du navigateur : il est compté à part.
  const parCode = envoyes.filter((envoi) => envoi.chemin !== '/api/v1/passkey-challenges')
  expect(parCode.map((envoi) => envoi.chemin)).toEqual(['/api/v1/login-codes', '/api/v1/sessions', '/api/v1/sessions'])
  expect(parCode[2]!.corps).toEqual({ method: 'email_code', email: 'sam@exemple.fr', code_request_id: DEMANDE.code_request_id, code: '482913' })
})

test('une session ouverte ne s’arrête pas à la porte : « /entrer » rouverte (un « retour », un favori) mène où elle allait', async ({ page, context }) => {
  await simuleLApi(context)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Aujourd’hui', level: 1 })).toBeVisible()

  await page.goto('/entrer?retour=%2F')
  await expect(page).toHaveURL(/^http:\/\/[^/]+\/$/)
  await expect(page.getByRole('heading', { name: 'Aujourd’hui', level: 1 })).toBeVisible()
  await expect(page.getByLabel('Ton e-mail')).toBeHidden()
})

test('sur l’écran du code, l’adresse ne se coupe pas au milieu : elle passe entière à la ligne', async ({ page }) => {
  // Sans tiret ni espace, aucune coupure permise dans l'adresse : seule la règle de l'écran pourrait la casser.
  const adresse = 'sam.et.lea.du.foyer@exemple.fr'
  await page.goto('/entrer')
  await page.getByLabel('Ton e-mail').fill(adresse)
  await page.getByRole('button', { name: 'Continuer' }).click()
  await page.getByRole('heading', { name: 'Regarde tes mails' }).waitFor()
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)
  expect(await page.getByText(adresse, { exact: true }).evaluate((element) => element.getClientRects().length)).toBe(1)
})

test('toute zone touchable de la porte et du code fait 44 px au moins', async ({ page }) => {
  await page.goto('/entrer')
  await page.getByLabel('Ton e-mail').fill('sam@exemple.fr')
  await page.getByRole('button', { name: 'Continuer' }).click()
  await page.getByRole('heading', { name: 'Regarde tes mails' }).waitFor()
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)
  const trop_petits = await page.locator(CONTROLES).evaluateAll((elements) =>
    elements
      .map((element) => ({ nom: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName, boite: element.getBoundingClientRect() }))
      // Le lien d'évitement n'est visible qu'au focus ; le champ du code est transparent, de la taille des six cases.
      .filter(({ nom, boite }) => nom !== 'Aller au contenu' && boite.width > 0 && (boite.height < 44 || boite.width < 44))
      .map(({ nom, boite }) => `${nom} ${Math.round(boite.width)}×${Math.round(boite.height)}`),
  )
  expect(trop_petits).toEqual([])
})
