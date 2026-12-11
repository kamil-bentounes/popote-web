import type { AuthenticationResponseJSON, PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser'
import { lit, litVide } from '../appel'
import { client } from '../client'

/*
 * La preuve récente (spec « Entrer », § 5) : avant un geste sensible, la session prouve que c'est bien la personne, par une de ses clés ou
 * par un code reçu par mail. L'API la retient 5 minutes. Aucune de ces routes n'a de clé d'idempotence : le défi et le code sont à usage
 * unique, et poser la preuve deux fois ne fait que la remettre à l'heure.
 */

/** Les options de `navigator.credentials.get()` pour les clés de la personne ; `409 aucune_cle` si elle n'en a pas. */
export async function demandeUnDefiDePreuve(signal?: AbortSignal): Promise<PublicKeyCredentialRequestOptionsJSON> {
  const { options } = await lit(client.POST('/api/v1/me/passkey-challenges', { body: { purpose: 'reauthentication' }, signal }))
  return options as unknown as PublicKeyCredentialRequestOptionsJSON
}

export const prouveParCle = (preuve: AuthenticationResponseJSON) =>
  litVide(client.POST('/api/v1/me/reauthentication', { body: { method: 'passkey', credential: preuve as unknown as Record<string, unknown> } }))

/** Un code à six chiffres vers l'adresse de la personne, valable pour cette session seulement. */
export const demandeUnCodeDePreuve = () => lit(client.POST('/api/v1/me/reauthentication-codes'))

export const prouveParCode = ({ codeRequestId, code }: { codeRequestId: string; code: string }) =>
  litVide(client.POST('/api/v1/me/reauthentication', { body: { method: 'email_code', code_request_id: codeRequestId, code } }))
