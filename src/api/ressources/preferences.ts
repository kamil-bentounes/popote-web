import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import { optionsEcriture } from '../reprises'
import type { components } from '../schema'

/*
 * Les préférences de la personne et de cet appareil (popote-api #444) : routes ABSENTES DU CONTRAT ÉPINGLÉ au moment d'écrire l'écran,
 * encore en demande de fusion. Leurs formes sont recopiées de ce contrat et passent par le vrai client : au `contrat:sync` qui les apporte,
 * `MissingPaths` s'efface au profit de `paths`. D'ici là, `routes-protegees.ts` ne les connaît pas : une `401` sur l'une d'elles ne mène
 * pas à « Session expirée ».
 */

export interface Preferences {
  /** Les siennes, sur tous ses appareils. */
  person: { speak_replies: boolean }
  /** Celles de la session qui lit. */
  device: { hands_free: boolean }
}

type Fail = { content: { 'application/problem+json': components['schemas']['ProblemDetails'] } }
type Fails = { 400: Fail; 401: Fail; 403: Fail; 404: Fail; 409: Fail; 422: Fail }

interface MissingPaths {
  '/api/v1/me/preferences': { get: { responses: { 200: { content: { 'application/json': Preferences } } } & Fails } }
  '/api/v1/me/preferences/{key}': {
    put: {
      parameters: { path: { key: 'speak_replies' }; header: { 'Idempotency-Key': string } }
      requestBody: { content: { 'application/json': { enabled: boolean } } }
      // `patch`, le morceau des cartes des réglages à remplacer : aucune carte ne montre une préférence.
      responses: { 200: { content: { 'application/json': { key: string; enabled: boolean; patch: unknown } } } } & Fails
    }
  }
}

const api = client as unknown as Client<MissingPaths>

export const preferencesOptions = queryOptions({
  queryKey: ['moi', 'preferences'],
  queryFn: ({ signal }) => lit(api.GET('/api/v1/me/preferences', { signal })),
})

export interface SpeakRepliesVariables {
  enabled: boolean
  cle: CleIdempotence
  /** « Annuler » : l'écriture en cours est abandonnée (elle a pu passer : l'écran relit les préférences). */
  signal: AbortSignal
}

/** « Popote parle » : la valeur écrite par l'API remplace celle de l'écran, sans relire. */
export function useSpeakRepliesWrite() {
  const queryClient = useQueryClient()
  return useMutation({
    ...optionsEcriture(({ enabled, cle, signal }: SpeakRepliesVariables) =>
      lit(api.PUT('/api/v1/me/preferences/{key}', { params: { path: { key: 'speak_replies' }, header: { 'Idempotency-Key': cle } }, body: { enabled }, signal })),
    ),
    onSuccess: ({ enabled }) =>
      queryClient.setQueryData(preferencesOptions.queryKey, (read) => (read === undefined ? read : { ...read, person: { ...read.person, speak_replies: enabled } })),
  })
}
