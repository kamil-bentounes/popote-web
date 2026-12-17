import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { CONTROLES } from './banc.ts'
import { expect, expectNoHorizontalScroll, surveille, test } from './garde.ts'
import { QUIET_POPOTE } from './aides/popote.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const PROBLEME = 'application/problem+json'
const DANS_LE_FOYER = { left_household_at: null, left_reason: null, other_member_first_name: null, scheduled_deletion_at: null }
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam' }, role: 'owner', ...DANS_LE_FOYER }
const FOYER = {
  id: 'f1',
  name: 'Foyer de Sam',
  seats: 2,
  members: [
    { id: 'p1', first_name: 'Sam', role: 'owner', is_me: true },
    { id: 'p2', first_name: 'Léa', role: 'member', is_me: false },
  ],
}
const HIER = new Date(Date.now() - 86_400_000).toISOString()
const SESSIONS = [
  { id: 's-tel', browser: 'chrome', os: 'android', created_at: HIER, last_seen_at: HIER, opened_with: 'cle' },
  { id: 's-pc', browser: 'firefox', os: 'windows', created_at: HIER, last_seen_at: HIER, opened_with: 'code' },
]
const CLES = [
  { id: 'k-tel', name: 'Téléphone de Sam', created_at: HIER, last_used_at: HIER, device_type: 'multi_device', backed_up: true, transports: ['internal'], opened_this_session: false },
  { id: 'k-pc', name: 'Clé du 13/11/2026', created_at: HIER, last_used_at: null, device_type: 'single_device', backed_up: false, transports: ['usb'], opened_this_session: false },
]

/**
 * L'API de ces essais n'existe pas (le relais rend sa `502`) : elle répond ici, à chaque page avec SA session, sur un état partagé.
 * Une session fermée ne s'ouvre plus : sa page reçoit la `401 session_fermee` de l'API. Partie du foyer, la personne n'en lit plus rien (`403 aucun_foyer`).
 */
