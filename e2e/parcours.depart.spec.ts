import type { Locator, Page } from '@playwright/test'
import { capture, declineTheKey, expect, expectRefusals, invite, settle, test } from './parcours/journey.ts'
import type { World } from './parcours/world.ts'

/*
 * Les scénarios 7 à 12 du parcours « Entrer » (spec § 12) : les appareils, retirer, supprimer, partir, ce que chacun atteint, puis les
 * états d'erreur. Comme ceux de l'arrivée, ils se jouent au clic contre le monde simulé de `parcours/world.ts`, et capturent leurs écrans
 * à côté de leur référence.
 */

const SAM = 'sam@exemple.fr'
const LEA = 'lea@exemple.fr'

/** « Prouve que c'est toi » : sans clé sur l'appareil, le code reçu par mail. */
async function prove(page: Page, world: World, email: string) {
  const sent = world.mails.length
  await page.getByRole('button', { name: 'Prouve que c’est toi' }).click()
  await expect.poll(() => world.mails.slice(sent).some((mail) => mail.to === email && mail.kind === 'reauthentication-code')).toBe(true)
  await page.getByRole('dialog').getByRole('textbox').first().pressSequentially(world.lastMail(email, 'reauthentication-code').code!)
  await expect(page.getByRole('dialog')).toBeHidden()
}

/** Le doigt posé sur le bouton à maintenir jusqu'à l'écran d'après : 2 s suffisent, 5 s de marge. */
async function holdUntil(page: Page, name: string, next: Locator) {
  await settle(page)
  await page.getByRole('button', { name }).hover()
  await page.mouse.down()
  await expect(next).toBeVisible({ timeout: 5000 })
  await page.mouse.up()
}

/** La porte de l'adresse, puis le code du mail ; l'empreinte proposée attend (`declineTheKey`). */
async function enterWithCode(page: Page, world: World, email: string, returnTo: string) {
  await page.getByLabel('Ton e-mail').fill(email)
  await page.getByRole('button', { name: 'Continuer' }).click()
  await expect(page.getByRole('heading', { name: 'Regarde tes mails', level: 1 })).toBeVisible()
  await page.getByLabel('Code à 6 chiffres').pressSequentially(world.lastMail(email, 'login-code').code!)
  await declineTheKey(page, returnTo)
}

