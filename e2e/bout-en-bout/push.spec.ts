import { createPublicKey, randomUUID, verify } from 'node:crypto'
import type { BrowserContext, Page, Response } from '@playwright/test'
import { decrypt } from '../aides/chiffrement.ts'
import { expect, test } from '../garde.ts'
import { abonneFactice } from './aides/abonne-factice.ts'
import type { Recu } from './aides/faux-service-push.ts'
import { creeUnFoyer, entreParLeCode, requise, sql, type Personne } from './aides/pile.ts'

/*
 * Les notifications de bout en bout (plan des notifications push, N13) : le vrai écran, la vraie API qui chiffre et signe, un faux
 * service de push qui reçoit, puis le vrai service worker qui montre. Seuls l'abonnement du navigateur (`abonne-factice.ts`) et le
 * service de push sont simulés. Le Chromium complet sans interface : la coquille de Playwright refuse toute notification.
 */
test.use({ channel: 'chromium', permissions: ['notifications'] })

const FAUX_SERVICE = `http://127.0.0.1:${requise('BOUT_EN_BOUT_PUSH_PORT')}`
// Le même hôte, un autre port : l'API n'admet que l'hôte de test exact qu'on lui a posé.
const SERVICE_NON_ADMIS = `http://127.0.0.1:${Number(requise('BOUT_EN_BOUT_PUSH_PORT')) + 1}`
const ECRAN = '/reglages/notifications'
// Le registre de l'API (`push/types.py`) : le texte et l'écran de l'essai.
const TEXTE_DE_L_ESSAI = "Notification d'essai : Popote peut te prévenir sur cet appareil."
const REPLI = 'Popote a quelque chose à te montrer.'

const abonnementsDe = (personne: Personne) =>
  sql(`select count(*) from public.push_subscription where person_id = :'id'`, { id: personne.id })

/** Les envois reçus par le faux service pour cette adresse, une fois qu'il y en a `combien`. */
async function recus(id: string, combien: number): Promise<Recu[]> {
  let envois: Recu[] = []
  await expect
    .poll(async () => {
      envois = (await (await fetch(`${FAUX_SERVICE}/_recus/${id}`)).json()) as Recu[]
      return envois.length
    })
    .toBe(combien)
  return envois
}

async function repondra(id: string, statut: number) {
  expect((await fetch(`${FAUX_SERVICE}/_statut/${id}`, { method: 'PUT', body: String(statut) })).status).toBe(204)
}

const ecoute = (page: Page, fin: string, methode = 'POST') =>
  page.waitForResponse((reponse) => reponse.url().endsWith(fin) && reponse.request().method() === methode)

async function activeSurCetAppareil(page: Page, bouton = 'Activer') {
  const [reponse] = await Promise.all([ecoute(page, '/api/v1/me/push-subscriptions'), page.getByRole('button', { name: bouton }).click()])
  expect(reponse.status()).toBe(201)
  await expect(page.getByRole('switch', { name: 'Sur cet appareil : activées' })).toBeChecked()
}

async function envoieUnEssai(page: Page) {
  const [reponse] = await Promise.all([ecoute(page, '/test-notifications'), page.getByRole('button', { name: 'Envoyer un essai' }).click()])
  expect(reponse.status()).toBe(202)
}