function simuleLApi(personne: Record<string, unknown> = SAM) {
  const ouvertes = new Set(SESSIONS.map((session) => session.id))
  const cles = CLES.map((cle) => ({ ...cle }))
  const moi: Record<string, unknown> = { ...personne }
  // L'export et le départ demandent une preuve récente : ils la refusent jusqu'à ce que le code soit donné.
  let prouve = false
  return async (page: Page, session: string) =>
    page.route('**/api/**', async (route) => {
      const requete = route.request()
      const { pathname, searchParams } = new URL(requete.url())
      // La porte demande un défi pour proposer les clés au remplissage : une route publique, qui ne lit aucune session.
      if (pathname === '/api/v1/passkey-challenges') {
        return route.fulfill({ json: { options: { challenge: 'ZGVmaQ', rpId: 'localhost', timeout: 60_000, userVerification: 'required', allowCredentials: [] } } })
      }
      if (!ouvertes.has(session)) return route.fulfill({ status: 401, contentType: PROBLEME, json: { title: 'x', code: 'session_fermee' } })
      if (pathname === '/api/v1/me' && requete.method() === 'GET') return route.fulfill({ json: moi })
      if (pathname === '/api/v1/me' && requete.method() === 'PATCH') {
        moi.display_name = (requete.postDataJSON() as { display_name: string }).display_name
        return route.fulfill({ json: moi })
      }
      if (pathname === '/api/v1/household') {
        if (moi.household === null) return route.fulfill({ status: 403, contentType: PROBLEME, json: { title: 'x', code: 'aucun_foyer' } })
        return route.fulfill({ json: FOYER })
      }
      if ((pathname.startsWith('/api/v1/me/export') || pathname === '/api/v1/me/household-departure') && !prouve)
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
      if (pathname === '/api/v1/me/household-departure') {
        const depart = { left_at: new Date().toISOString(), scheduled_deletion_at: new Date(Date.now() + 720 * 3_600_000).toISOString() }
        Object.assign(moi, { household: null, role: null, left_household_at: depart.left_at, left_reason: 'left', other_member_first_name: 'Léa', scheduled_deletion_at: depart.scheduled_deletion_at })
        return route.fulfill({ json: depart })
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
      if (pathname in QUIET_POPOTE) return route.fulfill({ json: QUIET_POPOTE[pathname] })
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
  await expect(ordinateur.getByText('Cet appareil a été déconnecté. Reconnecte-toi pour continuer.')).toBeVisible()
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
  await expect(page.getByText('L’empreinte s’appelle maintenant Clé USB.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Renommer Clé USB' })).toBeFocused()
})

test('la preuve par code, puis 2 s de maintien : le compte est supprimé ; l’adieu, vérifié comme les autres pages, se ferme sur la porte', async ({ page, problemes }) => {
  await simuleLApi()(page, 's-tel')
  await page.goto('/compte')
  await page.getByRole('link', { name: 'Quitter Popote' }).click()
  await page.getByRole('link', { name: /^Supprimer mon compte/ }).click()
  await expect(page.getByRole('heading', { name: 'Supprimer ton compte', level: 1 })).toBeVisible()
  await expect(page.getByRole('main').getByRole('listitem')).toHaveText([
    /^Disparaît\s: Ton prénom, ton e-mail, tes objectifs et tes repas notés disparaissent\.$/,
    /^Disparaît\s: Tes charges perso disparaissent\. Ce qui est déjà réglé reste partagé\.$/,
    /^Reste\s: Léa garde le frigo, les recettes et les mois déjà clôturés\.$/,
    /^Change\s: Léa devient responsable du foyer, et paie les charges communes encore à régler en entier\.$/,
    /^Change\s: Léa reçoit un mail\.$/,
  ])
  await expect(page.getByRole('button', { name: 'Confirme ton identité d’abord' })).toHaveAttribute('aria-disabled', 'true')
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
  // La preuve faite, le téléchargement reprend seul : aucun second appui.
  const telechargementAttendu = page.waitForEvent('download')
  await page.getByRole('dialog').getByRole('textbox').first().pressSequentially('123456')
  await expect(page.getByRole('dialog')).toBeHidden()
  const telechargement = await telechargementAttendu
  expect(telechargement.suggestedFilename()).toMatch(/^popote-mes-donnees-\d{4}-\d{2}-\d{2}\.json$/)
  const fichier = JSON.parse(await readFile(await telechargement.path(), 'utf8')) as unknown
  expect(fichier).toEqual({ format_version: 1, exported_at: HIER, sections: { compte: [{ email: SAM.email }] } })
  await expect(page.getByText('Tes données sont téléchargées.')).toBeVisible()
  // Le navigateur journalise lui-même le `403` qui demande la preuve et le `409 aucune_cle` qui mène au code : les seuls messages admis.
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 403/), expect.stringMatching(/status of 409/)])
})

test('un prénom de 30 lettres sans espace passe à la ligne dans sa carte, sans glisser sous « Modifier » ni écraser l’avatar', async ({ page }) => {
  const long = 'Wolfeschlegelsteinhausenberger'
  const adresse = 'sam.foyer.de.la.maison@exemple.popote.fr'
  await simuleLApi({ ...SAM, email: adresse })(page, 's-tel')
  await page.goto('/compte')
  await page.getByRole('button', { name: 'Modifier ton prénom' }).click()
  await page.getByRole('dialog').getByRole('textbox', { name: 'Ton prénom' }).fill(long)
  await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click()
  const prenom = page.getByRole('main').getByText(long, { exact: true })
  await expect(prenom).toBeVisible()
  const boite = (await prenom.boundingBox())!
  const modifier = (await page.getByRole('button', { name: 'Modifier ton prénom' }).boundingBox())!
  expect(boite.x + boite.width, 'le prénom s’arrête avant « Modifier »').toBeLessThanOrEqual(modifier.x)
  expect(await prenom.evaluate((element) => element.scrollWidth <= element.clientWidth), 'aucune lettre ne dépasse').toBe(true)
  const avatar = (await page.getByRole('main').getByRole('img', { name: long }).boundingBox())!
  expect(Math.abs(avatar.width - avatar.height), 'l’avatar reste rond').toBeLessThanOrEqual(1)
  // Chaque passage à la ligne de l'adresse, en deux lettres : celle qui finit la ligne et celle qui ouvre la suivante.
  const coupures = await page
    .getByRole('main')
    .getByText(adresse, { exact: true })
    .evaluate((element) => {
      const lettres: { lettre: string; haut: number }[] = []
      const parcours = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
      const plage = document.createRange()
      for (let noeud = parcours.nextNode() as Text | null; noeud; noeud = parcours.nextNode() as Text | null) {
        for (let rang = 0; rang < noeud.length; rang += 1) {
          plage.setStart(noeud, rang)
          plage.setEnd(noeud, rang + 1)
          lettres.push({ lettre: noeud.data[rang]!, haut: plage.getBoundingClientRect().top })
        }
      }
      return lettres.flatMap(({ lettre, haut }, rang) => (rang > 0 && haut > lettres[rang - 1]!.haut + 1 ? [lettres[rang - 1]!.lettre + lettre] : []))
    })
  for (const coupure of coupures) expect(coupure, 'l’adresse passe à la ligne après « @ » ou devant un point').toMatch(/^(@.|.\.)$/)
})

