import { queryOptions } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import type { components } from '../schema'

/*
 * « À propos » (popote-api #534) : route ABSENTE DU CONTRAT ÉPINGLÉ au moment d'écrire l'écran, encore en demande de fusion. Sa forme est
 * recopiée de ce contrat et passe par le vrai client : au `contrat:sync` qui l'apporte, `MissingPaths` s'efface au profit de `paths`.
 * D'ici là, `routes-protegees.ts` ne la connaît pas : une `401` ne mène pas à « Session expirée ».
 */

/** Une nouveauté : une phrase, écrite par l'équipe et rendue comme du texte. */
export interface News {
  id: string
  /** `AAAA-MM-JJ`. */
  date: string
  text: string
}

type Fail = { content: { 'application/problem+json': components['schemas']['ProblemDetails'] } }

interface MissingPaths {
  // `api_version` : la version de l'API, pas celle de l'appli, que l'écran ne montre pas.
  '/api/v1/about': { get: { responses: { 200: { content: { 'application/json': { api_version: string; news: News[] } } }; 401: Fail; 422: Fail } } }
}

const api = client as unknown as Client<MissingPaths>

/** Les trois dernières nouveautés au plus, la plus récente d'abord. */
export const aboutOptions = queryOptions({
  queryKey: ['a-propos'],
  queryFn: ({ signal }) => lit(api.GET('/api/v1/about', { signal })),
})
