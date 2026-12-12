import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/browser'
import { queryOptions, useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { lit, litVide } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import { optionsEcriture } from '../reprises'
import type { components } from '../schema'

/*
 * Les clés d'accès (l'empreinte, le visage). Le contrat type les options et les réponses du navigateur en objets libres : ce sont du JSON
 * WebAuthn niveau 3, que ce module nomme par les types de `@simplewebauthn/browser` sans les lire ; le navigateur et l'API les vérifient.
 * Les défis sont à usage unique et sans clé d'idempotence (rejouer en crée un autre), la connexion non plus (route publique) : après une
 * panne, c'est la personne qui recommence.
 */
type JsonLibre = Record<string, unknown>

/** Les options de `navigator.credentials.get()` pour entrer, sans compte ni nom : l'appareil propose ses clés. */
export async function demandeUnDefiDeConnexion(signal?: AbortSignal): Promise<PublicKeyCredentialRequestOptionsJSON> {
  const { options } = await lit(client.POST('/api/v1/passkey-challenges', { signal }))
  return options as unknown as PublicKeyCredentialRequestOptionsJSON
}

export const ouvreUneSessionParCle = (preuve: AuthenticationResponseJSON) =>
  lit(client.POST('/api/v1/sessions', { body: { method: 'passkey', credential: preuve as unknown as JsonLibre } }))

/** Les options de `navigator.credentials.create()` ; l'API exige une preuve de moins de 5 minutes, que la connexion vient de poser. */
export async function demandeUnDefiDEnregistrement(signal?: AbortSignal): Promise<PublicKeyCredentialCreationOptionsJSON> {
  const { options } = await lit(client.POST('/api/v1/me/passkey-challenges', { body: { purpose: 'registration' }, signal }))
  return options as unknown as PublicKeyCredentialCreationOptionsJSON
}

export interface CleAEnregistrer {
  cle: CleIdempotence
  nouvelle: RegistrationResponseJSON
}

/** Sans nom : l'API nomme la clé « Clé du JJ/MM/AAAA ». La même clé d'idempotence à chaque reprise : une clé n'est écrite qu'une fois. */
export const enregistreUneCle = ({ cle, nouvelle }: CleAEnregistrer) =>
  lit(client.POST('/api/v1/me/passkeys', { body: { credential: nouvelle as unknown as JsonLibre }, params: { header: { 'Idempotency-Key': cle } } }))

export const useEnregistrementDeCle = () => useMutation(optionsEcriture(enregistreUneCle))

/** Une clé de la personne, telle que « Mon compte » la montre : jamais sa clé publique ni son identifiant chez le navigateur. */
export type Empreinte = components['schemas']['CleDeLaPersonne']

/** Dix clés au plus par personne : une page les rend toutes (`next_cursor` est toujours vide). */
export const MAXIMUM_D_EMPREINTES = 10

export const empreintesOptions = queryOptions({
  queryKey: ['empreintes'],
  queryFn: async ({ signal }) => (await lit(client.GET('/api/v1/me/passkeys', { signal }))).items,
})

export const useEmpreintes = () => useSuspenseQuery(empreintesOptions)

interface Renommage {
  cle: CleIdempotence
  id: string
  nom: string
}

const renommeUneCle = ({ cle, id, nom }: Renommage) =>
  lit(client.PATCH('/api/v1/me/passkeys/{id}', { body: { name: nom }, params: { path: { id }, header: { 'Idempotency-Key': cle } } }))

export const useRenommageDeCle = () => useMutation(optionsEcriture(renommeUneCle))

/** Exige une preuve récente ; ferme les sessions que la clé a ouvertes, celle de cette page comprise. Sans idempotence : retirer deux fois rend `404`. */
const retireUneCle = (id: string) => litVide(client.DELETE('/api/v1/me/passkeys/{id}', { params: { path: { id } } }))

export const useRetraitDeCle = () => useMutation({ mutationFn: retireUneCle })