test('« Tu pars ? », puis quitter le foyer : la preuve par code, 2 s de maintien, et « /sans-foyer » dit le décompte', async ({ page, problemes }) => {
  await simuleLApi()(page, 's-tel')
  await page.goto('/compte')
  await page.getByRole('link', { name: 'Quitter Popote' }).click()
  await expect(page.getByRole('heading', { name: 'Tu pars ?', level: 1 })).toBeVisible()
  await expect(page.getByText('Dans les deux cas, Léa garde le foyer, le frigo et les recettes.')).toBeVisible()
  await page.getByRole('link', { name: /^Quitter le foyer/ }).click()
  await expect(page.getByRole('heading', { name: 'Quitter le foyer', level: 1 })).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: 'Léa garde tout le foyer et en devient responsable.' })).toBeVisible()
  await page.getByRole('button', { name: 'Prouve que c’est toi' }).click()
  await page.getByRole('dialog').getByRole('textbox').first().pressSequentially('123456')
  await expect(page.getByRole('dialog')).toBeHidden()

  await pose(page)
  await page.getByRole('button', { name: 'Maintiens pour quitter' }).hover()
  await page.mouse.down()
  await expect(page.getByRole('heading', { name: 'Tu as quitté le foyer', level: 1 })).toBeVisible({ timeout: 5000 })
  await page.mouse.up()
  await expect(page).toHaveURL(/\/sans-foyer$/)
  await expect(page.getByText('Encore 30 jours')).toBeVisible()
  await expect(page.getByText(/^Depuis le \d{1,2} \p{L}+\. Léa le garde\. Ton compte s’efface tout seul le \d{1,2} \p{L}+\.$/u)).toBeVisible()
  await page.getByRole('button', { name: 'J’ai une nouvelle invitation' }).click()
  await expect(page.getByText('Ouvre le lien reçu par mail, sur cet appareil.')).toBeVisible()
  await verifieLaPage(page)

  // Hors du foyer, ses pages se ferment : l'adresse du foyer, tapée, ramène ici.
  await page.goto('/foyer')
  await expect(page).toHaveURL(/\/sans-foyer$/)
  // Le navigateur journalise lui-même le `409 aucune_cle` qui mène au code : c'est le seul message admis.
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 409/)])
})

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

test('« Mon compte », « Tu pars ? », « Quitter le foyer » et « Supprimer ton compte » : aucune violation axe, aucun défilement horizontal, des zones de 44 px', async ({ page }) => {
  await simuleLApi()(page, 's-tel')
  await page.goto('/compte')
  await page.getByRole('heading', { name: 'Mon compte', level: 1 }).waitFor()
  await verifieLaPage(page)
  await page.getByRole('link', { name: 'Quitter Popote' }).click()
  await page.getByRole('heading', { name: 'Tu pars ?', level: 1 }).waitFor()
  await verifieLaPage(page)
  await page.getByRole('link', { name: /^Quitter le foyer/ }).click()
  await page.getByRole('heading', { name: 'Quitter le foyer', level: 1 }).waitFor()
  await verifieLaPage(page)
  await page.getByRole('link', { name: 'Retour' }).click()
  await page.getByRole('link', { name: /^Supprimer mon compte/ }).click()
  await page.getByRole('heading', { name: 'Supprimer ton compte', level: 1 }).waitFor()
  await verifieLaPage(page)
})
