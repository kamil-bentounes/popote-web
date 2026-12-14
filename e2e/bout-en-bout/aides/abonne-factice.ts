import { createECDH, randomBytes } from 'node:crypto'
import type { BrowserContext } from '@playwright/test'

export interface AbonnementFactice {
  endpoint: string
  /** La clé privée de l'abonné : elle reste dans le test, qui déchiffre avec ce que le service de push a reçu. */
  privateKey: Buffer
  authSecret: Buffer
  p256dh: string
  auth: string
}

interface Cles {
  endpoint: string
  p256dh: string
  auth: string
}

/*
 * Un vrai abonnement pointerait vers le service de push de Google (N14) : pour que l'API envoie au faux service, `subscribe` et
 * `getSubscription` sont remplacés par un abonnement à son adresse, avec une vraie paire P-256 et un vrai secret `auth`. La permission,
 * elle, reste celle du navigateur. L'abonnement vit dans `localStorage`, comme le vrai survit à un rechargement ; `unsubscribe` l'efface.
 */
function remplaceLePushManager({ endpoint, p256dh, auth }: Cles) {
  const RANGEMENT = 'bout-en-bout:abonnement-factice'
  const octets = (texte: string) => Uint8Array.from(atob(texte.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
  const enTexte = (valeur: Uint8Array) => btoa(String.fromCharCode(...valeur)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  const abonnement = (cleDuServeur: string) => ({
    endpoint,
    expirationTime: null,
    options: { userVisibleOnly: true, applicationServerKey: octets(cleDuServeur).buffer },
    getKey: (nom: PushEncryptionKeyName) => octets(nom === 'p256dh' ? p256dh : auth).buffer,
    toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh, auth } }),
    unsubscribe: async () => {
      localStorage.removeItem(RANGEMENT)
      return true
    },
  })
  PushManager.prototype.subscribe = async function (options?: PushSubscriptionOptionsInit) {
    const cle = options?.applicationServerKey
    if (cle === undefined || cle === null) throw new DOMException('applicationServerKey manquante', 'NotSupportedError')
    const texte =
      typeof cle === 'string' ? cle : enTexte(ArrayBuffer.isView(cle) ? new Uint8Array(cle.buffer, cle.byteOffset, cle.byteLength) : new Uint8Array(cle))
    localStorage.setItem(RANGEMENT, texte)
    return abonnement(texte) as unknown as PushSubscription
  }
  PushManager.prototype.getSubscription = async function () {
    const cle = localStorage.getItem(RANGEMENT)
    return cle === null ? null : (abonnement(cle) as unknown as PushSubscription)
  }
}

const base64url = (valeur: Buffer) => valeur.toString('base64url')

/** Pose l'abonnement factice dans chaque page du contexte, vers `endpoint` ; à appeler avant la première page. */
export async function abonneFactice(context: BrowserContext, endpoint: string): Promise<AbonnementFactice> {
  const abonne = createECDH('prime256v1')
  abonne.generateKeys()
  const authSecret = randomBytes(16)
  const cles = { endpoint, p256dh: base64url(abonne.getPublicKey()), auth: base64url(authSecret) }
  await context.addInitScript(remplaceLePushManager, cles)
  return { ...cles, privateKey: abonne.getPrivateKey(), authSecret }
}