/** La signature VAPID (RFC 8292) est vérifiée comme le ferait le service de push : avec la clé publique que l'API donne au navigateur. */
function verifieLaSignature(recu: Recu, clePublique: string) {
  const [, jeton, cle] = /^vapid t=([\w.-]+), ?k=([\w-]+)$/.exec(String(recu.headers.authorization)) ?? []
  expect(cle).toBe(clePublique)
  const [entete, revendications, signature] = jeton!.split('.') as [string, string, string]
  const point = Buffer.from(clePublique, 'base64url')
  const publique = createPublicKey({
    key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') },
    format: 'jwk',
  })
  const signee = Buffer.from(`${entete}.${revendications}`)
  expect(verify('sha256', signee, { key: publique, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'))).toBe(true)
  expect(JSON.parse(Buffer.from(revendications, 'base64url').toString())).toMatchObject({ aud: FAUX_SERVICE, sub: 'mailto:bout-en-bout@exemple.fr' })
}

/** Le service worker de l'appli, par CDP : le seul moyen de lui livrer un push sans service de push réel. */
async function serviceWorker(context: BrowserContext, page: Page) {
  const cdp = await context.newCDPSession(page)
  const enregistrement = new Promise<string>((resolve) => {
    cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
      const active = registrations.find((registration) => !registration.isDeleted)
      if (active) resolve(active.registrationId)
    })
  })
  await cdp.send('ServiceWorker.enable')
  const registrationId = await enregistrement
  const origin = new URL(page.url()).origin
  return {
    livre: (data: string) => cdp.send('ServiceWorker.deliverPushMessage', { origin, registrationId, data }),
    montrees: () =>
      page.evaluate(async () =>
        (await (await navigator.serviceWorker.ready).getNotifications()).map(({ title, body, data }) => ({
          title,
          body,
          navigate: (data as { navigate: string }).navigate,
        })),
      ),
  }
}

test('Sam active les notifications : l’essai part chiffré et signé, le service worker le montre, la déconnexion retire l’appareil', async ({
  page,
  context,
  browser,
}) => {
  const sam = creeUnFoyer()
  const id = randomUUID()
  const abonnement = await abonneFactice(context, `${FAUX_SERVICE}/push/${id}`)
  const reponses: Promise<string>[] = []
  const garde = (reponse: Response) => {
    if (new URL(reponse.url()).pathname.startsWith('/api/')) reponses.push(reponse.text().catch(() => ''))
  }
  page.on('response', garde)

  await entreParLeCode(page, sam, ECRAN)
  await activeSurCetAppareil(page)
  expect(abonnementsDe(sam)).toBe('1')

  await envoieUnEssai(page)
  const [recu] = await recus(id, 1)
  const { public_key: clePublique } = await page.evaluate(() =>
    fetch('/api/v1/push-config', { headers: { 'X-Popote-Client': 'web' } }).then((reponse) => reponse.json() as Promise<{ public_key: string }>),
  )
  verifieLaSignature(recu!, clePublique)
  expect(recu!.headers['content-encoding']).toBe('aes128gcm')
  const message = decrypt(Buffer.from(recu!.body, 'base64'), abonnement.privateKey, abonnement.authSecret).toString()
  expect(JSON.parse(message)).toEqual({
    web_push: 8030,
    notification: { title: 'Popote', body: TEXTE_DE_L_ESSAI, navigate: new URL(ECRAN, page.url()).href, lang: 'fr', dir: 'ltr', silent: false },
  })

  // Ce que le service de push aurait remis au navigateur, livré tel quel au service worker
  const travailleur = await serviceWorker(context, page)
  await travailleur.livre(message)
  const essai = { title: 'Popote', body: TEXTE_DE_L_ESSAI, navigate: ECRAN }
  await expect.poll(travailleur.montrees).toEqual([essai])
  // Une adresse hors de l'appli n'est jamais suivie : le message entier cède la place au repli
  await travailleur.livre(JSON.stringify({ web_push: 8030, notification: { title: 'Ailleurs', navigate: 'https://ailleurs.exemple/piege' } }))
  await expect.poll(travailleur.montrees).toEqual([essai, { title: 'Popote', body: REPLI, navigate: '/' }])

  await page.getByRole('switch', { name: 'Sur cet appareil : activées' }).click()
  await expect(page.getByRole('button', { name: 'Activer' })).toBeVisible()
  expect(abonnementsDe(sam)).toBe('0')

  // Réactivé puis laissé tel quel : c'est la fermeture de la session qui retire l'appareil (la base, D4)
  await activeSurCetAppareil(page)
  // Chaque ouverture réenregistre l'abonnement du navigateur : la déconnexion attend qu'il soit passé, sinon il arriverait sans session
  const [reconciliation] = await Promise.all([ecoute(page, '/api/v1/me/push-subscriptions'), page.goto('/compte')])
  expect(reconciliation.ok()).toBe(true)
  await page.getByRole('button', { name: 'Me déconnecter' }).click()
  await expect(page).toHaveURL(/\/entrer/)
  expect(abonnementsDe(sam)).toBe('0')

  const ailleurs = await (await browser.newContext()).newPage()
  await entreParLeCode(ailleurs, sam)
  const appareils = await ailleurs.evaluate(() =>
    fetch('/api/v1/me/push-subscriptions', { headers: { 'X-Popote-Client': 'web' } }).then((reponse) => reponse.json() as Promise<{ items: unknown[] }>),
  )
  expect(appareils.items).toEqual([])
  await ailleurs.context().close()

  // Ni l'adresse ni les clés ne reviennent jamais du serveur
  page.off('response', garde)
  for (const corps of await Promise.all(reponses)) {
    for (const secret of [id, abonnement.p256dh, abonnement.auth]) expect(corps).not.toContain(secret)
  }
})

test('sans session, l’adresse que porte une notification mène à l’entrée, puis à son écran', async ({ page, problemes }) => {
  const sam = creeUnFoyer()
  await page.goto(ECRAN)
  await expect(page).toHaveURL(`/entrer?retour=${encodeURIComponent(ECRAN)}`)
  // La session absente se lit à la réponse de `/me`
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 401/)])
  await entreParLeCode(page, sam, ECRAN)
  await expect(page.getByRole('heading', { name: 'Notifications', level: 1 })).toBeVisible()
})