test.describe('les appareils et le foyer', () => {
  test('7. Sam déconnecte son PC : la ligne disparaît, et le PC revient à la porte à sa prochaine action', async ({ page, world, phone, second }) => {
    const sam = world.addOwner('Sam', SAM)
    world.signIn(phone, sam)
    world.signIn(second.device, sam)
    const computer = second.page
    await computer.goto('/')
    await expect(computer.getByRole('heading', { name: 'Aujourd’hui', level: 1 })).toBeVisible()

    await page.goto('/compte')
    const devices = page.getByRole('list', { name: 'Mes appareils' }).getByRole('listitem')
    await expect(devices).toHaveText([/^Ce téléphone.*ici$/, /^Firefox sur Windows/])
    await capture(page, '23-compte')
    await page.getByRole('button', { name: 'Déconnecter Firefox sur Windows' }).click()
    await expect(page.getByText('Firefox sur Windows est déconnecté.')).toBeVisible()
    await expect(devices).toHaveCount(1)
    await capture(page, '18-alerte-appareils')

    await computer.getByRole('link', { name: 'Budget' }).click()
    await expect(computer).toHaveURL(/\/entrer\?retour=%2Fbudget$/)
    // Le navigateur journalise lui-même les `401` de la session fermée : les seuls messages admis.
    expectRefusals(second.problems, 401, 2)
  })

  test('8. Léa, membre, ne peut pas retirer Sam ; Sam la retire après la preuve et 2 s de maintien ; Léa arrive sur « /sans-foyer »', async ({ page, world, phone, second, problemes }) => {
    const sam = world.addOwner('Sam', SAM)
    world.signIn(phone, sam)
    world.signIn(second.device, world.addMember('Léa', LEA, sam))
    const lea = second.page
    await lea.goto('/foyer')
    await expect(lea.getByText('Le foyer est au complet.')).toBeVisible()
    await expect(lea.getByRole('link', { name: 'Retirer du foyer' })).toHaveCount(0)
    // L'adresse du geste, tapée, ne l'offre pas davantage.
    await lea.goto(`/foyer/retirer/${sam}`)
    await expect(lea).toHaveURL(/\/foyer$/)
    await expect(lea.getByRole('heading', { name: 'Notre foyer', level: 1 })).toBeVisible()

    await page.goto('/foyer')
    const seats = page.getByRole('list', { name: 'Les places du foyer' }).getByRole('listitem')
    await expect(seats.first().getByRole('link', { name: 'Retirer du foyer' })).toHaveCount(0)
    await capture(page, '31-foyer-complet')
    await seats.nth(1).getByRole('link', { name: 'Retirer du foyer' }).click()
    await expect(page.getByRole('heading', { name: 'Retirer Léa du foyer ?', level: 1 })).toBeVisible()
    await capture(page, '29-retirer')
    await prove(page, world, SAM)
    await holdUntil(page, 'Maintiens pour retirer Léa', page.getByRole('heading', { name: 'Notre foyer', level: 1 }))
    await expect(page.getByText('Léa n’est plus dans le foyer.')).toBeVisible()
    expect(world.find(LEA)).toEqual({ role: null, householdId: null, leftReason: 'removed' })
    expect(world.lastMail(LEA, 'removed')).toEqual({ to: LEA, kind: 'removed' })
    // Le navigateur journalise lui-même le `409 aucune_cle` qui mène au code : le seul message admis.
    expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 409/)])

    // Le retrait a fermé ses sessions : sa prochaine action la ramène à la porte, et, entrée, elle n'atteint que « /sans-foyer ».
    await lea.reload()
    await expect(lea).toHaveURL(/\/entrer\?retour=%2Ffoyer$/)
    await enterWithCode(lea, world, LEA, '/foyer')
    await expect(lea).toHaveURL(/\/sans-foyer$/)
    await expect(lea.getByRole('heading', { name: 'Tu n’es plus dans le foyer', level: 1 })).toBeVisible()
    await capture(lea, '30-sans-foyer-apres-retrait')
    expect(second.problems.splice(0)).toEqual([expect.stringMatching(/status of 401/)])
  })

  test('9. Sam supprime son compte avec Léa dans le foyer : Léa devient responsable, le foyer est intact', async ({ page, world, phone, second, problemes }) => {
    const sam = world.addOwner('Sam', SAM)
    const household = world.find(SAM)?.householdId
    world.signIn(phone, sam)
    world.signIn(second.device, world.addMember('Léa', LEA, sam))

    await page.goto('/compte')
    await page.getByRole('link', { name: 'Quitter Popote' }).click()
    await page.getByRole('link', { name: /^Supprimer mon compte/ }).click()
    await expect(page.getByRole('heading', { name: 'Supprimer ton compte', level: 1 })).toBeVisible()
    await capture(page, '27-supprimer')
    await prove(page, world, SAM)
    await holdUntil(page, 'Maintiens pour supprimer', page.getByRole('heading', { name: 'C’est supprimé', level: 1 }))
    await expect(page).toHaveURL(/\/adieu$/)
    await capture(page, '28-adieu')
    expect(world.find(SAM)).toBeUndefined()
    expect(world.find(LEA)).toEqual({ role: 'owner', householdId: household, leftReason: null })
    expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 409/)])

    const lea = second.page
    await lea.goto('/foyer')
    await expect(lea.getByText('Deux places en cuisine. Une est libre.')).toBeVisible()
    await expect(lea.getByRole('button', { name: 'Inviter' })).toBeVisible()
  })

  test('9. la réponse de la suppression se perd : le second maintien mène à la porte, qui dit « Ce compte a été supprimé. »', async ({ page, world, phone, problemes }) => {
    world.signIn(phone, world.addOwner('Sam', SAM))
    world.loseNextReply('DELETE /me')
    await page.goto('/compte/supprimer')
    await prove(page, world, SAM)
    await holdUntil(page, 'Maintiens pour supprimer', page.getByRole('alert').getByText('Popote ne joint pas le réseau pour le moment.'))
    expect(world.find(SAM)).toBeUndefined()

    await holdUntil(page, 'Maintiens pour supprimer', page.getByText('Ce compte a été supprimé.'))
    await expect(page).toHaveURL(/\/entrer$/)
    await expect(page.getByLabel('Ton e-mail')).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
    const messages = problemes.splice(0)
    expect(messages.filter((message) => !/status of (401|409)|ERR_CONNECTION_RESET|Load failed|ErreurReseau/.test(message))).toEqual([])
    expect(messages).toContainEqual(expect.stringMatching(/status of 401/))
  })

  test('10. relâché avant 2 s, le bouton à maintenir ne supprime rien', async ({ page, world, phone, problemes }) => {
    world.signIn(phone, world.addOwner('Sam', SAM))
    await page.goto('/compte/supprimer')
    await prove(page, world, SAM)
    await settle(page)
    const hold = page.getByRole('button', { name: 'Maintiens pour supprimer' })
    await hold.hover()
    await page.mouse.down()
    await page.waitForTimeout(1500)
    await page.mouse.up()
    // Relâché, le bouton reste armé 5 s (un second appui confirmerait), puis se désarme : rien n'est parti.
    await expect(hold).toBeVisible({ timeout: 7000 })
    await expect(page).toHaveURL(/\/compte\/supprimer$/)
    expect(world.find(SAM)).toEqual({ role: 'owner', householdId: expect.any(String), leftReason: null })
    expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 409/)])
  })
})

