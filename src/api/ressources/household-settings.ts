import { queryOptions } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'
import type { Foyer, MembreDuFoyer } from './foyer'

/** La place de couleur d'un membre, de 1 à 6 (`memberTone`). */
export type ColorSlot = components['schemas']['MemberColor']['color_slot']
/** Le foyer lu par les réglages : son nom choisi (`custom_name`, nul tant qu'aucun ne l'est), sa version et la couleur de chacun. */
export type Household = Foyer
export type HouseholdMember = MembreDuFoyer

/** Sous la clé du foyer : un renommage ou une couleur qui invalide `['foyer']` rafraîchit aussi l'en-tête des réglages. */
export const householdOptions = queryOptions({
  queryKey: ['foyer', 'reglages'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/household', { signal })),
})

export interface RenameVariables {
  customName: string | null
  /** La version lue avec le nom : l'API refuse (`412`) si l'autre l'a changé entre-temps. */
  nameVersion: number
  cle: CleIdempotence
  /** Retire un renommage qui attend le réseau : rejoué au retour du réseau, il ne part plus. */
  signal: AbortSignal
}

export const patchHouseholdName = ({ customName, nameVersion, cle, signal }: RenameVariables) =>
  lit(
    client.PATCH('/api/v1/household', {
      params: { header: { 'Idempotency-Key': cle } },
      // L'API l'exige (`412`, `428`), mais le contrat ne le déclare pas sur cette opération.
      headers: { 'If-Match': `"v${nameVersion}"` },
      body: { custom_name: customName },
      signal,
    }),
  )

export interface ColorVariables {
  memberId: string
  colorSlot: ColorSlot
  /** La couleur du membre que l'écran a lue : si elle a changé depuis, l'API n'écrit rien (`409 couleur_changee`). */
  expectedColorSlot: ColorSlot
  cle: CleIdempotence
}

export const putMemberColor = ({ memberId, colorSlot, expectedColorSlot, cle }: ColorVariables) =>
  lit(
    client.PUT('/api/v1/household/members/{member_id}/color', {
      params: { path: { member_id: memberId }, header: { 'Idempotency-Key': cle } },
      body: { color_slot: colorSlot, expected_color_slot: expectedColorSlot },
    }),
  )
