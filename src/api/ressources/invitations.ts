import { queryOptions, useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { lit, litVide } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import { optionsEcriture, reessaie } from '../reprises'
import type { components } from '../schema'

/*
 * Les invitations du foyer (spec « Entrer », § 4.5). L'API rend celles qui attendent ou ont échu depuis moins de sept jours, et les acceptées
 * depuis moins de trente, la plus récente d'abord : un foyer de deux places n'en a jamais plus d'une page.
 */

export type Invitation = components['schemas']['InvitationDuFoyer']
export type InvitationDemandee = components['schemas']['InvitationDemandee']

/** La page la plus grande que l'API rend. */
const PAR_PAGE = 100

/** Le suivi se relit toutes les 30 s (spec « Entrer », § 4.5) ; jamais quand l'écran est caché (`refetchIntervalInBackground`, faux par défaut). */
const RELEVE_MS = 30_000

export const invitationsOptions = queryOptions({
  queryKey: ['invitations'],
  queryFn: async ({ signal }) => (await lit(client.GET('/api/v1/me/invitations', { params: { query: { limit: PAR_PAGE } }, signal }))).items,
  refetchInterval: RELEVE_MS,
})

export const useInvitations = () => useSuspenseQuery(invitationsOptions)

export interface InvitationAEnvoyer {
  cle: CleIdempotence
  demande: InvitationDemandee
}

/** La même clé à chaque reprise : une seule invitation, un seul mail. Un rejeu rend l'invitation sans prénom ni adresse. */
const invite = ({ cle, demande }: InvitationAEnvoyer) =>
  lit(client.POST('/api/v1/me/invitations', { body: demande, params: { header: { 'Idempotency-Key': cle } } }))

export const useInvitation = () => useMutation(optionsEcriture(invite))

export interface GesteSurInvitation {
  cle: CleIdempotence
  id: string
}

/** Un nouveau mail et un nouveau lien ; l'ancien lien meurt. Trois renvois au plus, dix minutes d'écart. */
const renvoie = ({ cle, id }: GesteSurInvitation) =>
  lit(client.POST('/api/v1/me/invitations/{id}/deliveries', { params: { path: { id }, header: { 'Idempotency-Key': cle } } }))

export const useRenvoi = () => useMutation(optionsEcriture(renvoie))

/** Le lien de secours, rendu une seule fois (un rejeu rend `link: null`) : il remplace celui du mail, l'invitée devra taper un code. */
const donneLeLien = ({ cle, id }: GesteSurInvitation) =>
  lit(client.POST('/api/v1/me/invitations/{id}/links', { params: { path: { id }, header: { 'Idempotency-Key': cle } } }))

export const useLienDeSecours = () => useMutation(optionsEcriture(donneLeLien))

/** Retirer une invitation : sans clé, l'effet est le même à chaque essai (`204` pour une déjà retirée). */
const retire = (id: string) => litVide(client.DELETE('/api/v1/me/invitations/{id}', { params: { path: { id } } }))

export const useRetraitDInvitation = () => useMutation({ mutationFn: retire, retry: reessaie })
