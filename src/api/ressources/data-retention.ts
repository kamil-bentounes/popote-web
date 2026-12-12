import { queryOptions } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import type { components } from '../schema'

/*
 * Ce que Popote garde (popote-api #534) : route ABSENTE DU CONTRAT ÉPINGLÉ au moment d'écrire l'écran, encore en demande de fusion. Sa forme
 * est recopiée de ce contrat et passe par le vrai client : au `contrat:sync` qui l'apporte, `MissingPaths` s'efface au profit de `paths`.
 * D'ici là, `routes-protegees.ts` ne la connaît pas : une `401` ne mène pas à « Session expirée ».
 */

export type RetainedThing =
  | 'meals_and_settings'
  | 'goals_and_history'
  | 'facts_and_habits'
  | 'popote_thread'
  | 'words_to_popote'
  | 'usage_counter'
  | 'bug_report_images'
  | 'closed_bug_report_texts'
  | 'household_data'
  | 'bank_operations'
  | 'photos_read'
  | 'capture_photos'
  | 'signed_in_device'
  | 'sent_notifications'
  | 'abandoned_notifications'
  | 'model_call_log'
  | 'account_after_departure'
  | 'forgotten_snapshot'

/** Une chose gardée, en codes : l'écran en fait des phrases, sans y ajouter aucune durée. */
export interface RetentionItem {
  thing: RetainedThing
  /** `value` : le nombre de jours ou de mois, `null` pour une durée sans nombre. */
  duration: {
    unit: 'until_account_deletion' | 'while_household_exists' | 'days' | 'months' | 'until_read_end' | 'until_closed_plus_days'
    value: number | null
  }
  /** `stays_with_household` : reste à l'autre ; le dernier membre emporte le foyer. */
  on_account_deletion: 'erased_now' | 'anonymised' | 'stays_with_household' | 'not_applicable'
  /** Après l'effacement, la sortie des sauvegardes chiffrées ; `null` : jamais dedans. */
  in_backups_days: number | null
}

type Fail = { content: { 'application/problem+json': components['schemas']['ProblemDetails'] } }

interface MissingPaths {
  '/api/v1/me/data-retention': { get: { responses: { 200: { content: { 'application/json': { items: RetentionItem[] } } }; 401: Fail; 422: Fail } } }
}

const api = client as unknown as Client<MissingPaths>

/** Le registre de conservation : le même pour tous, avec ou sans foyer. */
export const dataRetentionOptions = queryOptions({
  queryKey: ['conservation'],
  queryFn: ({ signal }) => lit(api.GET('/api/v1/me/data-retention', { signal })),
})