test.describe('ce que chacun atteint', () => {
  const APP_SCREENS = ['/', '/accueil', '/foyer', '/compte', '/bienvenue', '/budget', '/sans-foyer']

  test('11. sans session, aucun écran de l’appli : chacun mène à la porte', async ({ page, problemes }) => {
    for (const path of APP_SCREENS) {
      await page.goto(path)
      await expect(page, path).toHaveURL((url) => url.pathname === '/entrer')
      await expect(page.getByLabel('Ton e-mail')).toBeVisible()
      // Le navigateur journalise lui-même le `401` de la session absente : le seul message admis.
      expect(problemes.splice(0), path).toEqual([expect.stringMatching(/status of 401/)])
    }
  })

  test('11. sans foyer, Sam parti n’atteint que « /sans-foyer », « /compte » et l’invitation ; Léa garde le foyer', async ({ page, world, phone, problemes }) => {
    const sam = world.addOwner('Sam', SAM)
    world.addMember('Léa', LEA, sam)
    world.signIn(phone, sam)
    await page.goto('/compte')
    await page.getByRole('link', { name: 'Quitter Popote' }).click()
    await expect(page.getByRole('heading', { name: 'Tu pars ?', level: 1 })).toBeVisible()
    await capture(page, '24-partir')
    await page.getByRole('link', { name: /^Quitter le foyer/ }).click()
    await expect(page.getByRole('heading', { name: 'Quitter le foyer', level: 1 })).toBeVisible()
    await capture(page, '25-quitter')
    await prove(page, world, SAM)
    await holdUntil(page, 'Maintiens pour quitter', page.getByRole('heading', { name: 'Tu as quitté le foyer', level: 1 }))
    await expect(page).toHaveURL(/\/sans-foyer$/)
    await capture(page, '26-sans-foyer-apres-depart')
    expect(world.find(LEA)).toEqual({ role: 'owner', householdId: expect.any(String), leftReason: null })

    for (const path of ['/', '/accueil', '/foyer', '/bienvenue', '/budget', '/compte/quitter']) {
      await page.goto(path)
      await expect(page, path).toHaveURL(/\/sans-foyer$/)
      // Sous WebKit, la redirection du routeur court encore quand l'adresse change : on attend l'écran avant d'aller plus loin.
      await expect(page.getByRole('heading', { name: 'Tu as quitté le foyer', level: 1 }), path).toBeVisible()
    }
    await page.goto('/compte')
    await expect(page.getByRole('heading', { name: 'Mon compte', level: 1 })).toBeVisible()
    await page.goto('/invitation#un-lien-inconnu')
    await expect(page.getByRole('heading', { name: 'Ce lien ne marche plus', level: 1 })).toBeVisible()
    expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 409/), expect.stringMatching(/status of 404/)])
  })
})

