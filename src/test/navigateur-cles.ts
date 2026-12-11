import { vi } from 'vitest'

/*
 * Un navigateur simulé qui sait les clés d'accès. Il n'a que ce que lit `@simplewebauthn/browser` : `PublicKeyCredential` (une fonction,
 * avec ou sans `isConditionalMediationAvailable`) et `navigator.credentials`. Ses réponses ont la forme de celles d'un vrai navigateur.
 * Le test qui s'en sert le défait après chaque essai : `vi.unstubAllGlobals()` et `Reflect.deleteProperty(navigator, 'credentials')`.
 */
const octets = (...valeurs: number[]) => new Uint8Array(valeurs).buffer
export const OPTIONS_DE_CONNEXION = { challenge: 'AQID', rpId: 'localhost', timeout: 60000, userVerification: 'required', allowCredentials: [] }
export const OPTIONS_DE_CREATION = {
  challenge: 'BAUG',
  rp: { id: 'localhost', name: 'Popote' },
  user: { id: 'cDE', name: 'sam@exemple.fr', displayName: 'Sam' },
  pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
  excludeCredentials: [],
}
const reponseCommune = { id: 'Y2xl', rawId: octets(1), type: 'public-key', authenticatorAttachment: 'platform', getClientExtensionResults: () => ({}) }
export const PREUVE = { ...reponseCommune, response: { authenticatorData: octets(2), clientDataJSON: octets(3), signature: octets(4), userHandle: octets(5) } }
const NOUVELLE_CLE = { ...reponseCommune, response: { attestationObject: octets(6), clientDataJSON: octets(3), getTransports: () => ['internal'] } }
/** `PREUVE` telle qu'elle part vers l'API (`toJSON()` : base64url). */
export const PREUVE_ENVOYEE = {
  id: 'Y2xl',
  rawId: 'AQ',
  type: 'public-key',
  authenticatorAttachment: 'platform',
  clientExtensionResults: {},
  response: { authenticatorData: 'Ag', clientDataJSON: 'Aw', signature: 'BA', userHandle: 'BQ' },
}

export type Demande = CredentialRequestOptions & { mediation?: string }
export const navigateurRefuse = (nom: string) => Promise.reject(new DOMException('', nom))

/** Un navigateur qui sait les clés d'accès ; `remplissage` : il sait aussi les proposer dans un champ. */
export function navigateurAvecCles({ remplissage = false } = {}) {
  const get = vi.fn<(demande: Demande) => Promise<unknown>>(() => Promise.resolve(PREUVE))
  const create = vi.fn<(demande: CredentialCreationOptions) => Promise<unknown>>(() => Promise.resolve(NOUVELLE_CLE))
  const PublicKeyCredential = Object.assign(function PublicKeyCredential() {}, remplissage ? { isConditionalMediationAvailable: () => Promise.resolve(true) } : {})
  vi.stubGlobal('PublicKeyCredential', PublicKeyCredential)
  Object.defineProperty(navigator, 'credentials', { configurable: true, value: { get, create } })
  return { get, create }
}
