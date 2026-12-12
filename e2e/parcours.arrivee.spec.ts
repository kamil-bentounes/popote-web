import { virtualAuthenticator } from './aides/webauthn.ts'
import { capture, declineTheKey, expect, expectRefusals, test, wrongCode } from './parcours/journey.ts'

/*
 * Les scénarios 1 à 6 du parcours « Entrer » (spec § 12) : entrer, et arriver dans le foyer. Chaque scénario se joue au clic contre le
 * monde simulé de `parcours/world.ts`, et capture ses écrans à côté de leur référence (critère 12, jugé par la session de design).
 */

const SAM = 'sam@exemple.fr'
const LEA = 'lea@exemple.fr'

test.describe('avec l’empreinte', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'authentificateur virtuel : Chromium seulement')

  test('1. un nouvel appareil : le code du mail, l’empreinte proposée et activée, puis l’accueil', async ({ page, world }) => {
    world.addOwner('Sam', SAM)
    const { cdp, authenticatorId } = await virtualAuthenticator(page)
    await page.goto('/entrer')
    await capture(page, '01-porte')

    await page.getByLabel('Ton e-mail').fill(SAM)
    await page.getByRole('button', { name: 'Continuer' }).click()
    await expect(page.getByRole('heading', { name: 'Regarde tes mails', level: 1 })).toBeVisible()
    await capture(page, '02-code')

    await page.getByLabel('Code à 6 chiffres').pressSequentially(world.lastMail(SAM, 'login-code').code!)
    await expect(page.getByRole('button', { name: 'Activer' })).toBeVisible()
    await capture(page, '03-empreinte')

    await page.getByRole('button', { name: 'Activer' }).click()
    await expect(page.getByRole('heading', { name: 'Aujourd’hui', level: 1 })).toBeVisible()
    await capture(page, '05-accueil')
    const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId })
    expect(credentials, 'la clé de l’appareil').toHaveLength(1)
  })

  test('2. entrer avec l’empreinte : la session échue, la porte du retour, puis la page demandée, sans code', async ({ page, world, problemes }) => {
    world.addOwner('Sam', SAM)
    await virtualAuthenticator(page)
    await page.goto('/entrer')
    await page.getByLabel('Ton e-mail').fill(SAM)
    await page.getByRole('button', { name: 'Continuer' }).click()
    await page.getByLabel('Code à 6 chiffres').pressSequentially(world.lastMail(SAM, 'login-code').code!)
    await page.getByRole('button', { name: 'Activer' }).click()
    await expect(page.getByRole('heading', { name: 'Aujourd’hui', level: 1 })).toBeVisible()

    // La session échue se découvre au geste suivant ; la page se souvient de la clé qu'elle a créée (rien n'en est écrit dans le navigateur).
    world.expireSessions(SAM)
    const codesSent = world.mails.length
    await page.getByRole('link', { name: 'Mon compte' }).click()
    await expect(page.getByRole('heading', { name: 'Content de te revoir', level: 1 })).toBeVisible()
    await capture(page, '06-retour')

    await page.getByRole('button', { name: 'Entrer avec mon empreinte' }).click()
    await expect(page.getByRole('heading', { name: 'Mon compte', level: 1 })).toBeVisible()
    expect(world.mails, 'aucun code envoyé').toHaveLength(codesSent)
    // Le navigateur journalise lui-même les `401` de la session échue (les appareils et les empreintes du compte), qui mènent à la porte : les seuls messages admis.
    expectRefusals(problemes, 401, 2)
  })
})

test.describe('les codes', () => {
  test.use({ resendAfterSeconds: 1 })

  test('3. un code refusé, un nouveau code (l’ancien ne vaut plus), puis la pause : même le bon code attend', async ({ page, world, phone, problemes }) => {
    world.addOwner('Sam', SAM)
    await page.goto('/entrer')
    await page.getByLabel('Ton e-mail').fill(SAM)
    await page.getByRole('button', { name: 'Continuer' }).click()
    const field = page.getByLabel('Code à 6 chiffres')
    const first = world.lastMail(SAM, 'login-code').code!

    await field.pressSequentially(wrongCode(first))
    await expect(page.getByText('Ce code ne marche pas (faux ou expiré).')).toBeVisible()
    await expect(field).toHaveValue('')
    await capture(page, '14-code-refuse')

    await page.getByRole('button', { name: 'Recevoir un nouveau code' }).click()
    await expect(page.getByText('Un nouveau code part vers ton adresse. Il marche 10 minutes.')).toBeVisible()
    const second = world.lastMail(SAM, 'login-code').code!
    await capture(page, '15-code-nouveau')

    await field.pressSequentially(first)
    await expect(page.getByText('Ce code ne marche pas (faux ou expiré).')).toBeVisible()
    await expect(field).toHaveValue('')
    await field.pressSequentially(wrongCode(second))
    await expect(field).toHaveValue('')
    await field.pressSequentially(second)
    await expect(page.getByText('Trop de demandes. On fait une pause de 5 minutes.')).toBeVisible()
    await expect(page.getByText(/^Nouveau code possible dans 0[45]:\d\d$/)).toBeVisible()
    await capture(page, '16-pause')
    expect(phone.sessionId, 'aucune session pendant la pause').toBeNull()
    expect(problemes.splice(0)).toEqual([...Array(3).fill(expect.stringMatching(/status of 401/)), expect.stringMatching(/status of 429/)])
  })
})

