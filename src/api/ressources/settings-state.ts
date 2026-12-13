import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { useEffect } from 'react'
import { lit } from '../appel'
import { client } from '../client'
import type { components } from '../schema'

/*
 * L'état des réglages (R1, popote-api `feat/etat-des-reglages`) : route ABSENTE DU CONTRAT ÉPINGLÉ, encore en demande de fusion. Sa
 * forme est recopiée de ce contrat et passe par le vrai client : au `contrat:sync` qui l'apporte, `MissingPaths` s'efface au profit de
 * `paths` et le type dira ce qui a changé. D'ici là, `routes-protegees.ts` ne la connaît pas.
 */

export type CardName = 'goals' | 'notifications' | 'kitchen' | 'household' | 'popote' | 'help'

export interface SettingsCards {
  /** Les dernières valeurs enregistrées, celles en attente comprises ; nulle sans foyer. */
  goals: { state: 'set' | 'to_set'; energy_kcal: number | null; protein_g: number | null; pending: { effective_from: string } | null } | null
  notifications: { state: 'this_device' | 'other_device' | 'off'; devices_activated: number }
  /** Les codes des appareils du foyer ; le complément tel que le foyer l'a écrit : une donnée, jamais du HTML. */
  kitchen: { state: 'set' | 'to_set'; appliances: string[]; supplement: { name: string } | null } | null
  household: { state: 'two' | 'alone' } | null
  /** Nulle tant que la limite de Popote n'existe pas (R7). */
  popote: { state: 'ok' | 'warn' | 'full'; remaining_pct: number; blocking: 'day' | 'month' | 'global' | 'off' | null } | null
  help: { open_reports: number; fixed_unseen: number }
}

/** Ce que l'écran en lit : la route rend aussi la personne et son foyer, que l'en-tête des réglages lit encore dans `/household`. */
export interface SettingsState {
  cards: SettingsCards
  /** Les cartes au point jaune (« À régler ») et au point vert (un bug réparé pas encore vu). */
  dots: { to_set: CardName[]; green: CardName[] }
}

type Problem = components['schemas']['ProblemDetails']
type Fail = { content: { 'application/problem+json': Problem } }

interface MissingPaths {
  '/api/v1/me/settings': { get: { responses: { 200: { content: { 'application/json': SettingsState } }; 401: Fail; 404: Fail; 422: Fail } } }
}

const api = client as unknown as Client<MissingPaths>

/**
 * Relue à chaque arrivée sur les réglages et oubliée dès qu'on les quitte (`gcTime: 0`) : une écriture faite ailleurs change une carte,
 * et la ligne lue avant ne doit pas se montrer le temps de la relecture (§ 4 : « 2 400 kcal » seule alors qu'un changement attend
 * passerait pour un échec).
 */
export const settingsStateOptions = queryOptions({
  queryKey: ['reglages', 'etat'],
  queryFn: ({ signal }) => lit(api.GET('/api/v1/me/settings', { signal })),
  gcTime: 0,
})

/**
 * L'état des cartes, tant qu'elles sont à l'écran ; indéfini tant qu'il n'est pas lu, ou s'il est illisible. Toute écriture réussie
 * pendant ce temps le relit : le sujet ouvert à côté de la colonne des cartes change la sienne (objectifs, cuisine, notifications,
 * foyer, signalements), sans que chaque écriture ait à le savoir.
 */
export function useSettingsState(): SettingsState | undefined {
  const queryClient = useQueryClient()
  useEffect(
    () =>
      queryClient.getMutationCache().subscribe((event) => {
        if (event.type === 'updated' && event.action.type === 'success') void queryClient.invalidateQueries({ queryKey: settingsStateOptions.queryKey })
      }),
    [queryClient],
  )
  return useQuery(settingsStateOptions).data
}
