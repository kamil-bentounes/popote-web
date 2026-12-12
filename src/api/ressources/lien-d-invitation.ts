import { queryOptions, useMutation } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import type { components } from '../schema'
import type { paths as RenouvellementPaths } from '../renouvellement-schema'
import { lit } from '../appel'
import { ErreurApi } from '../erreurs'
import { client } from '../client'

/*
 * Le lien d'invitation (spec « Entrer », § 4.7). Trois routes publiques, sans clé d'idempotence (le contrat n'en demande pas) : une écriture
 * n'est jamais rejouée toute seule, c'est la personne qui recommence. Le jeton part toujours dans le corps, jamais dans une adresse : ni la
 * clé de requête, ni l'adresse de la page ne le portent.
 */

export type InvitationInspectee = components['schemas']['InvitationInspectee']

/**
 * Ce que dit le lien à l'ouverture. Valable, il emporte SON jeton : un second onglet ouvert sur le même lien garde le sien, et apprend
 * de l'API (`410`) que le premier l'a déjà utilisé. Le code du lien copié est demandé dès l'ouverture : sa demande en est l'identifiant.
 */
export type VerdictDuLien =
  | { issue: 'morte' }
  | { issue: 'echue'; jeton: string; hote: string }
  | { issue: 'valable'; jeton: string; invitation: InvitationInspectee; codeRequestId?: string }

/** `404` (inconnu) et `410` (échu, utilisé, annulé) : le lien ne mène plus au foyer. */
export const lienMort = (erreur: unknown) => erreur instanceof ErreurApi && (erreur.status === 404 || erreur.status === 410)

/**
 * Le prénom de l'hôte d'un lien échu (`410 invitation_expiree`) : lui peut en renvoyer un. Sans prénom (l'hôte est parti, ou le lien
 * est échu depuis plus de sept jours), personne ne recevrait la demande : `undefined`, et le lien est mort.
 */
export const hoteDuLienEchu = (erreur: unknown) =>
  erreur instanceof ErreurApi && erreur.status === 410 && erreur.code === 'invitation_expiree' ? erreur.hostFirstName : undefined

export const inspecteLeLien = (token: string) => lit(client.POST('/api/v1/invitations/inspections', { body: { token } }))

export const demandeLeCodeDuLien = (token: string) => lit(client.POST('/api/v1/invitations/codes', { body: { token } }))

export interface Acceptation {
  token: string
  /** Le prénom corrigé ; absent, l'API garde celui de l'invitation. */
  firstName?: string
  codeRequestId?: string
  code?: string
}

export const accepteLInvitation = ({ token, firstName, codeRequestId, code }: Acceptation) =>
  lit(
    client.POST('/api/v1/invitations/acceptances', {
      body: { token, ...(firstName === undefined ? {} : { first_name: firstName }), ...(code === undefined ? {} : { code_request_id: codeRequestId, code }) },
    }),
  )

/**
 * La demande d'un nouveau lien (R1) n'est pas encore dans le contrat épinglé : ses types viennent de `renouvellement-schema.d.ts`, et ce
 * transtypage disparaît au `contrat:sync` qui l'apporte. L'API rend la même `202` pour tout jeton : elle ne dit pas si le lien existe.
 */
const renouvellementClient = client as unknown as Client<RenouvellementPaths>

const demandeUnNouveauLien = (token: string) => lit(renouvellementClient.POST('/api/v1/invitations/renewal-requests', { body: { token } }))

export const useAcceptation = () => useMutation({ mutationFn: accepteLInvitation })
export const useDemandeDeCodeDuLien = () => useMutation({ mutationFn: demandeLeCodeDuLien })
export const useDemandeDeNouveauLien = () => useMutation({ mutationFn: demandeUnNouveauLien })

/** La clé du verdict : SANS le jeton (une clé se lit dans les outils du navigateur). Une seule à la fois, celle du dernier lien ouvert. */
export const CLE_DU_VERDICT = ['invitation'] as const

/**
 * Le verdict du lien : la route efface cette clé quand un autre lien s'ouvre dans la page. Lu une fois par lien
 * (`staleTime` infini) : l'ouverture est relevée par l'API, et la demande de code envoie un mail. Pour la même raison, aucune reprise.
 */
export const verdictDuLienOptions = (jeton: string) =>
  queryOptions({
    queryKey: CLE_DU_VERDICT,
    queryFn: async (): Promise<VerdictDuLien> => {
      try {
        const invitation = await inspecteLeLien(jeton)
        if (!invitation.needs_mail_code) return { issue: 'valable', jeton, invitation }
        const { code_request_id } = await demandeLeCodeDuLien(jeton)
        return { issue: 'valable', jeton, invitation, codeRequestId: code_request_id }
      } catch (erreur) {
        const hote = hoteDuLienEchu(erreur)
        if (hote !== undefined) return { issue: 'echue', jeton, hote }
        if (lienMort(erreur)) return { issue: 'morte' }
        throw erreur
      }
    },
    staleTime: Infinity,
    retry: false,
  })
