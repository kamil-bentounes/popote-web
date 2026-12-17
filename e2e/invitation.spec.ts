import AxeBuilder from '@axe-core/playwright'
import type { BrowserContext, Page } from '@playwright/test'
import { CONTROLES } from './banc.ts'
import { expect, expectNoHorizontalScroll, surveille, test } from './garde.ts'
import { NO_GOALS } from './aides/objectifs.ts'
import { QUIET_POPOTE } from './aides/popote.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const PROBLEME = 'application/problem+json'
const JETON = 'Zm9vYmFyLWxpZW4tZGUtbGVh_x-1'
const LIEN = { host_first_name: 'Sam', host_color_slot: 1, invited_first_name: 'Léa', expires_at: '2026-11-20T10:00:00Z', needs_mail_code: false }
const LEA = { id: 'p2', email: 'lea@exemple.fr', display_name: 'Léa', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }

interface Envoi {
  chemin: string
  corps: unknown
}

/**
 * L'API de ces essais n'existe pas (le relais rend sa `502`) : elle répond ici. Le lien sert une fois : la seconde acceptation reçoit le
 * `410 invitation_utilisee` de l'API. Échu (`echu`), il rend `410 invitation_expiree` avec le prénom de l'hôte. Le relevé garde ce que les
 * pages ont envoyé, l'adresse de chaque requête comprise.
 */
async function simuleLApi(context: BrowserContext, { echu = false, invite = LIEN.invited_first_name } = {}) {
  const envoyes: Envoi[] = []
  const adresses: string[] = []
  let accepte = false
  await context.route('**/api/**', async (route) => {
    const requete = route.request()
    adresses.push(requete.url())
    const chemin = new URL(requete.url()).pathname
    if (requete.method() === 'POST') envoyes.push({ chemin, corps: requete.postDataJSON() })
    if (chemin === '/api/v1/invitations/inspections' && echu) {
      return route.fulfill({ status: 410, contentType: PROBLEME, json: { title: 'x', code: 'invitation_expiree', host_first_name: 'Sam' } })
    }
    if (chemin === '/api/v1/invitations/inspections') return route.fulfill({ json: { ...LIEN, invited_first_name: invite } })
    if (chemin === '/api/v1/invitations/renewal-requests') return route.fulfill({ status: 202, json: { message: 'x' } })
    if (chemin === '/api/v1/invitations/acceptances') {
      if (accepte) return route.fulfill({ status: 410, contentType: PROBLEME, json: { title: 'x', code: 'invitation_utilisee' } })
      accepte = true
      return route.fulfill({ status: 201, json: { id: 's2' } })
    }
    if (chemin === '/api/v1/me') return route.fulfill({ json: LEA })
    if (chemin === '/api/v1/me/goals') return route.fulfill({ json: NO_GOALS })
    if (chemin in QUIET_POPOTE) return route.fulfill({ json: QUIET_POPOTE[chemin] })
    return route.fulfill({ status: 404, contentType: PROBLEME, json: { title: 'x', code: 'introuvable' } })
  })
  return { envoyes, adresses }
}

async function pose(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  // Les éléments arrivent en grandissant : on mesure une fois posés.
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)
}

/** Aucune violation axe, et toute zone touchable fait 44 px au moins. */
async function verifieLaPage(page: Page, titre: string) {
  await pose(page)
  const { violations } = await new AxeBuilder({ page }).withTags(BALISES).analyze()
  expect(violations, titre).toEqual([])
  const tropPetits = await page.locator(CONTROLES).evaluateAll((elements) =>
    elements
      .map((element) => ({ nom: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName, boite: element.getBoundingClientRect() }))
      .filter(({ nom, boite }) => nom !== 'Aller au contenu' && boite.width > 0 && (boite.height < 44 || boite.width < 44))
      .map(({ nom, boite }) => `${nom} ${Math.round(boite.width)}×${Math.round(boite.height)}`),
  )
  expect(tropPetits, titre).toEqual([])
}

// Le service worker de l'appli ferait passer les appels de l'API hors de `context.route` (WebKit, en CI) : ces essais ne le jouent pas (`pwa.spec.ts` le fait).
test.use({ serviceWorkers: 'block' })

test('le lien du mail : le jeton quitte l’adresse ; le prénom corrigé part, puis la bienvenue ; jamais le jeton dans une adresse ni le stockage', async ({ page, context }) => {
  const { envoyes, adresses } = await simuleLApi(context)
  await page.goto(`/invitation#${JETON}`)
  await expect(page.getByRole('heading', { name: 'Salut Léa !', level: 1 })).toBeVisible()
  await expect(page).toHaveURL(/\/invitation$/)
  await pose(page)
  await expectNoHorizontalScroll(page)

  await page.getByLabel('Ton prénom (tu peux le corriger)').fill('Léa-Rose')
  await page.getByRole('button', { name: 'Rejoindre le foyer' }).click()
  await expect(page.getByRole('button', { name: 'Te voilà dans le foyer !' })).toBeVisible()
  // Un navigateur qui sait créer une clé la propose après l'acceptation : la personne passe.
  if (await page.evaluate(() => typeof PublicKeyCredential === 'function')) {
    await expect(page).toHaveURL(/\/entrer\/cle\?retour=%2Fbienvenue$/)
    await page.getByRole('button', { name: 'Plus tard' }).click()
  }
  await expect(page).toHaveURL(/\/bienvenue$/)
  await expect(page.getByRole('heading', { name: 'Bienvenue, Léa !', level: 1 })).toBeVisible()

  const acceptation = envoyes.find((envoi) => envoi.chemin === '/api/v1/invitations/acceptances')
  expect(acceptation?.corps).toEqual({ token: JETON, first_name: 'Léa-Rose' })
  expect(adresses.filter((adresse) => adresse.includes(JETON))).toEqual([])
  const stockage = await page.evaluate(async () => ({
    local: JSON.stringify({ ...localStorage }),
    session: JSON.stringify({ ...sessionStorage }),
    bases: (await indexedDB.databases()).map((base) => base.name),
  }))
  expect(`${stockage.local}${stockage.session}`).not.toContain(JETON)
  expect(stockage.bases).toEqual([])
})

