import { queryOptions, useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import { optionsEcriture } from '../reprises'
import type { components } from '../schema'

/*
 * Les invitations du foyer (spec « Entrer », § 4.5). L'API rend celles qui attendent ou ont échu depuis moins de sept jours, et les acceptées
 * depuis moins de trente, la plus récente d'abord : un foyer de deux places n'en a jamais plus d'une page.
 */

export type Invitation = components['schemas']['InvitationDuFoyer']
export type InvitationDemandee = components['schemas']['InvitationDemandee']

/** La page la plus grande que l'API rend. */
const PAR_PAGE = 100

export const invitationsOptions = queryOptions({
  queryKey: ['invitations'],
  queryFn: async ({ signal }) => (await lit(client.GET('/api/v1/me/invitations', { params: { query: { limit: PAR_PAGE } }, signal }))).items,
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
