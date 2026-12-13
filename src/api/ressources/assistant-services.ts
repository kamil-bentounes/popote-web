import { queryOptions } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import type { components } from '../schema'

/*
 * Les services où partent les données de Popote (popote-api #552) : route ABSENTE DU CONTRAT ÉPINGLÉ au moment d'écrire l'écran, encore en
 * demande de fusion. Sa forme est recopiée de ce contrat et passe par le vrai client : au `contrat:sync` qui l'apporte, `MissingPaths`
 * s'efface au profit de `paths`. D'ici là, `routes-protegees.ts` ne la connaît pas : une `401` n'y mène pas à « Session expirée ».
 */

/** Un fournisseur de modèle ouvert ; ses champs sont des phrases de l'API, écrites par le propriétaire : du texte, jamais du HTML. */
export interface DataService {
  name: string
  /** Où il tourne. */
  location: string
  /** Ce qu'il garde des données, ou en fait. */
  kept: string
  may_train: boolean
  human_review: boolean
  /** Les tâches de Popote qui peuvent lui envoyer des données. */
  used_for: string[]
}

type Problem = components['schemas']['ProblemDetails']
type Fail = { content: { 'application/problem+json': Problem } }

interface MissingPaths {
  '/api/v1/assistant/services': {
    get: { responses: { 200: { content: { 'application/json': { services: DataService[] } } }; 401: Fail; 403: Fail } }
  }
}

const api = client as unknown as Client<MissingPaths>

export const dataServicesOptions = queryOptions({
  queryKey: ['popote', 'services'],
  queryFn: ({ signal }) => lit(api.GET('/api/v1/assistant/services', { signal })),
  select: ({ services }) => services,
})
