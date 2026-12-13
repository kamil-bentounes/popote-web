import { queryOptions } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'
import type { Foyer, MembreDuFoyer } from './foyer'

/*
 * Le nom du foyer et la couleur de chacun (popote-api #715, branche `feat/foyer-routes`) : routes et champs ABSENTS DU CONTRAT ÉPINGLÉ au
 * moment d'écrire l'écran, encore en demande de fusion. Leurs formes sont recopiées de l'OpenAPI de cette branche et passent par le vrai
 * client : au `contrat:sync` qui les apporte, `MissingPaths` s'efface au profit de `paths` et le type dira ce qui a changé.
 */

export type ColorSlot = 1 | 2 | 3 | 4 | 5 | 6

export interface MemberColor {
  member_id: string
  color_slot: ColorSlot
}

export type HouseholdMember = MembreDuFoyer & { color_slot: ColorSlot }

export type Household = Omit<Foyer, 'members'> & {
  /** Le nom choisi par un membre, tel qu'il l'a écrit ; nul tant qu'aucun n'est choisi. */
  custom_name: string | null
  /** À renvoyer dans `If-Match: "v<name_version>"` pour changer le nom. */
  name_version: number
  members: HouseholdMember[]
}

interface HouseholdName {
  custom_name: string | null
  name_version: number
}

type Problem = components['schemas']['ProblemDetails']
type Json<T> = { content: { 'application/json': T } }
type Fail = { content: { 'application/problem+json': Problem } }
// Le `412` porte le nom courant (`current`), le `409 couleur_prise` la grille (`colors`) : `ErreurApi` ne garde pas ces extensions, l'écran
// relit le foyer.
type Fails = { 400: Fail; 401: Fail; 403: Fail; 404: Fail; 409: Fail; 412: Fail; 422: Fail; 428: Fail }
// `patch` porte la carte des réglages à jour, que l'écran ne lit pas : il relit le foyer.
type SettingsPatch = { patch: unknown }

interface MissingPaths {
  '/api/v1/household': {
    get: { responses: { 200: Json<Household> } & Fails }
    patch: {
      parameters: { header: { 'Idempotency-Key': string; 'If-Match': string } }
      requestBody: Json<{ custom_name: string | null }>
      responses: { 200: Json<HouseholdName & SettingsPatch> } & Fails
    }
  }
  '/api/v1/household/members/{member_id}/color': {
    put: {
      parameters: { path: { member_id: string }; header: { 'Idempotency-Key': string } }
      requestBody: Json<{ color_slot: ColorSlot }>
      responses: { 200: Json<{ colors: MemberColor[] } & SettingsPatch> } & Fails
    }
  }
}

const api = client as unknown as Client<MissingPaths>

/** Sous la clé du foyer : un renommage ou une couleur qui invalide `['foyer']` rafraîchit aussi l'en-tête des réglages. */
export const householdOptions = queryOptions({
  queryKey: ['foyer', 'reglages'],
  queryFn: ({ signal }) => lit(api.GET('/api/v1/household', { signal })),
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
    api.PATCH('/api/v1/household', {
      params: { header: { 'Idempotency-Key': cle, 'If-Match': `"v${nameVersion}"` } },
      body: { custom_name: customName },
      signal,
    }),
  )

export interface ColorVariables {
  memberId: string
  colorSlot: ColorSlot
  cle: CleIdempotence
}

export const putMemberColor = ({ memberId, colorSlot, cle }: ColorVariables) =>
  lit(
    api.PUT('/api/v1/household/members/{member_id}/color', {
      params: { path: { member_id: memberId }, header: { 'Idempotency-Key': cle } },
      body: { color_slot: colorSlot },
    }),
  )