test.describe('les liens', () => {
  test('12. le lien copié : celui du mail meurt, et Léa tape le code reçu à son adresse', async ({ page, context, world, phone, second, browserName }) => {
    test.skip(browserName !== 'chromium', 'seul Chromium laisse un essai lire le presse-papiers')
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    world.signIn(phone, world.addOwner('Sam', SAM))
    await page.goto('/foyer')
    await invite(page, 'Léa', LEA)
    await page.getByRole('button', { name: 'Copier le lien' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Lien copié. Celui du mail ne marche plus : avec celui-ci, il faudra taper un code reçu par mail.' })).toBeVisible()
    const copied = await page.evaluate(() => navigator.clipboard.readText())

    const lea = second.page
    await lea.goto(world.lastMail(LEA, 'invitation').link!)
    await expect(lea.getByRole('heading', { name: 'Ce lien ne marche plus', level: 1 })).toBeVisible()
    await capture(lea, '20-lien-inconnu')
    await lea.goto(copied)
    await expect(lea.getByText('Un code part vers ton adresse')).toBeVisible()
    await lea.getByLabel('Code à 6 chiffres').pressSequentially(world.lastMail(LEA, 'invitation-code').code!)
    await capture(lea, '22-lien-copie-code')
    await lea.getByRole('button', { name: 'Rejoindre le foyer' }).click()
    await declineTheKey(lea)
    await expect(lea.getByRole('heading', { name: 'Bienvenue, Léa !', level: 1 })).toBeVisible()
    expect(world.find(LEA)).toEqual({ role: 'member', householdId: world.find(SAM)?.householdId, leftReason: null })
    expect(second.problems.splice(0)).toEqual([expect.stringMatching(/status of 404/)])
  })

  test('12. l’adresse invitée a déjà un compte dans un foyer : « Tu as déjà un compte », et rien ne change', async ({ page, world, phone, second }) => {
    world.signIn(phone, world.addOwner('Sam', SAM))
    world.addOwner('Léa', LEA)
    const household = world.find(LEA)?.householdId
    await page.goto('/foyer')
    await invite(page, 'Léa', LEA)

    const lea = second.page
    await lea.goto(world.lastMail(LEA, 'invitation').link!)
    await lea.getByRole('button', { name: 'Rejoindre le foyer' }).click()
    await expect(lea.getByRole('heading', { name: 'Tu as déjà un compte', level: 1 })).toBeVisible()
    await capture(lea, '21-compte-existant')
    expect(world.find(LEA)).toEqual({ role: 'owner', householdId: household, leftReason: null })
    expect(second.problems.splice(0)).toEqual([expect.stringMatching(/status of 409/)])
  })
})

test.describe('les états communs', () => {
  test('12. l’API qui dort : l’écran du réveil, puis la page demandée', async ({ page, world, phone }) => {
    world.signIn(phone, world.addOwner('Sam', SAM))
    let wake = () => {}
    const awake = new Promise<void>((resolve) => (wake = resolve))
    await page.route('**/api/v1/me', async (route) => {
      await awake
      await route.fallback()
    })
    await page.goto('/foyer')
    await expect(page.getByRole('heading', { name: 'Popote se réveille', level: 1 })).toBeVisible()
    await capture(page, '04-reveil')
    wake()
    await expect(page.getByRole('heading', { name: 'Notre foyer', level: 1 })).toBeVisible()
  })

  test('12. hors réseau, puis la panne du serveur : la phrase de chacune, et « Réessayer » qui ramène la page', async ({ page, world, phone, problemes }) => {
    world.signIn(phone, world.addOwner('Sam', SAM))
    await page.route('**/api/v1/household', (route) => route.abort('internetdisconnected'))
    await page.goto('/foyer')
    await expect(page.getByText('Popote ne joint pas le réseau pour le moment.')).toBeVisible()
    await capture(page, '32-hors-reseau')

    await page.unrouteAll()
    await page.route('**/api/v1/household', (route) =>
      route.fulfill({ status: 503, contentType: 'application/problem+json', json: { title: 'indisponible', status: 503, instance: 'req-4f2a91c7' } }),
    )
    await page.getByRole('button', { name: 'Réessayer' }).click()
    await expect(page.getByText('Popote a un souci de son côté.')).toBeVisible()
    await expect(page.getByText('req-4f2a91c7')).toBeVisible()
    await capture(page, '33-panne-serveur')

    await page.unrouteAll()
    await page.getByRole('button', { name: 'Réessayer' }).click()
    await expect(page.getByRole('heading', { name: 'Notre foyer', level: 1 })).toBeVisible()
    // Le navigateur journalise l'échec de chaque essai (la lecture est reprise, leur nombre dépend du moment) ; l'appli, la panne
    // qu'elle montre, avec sa référence quand l'API en donne une : les seuls messages admis.
    const messages = problemes.splice(0)
    const failedLoads = messages.filter((message) => message.startsWith('console : Failed to load resource'))
    expect(failedLoads).toEqual(failedLoads.map(() => expect.stringMatching(/ERR_INTERNET_DISCONNECTED|status of 503/)))
    expect(messages.filter((message) => !failedLoads.includes(message))).toEqual([
      expect.stringMatching(/^console : ErreurReseau: Popote ne joint pas le réseau pour le moment\./),
      'console : erreur de route : sans référence',
      expect.stringMatching(/^console : ErreurApi: HTTP 503/),
      'console : erreur de route : req-4f2a91c7',
    ])
  })
})