test('la page rechargée au milieu : le jeton n’est plus nulle part, le lien ne marche plus, rien ne repart', async ({ page, context }) => {
  const { envoyes } = await simuleLApi(context)
  await page.goto(`/invitation#${JETON}`)
  await expect(page.getByRole('heading', { name: 'Salut Léa !', level: 1 })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Ce lien ne marche plus', level: 1 })).toBeVisible()
  await expect(page.getByRole('button')).toHaveCount(0)
  expect(envoyes.map((envoi) => envoi.chemin)).toEqual(['/api/v1/invitations/inspections'])
  await page.getByRole('link', { name: 'J’ai déjà un compte' }).click()
  await expect(page).toHaveURL(/\/entrer/)
})

test('deux onglets sur le même lien : le premier rejoint, le second apprend que le lien a servi', async ({ page, context }) => {
  await simuleLApi(context)
  const second = await context.newPage()
  const problemesDuSecond = await surveille(second)
  for (const onglet of [page, second]) {
    await onglet.goto(`/invitation#${JETON}`)
    await expect(onglet.getByRole('heading', { name: 'Salut Léa !', level: 1 })).toBeVisible()
  }
  await page.getByRole('button', { name: 'Rejoindre le foyer' }).click()
  await expect(page.getByRole('button', { name: 'Te voilà dans le foyer !' })).toBeVisible()
  await second.getByRole('button', { name: 'Rejoindre le foyer' }).click()
  await expect(second.getByRole('heading', { name: 'Ce lien ne marche plus', level: 1 })).toBeVisible()
  await expect(second.getByRole('heading', { name: 'Ce lien ne marche plus', level: 1 })).toBeFocused()
  // Le navigateur journalise lui-même le `410` du lien qui a servi : c'est le seul message admis.
  expect(problemesDuSecond).toEqual([expect.stringMatching(/status of 410/)])
})

test('aucune violation axe, et toute zone touchable fait 44 px au moins, sur « Rejoindre » et sur « Ce lien ne marche plus »', async ({ page, context }) => {
  await simuleLApi(context)
  for (const [adresse, titre] of [
    [`/invitation#${JETON}`, 'Salut Léa !'],
    ['/invitation', 'Ce lien ne marche plus'],
  ] as const) {
    await page.goto(adresse)
    await page.getByRole('heading', { name: titre, level: 1 }).waitFor()
    await verifieLaPage(page, titre)
  }
})

test('un prénom de 29 lettres sans espace (permis jusqu’à 30) passe à la ligne dans sa colonne : la page ne défile pas de côté', async ({ page, context }) => {
  const long = 'Léaanastasiadelamontagnebleue'
  await simuleLApi(context, { invite: long })
  await page.goto(`/invitation#${JETON}`)
  const titre = page.getByRole('heading', { name: `Salut ${long} !`, level: 1 })
  await titre.waitFor()
  await pose(page)
  const { clientWidth, scrollWidth } = await titre.evaluate((element) => ({ clientWidth: element.clientWidth, scrollWidth: element.scrollWidth }))
  expect(scrollWidth, 'le prénom ne sort pas du titre').toBeLessThanOrEqual(clientWidth)
  await expectNoHorizontalScroll(page)
})

test('le lien échu : « Demander un nouveau lien » envoie le jeton, puis « Demande envoyée à Sam » prend le focus ; sans violation, 44 px', async ({ page, context, problemes }) => {
  const { envoyes, adresses } = await simuleLApi(context, { echu: true })
  await page.goto(`/invitation#${JETON}`)
  await expect(page.getByRole('heading', { name: 'Ce lien a expiré', level: 1 })).toBeVisible()
  await verifieLaPage(page, 'Ce lien a expiré')
  await expectNoHorizontalScroll(page)

  await page.getByRole('button', { name: 'Demander un nouveau lien' }).click()
  await expect(page.getByText('Demande envoyée à Sam')).toBeFocused()
  await verifieLaPage(page, 'Demande envoyée')
  expect(envoyes.filter((envoi) => envoi.chemin === '/api/v1/invitations/renewal-requests').map((envoi) => envoi.corps)).toEqual([{ token: JETON }])
  expect(adresses.filter((adresse) => adresse.includes(JETON))).toEqual([])
  // Le navigateur journalise lui-même le `410` du lien échu : c'est le seul message admis.
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 410/)])
})