test('le service de push répond 410 : l’API efface l’abonnement, l’écran demande de réactiver, « Réactiver » le recrée', async ({
  page,
  context,
  problemes,
}) => {
  const sam = creeUnFoyer()
  const introuvables: string[] = []
  page.on('response', (reponse) => {
    if (reponse.status() === 404) introuvables.push(new URL(reponse.url()).pathname)
  })
  const id = randomUUID()
  await abonneFactice(context, `${FAUX_SERVICE}/push/${id}`)
  await page.clock.install()
  await entreParLeCode(page, sam, ECRAN)
  await activeSurCetAppareil(page)

  await repondra(id, 410)
  await envoieUnEssai(page)
  await recus(id, 1)
  await expect.poll(() => abonnementsDe(sam)).toBe('0')

  // Sam revient sur l'appli plus tard : la liste des appareils, périmée (30 s), est relue au retour sur la page. Un rechargement ne
  // montrerait rien : la réconciliation à l'ouverture réinscrit l'abonnement du navigateur en silence.
  await page.clock.fastForward('00:31')
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))
  await expect(page.getByText('Les notifications doivent être réactivées sur cet appareil.')).toBeVisible()

  await repondra(id, 201)
  await activeSurCetAppareil(page, 'Réactiver')
  expect(abonnementsDe(sam)).toBe('1')
  // Au retour, les derniers envois de l'abonnement effacé se relisent en même temps que la liste : ils peuvent répondre 404 avant que
  // l'écran ne les retire. Seulement eux.
  expect(introuvables.every((chemin) => /^\/api\/v1\/me\/push-subscriptions\/[\w-]+\/deliveries$/.test(chemin))).toBe(true)
  expect(problemes.splice(0)).toEqual(introuvables.map(() => expect.stringMatching(/status of 404/)))
})

test('une adresse que l’API n’admet pas est refusée : l’écran le dit et rien n’est enregistré', async ({ page, context, problemes }) => {
  const sam = creeUnFoyer()
  await abonneFactice(context, `${SERVICE_NON_ADMIS}/push/${randomUUID()}`)
  await entreParLeCode(page, sam, ECRAN)

  const [reponse] = await Promise.all([ecoute(page, '/api/v1/me/push-subscriptions'), page.getByRole('button', { name: 'Activer' }).click()])
  expect(reponse.status()).toBe(422)
  await expect(page.getByRole('alert')).toBeVisible()
  expect(abonnementsDe(sam)).toBe('0')
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 422/)])
})