test.describe('à deux', () => {
  test('4. Sam invite Léa : le mail part, son suivi passe de « Lancée » à « Ouverte », puis Léa est dans le foyer', async ({ page, world, phone, second }) => {
    world.signIn(phone, world.addOwner('Sam', SAM))
    // Le suivi se relit toutes les 30 s : l'horloge de la page de Sam les fait passer d'un coup.
    await page.clock.install()
    await page.goto('/foyer')
    await expect(page.getByText('Deux places en cuisine. Une est libre.')).toBeVisible()
    await capture(page, '07-foyer')

    await page.getByRole('button', { name: 'Inviter' }).click()
    const sheet = page.getByRole('dialog', { name: 'Qui cuisine avec toi ?' })
    await sheet.getByRole('textbox', { name: 'Son prénom' }).fill('Léa')
    await sheet.getByRole('textbox', { name: 'Son e-mail' }).fill(LEA)
    await capture(page, '08-inviter')
    await sheet.getByRole('button', { name: 'Envoyer l’invitation' }).click()
    await expect(page.getByText('Léa est invitée. Je te préviens quand elle arrive.')).toBeVisible()
    await capture(page, '09-invitation-lancee')

    await second.page.goto(world.lastMail(LEA, 'invitation').link!)
    await expect(second.page.getByRole('heading', { name: 'Salut Léa !', level: 1 })).toBeVisible()
    await page.clock.fastForward(30_000)
    await expect(page.getByRole('status').filter({ hasText: 'Elle a ouvert le lien !' })).toBeVisible()
    await capture(page, '10-suivi')

    await second.page.getByRole('button', { name: 'Rejoindre le foyer' }).click()
    await declineTheKey(second.page)
    await expect(second.page.getByRole('heading', { name: 'Bienvenue, Léa !', level: 1 })).toBeVisible()
    await page.clock.fastForward(30_000)
    await expect(page.getByRole('status').filter({ hasText: 'Léa est dans le foyer !' })).toBeVisible()
    await expect(page.getByText('Le foyer est au complet.')).toBeVisible()
  })

  test('5. Léa rejoint avec son prénom corrigé : la bienvenue, puis la cuisine du foyer de Sam', async ({ page, world, phone, second }) => {
    world.signIn(phone, world.addOwner('Sam', SAM))
    await page.goto('/foyer')
    await page.getByRole('button', { name: 'Inviter' }).click()
    const sheet = page.getByRole('dialog', { name: 'Qui cuisine avec toi ?' })
    await sheet.getByRole('textbox', { name: 'Son prénom' }).fill('Lea')
    await sheet.getByRole('textbox', { name: 'Son e-mail' }).fill(LEA)
    await sheet.getByRole('button', { name: 'Envoyer l’invitation' }).click()
    await expect(page.getByText('Lea est invitée. Je te préviens quand elle arrive.')).toBeVisible()

    const lea = second.page
    await lea.goto(world.lastMail(LEA, 'invitation').link!)
    await expect(lea.getByText('Sam t’attend en cuisine.')).toBeVisible()
    await lea.getByRole('textbox', { name: 'Ton prénom (tu peux le corriger)' }).fill('Léa')
    await capture(lea, '12-rejoindre')
    await lea.getByRole('button', { name: 'Rejoindre le foyer' }).click()
    await declineTheKey(lea)
    await expect(lea.getByRole('heading', { name: 'Bienvenue, Léa !', level: 1 })).toBeVisible()
    await capture(lea, '13-bienvenue')
    expect(world.find(LEA)).toEqual({ role: 'member', householdId: world.find(SAM)?.householdId, leftReason: null })

    await lea.getByRole('link', { name: 'Entrer dans la cuisine' }).click()
    await expect(lea.getByRole('heading', { name: 'Aujourd’hui', level: 1 })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('list', { name: 'Les places du foyer' }).getByText('Léa', { exact: true })).toBeVisible()
  })

  test('6. un lien échu : Léa demande un nouveau lien, Sam reçoit le mail et son suivi le dit', async ({ page, world, phone, second }) => {
    world.signIn(phone, world.addOwner('Sam', SAM))
    await page.goto('/foyer')
    await page.getByRole('button', { name: 'Inviter' }).click()
    const sheet = page.getByRole('dialog', { name: 'Qui cuisine avec toi ?' })
    await sheet.getByRole('textbox', { name: 'Son prénom' }).fill('Léa')
    await sheet.getByRole('textbox', { name: 'Son e-mail' }).fill(LEA)
    await sheet.getByRole('button', { name: 'Envoyer l’invitation' }).click()
    await expect(page.getByText('Léa est invitée. Je te préviens quand elle arrive.')).toBeVisible()

    world.expire(LEA)
    const lea = second.page
    await lea.goto(world.lastMail(LEA, 'invitation').link!)
    await expect(lea.getByRole('heading', { name: 'Ce lien a expiré', level: 1 })).toBeVisible()
    await capture(lea, '19-lien-expire')
    await lea.getByRole('button', { name: 'Demander un nouveau lien' }).click()
    await expect(lea.getByText('Demande envoyée à Sam')).toBeVisible()
    expect(world.lastMail(SAM, 'renewal-request')).toEqual({ to: SAM, kind: 'renewal-request' })
    // Le navigateur journalise lui-même le `410` du lien échu : le seul message admis.
    expect(second.problems.splice(0)).toEqual([expect.stringMatching(/status of 410/)])

    await page.reload()
    await expect(page.getByText('Léa demande un nouveau lien')).toBeVisible()
  })
})
