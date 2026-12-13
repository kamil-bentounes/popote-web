import { useMutation } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import { ErreurApi, TropDeDemandes } from '../erreurs'
import type { CleIdempotence } from '../idempotence'
import { optionsEcriture } from '../reprises'
import type { components } from '../schema'

/*
 * Les signalements de bugs (spec « Foyer et réglages », § 10.1) : routes ABSENTES DU CONTRAT ÉPINGLÉ, en demande de fusion côté
 * popote-api (`feat/signalements-*`). Leurs formes sont recopiées de ce contrat et passent par le vrai client : au `contrat:sync` qui les
 * apporte, `MissingPaths` s'efface au profit de `paths`. D'ici là, `routes-protegees.ts` ne les connaît pas : une `401` sur l'une d'elles
 * ne mène pas à « Session expirée ».
 */

/** Ce qui part : le texte de la personne, l'écran (son code), la version du front et les numéros des dernières erreurs. Rien d'autre. */
export interface BugReportRequest {
  /** Choisi par l'écran : rejoué avec le même contenu, il ne crée rien. */
  id: string
  text: string
  screen: string
  app_version: string
  error_refs: string[]
}

export type BugReportState = 'received' | 'seen' | 'fixed' | 'closed'

/** Une ligne de « Mes signalements ». `text_start` : les 80 premiers caractères, nul une fois le texte effacé. */
export interface BugReportLine {
  id: string
  text_start: string | null
  state: BugReportState
  created_at: string
  state_at: string
  fixed_unseen: boolean
}

interface HelpCardPatch {
  cards: { help: { open_reports: number; fixed_unseen: number } }
}

interface BugReportSent {
  outcome: 'done' | 'already_done'
  report: BugReportLine
  patch: HelpCardPatch
}

type Fail = { content: { 'application/problem+json': components['schemas']['ProblemDetails'] } }
type Fails = { 400: Fail; 401: Fail; 403: Fail; 404: Fail; 409: Fail; 413: Fail; 415: Fail; 422: Fail; 429: Fail }

interface MissingPaths {
  '/api/v1/me/bug-reports': {
    post: {
      parameters: { header: { 'Idempotency-Key': string } }
      requestBody: { content: { 'application/json': BugReportRequest } }
      responses: { 200: { content: { 'application/json': BugReportSent } }; 201: { content: { 'application/json': BugReportSent } } } & Fails
    }
  }
  '/api/v1/me/bug-reports/{id}/image': {
    put: {
      parameters: { path: { id: string } }
      requestBody: { content: { 'image/jpeg': Blob; 'image/png': Blob } }
      responses: { 200: { content: { 'application/json': { outcome: 'already_done' } } }; 201: { content: { 'application/json': { outcome: 'done' } } } } & Fails
    }
  }
}

const api = client as unknown as Client<MissingPaths>

export interface ChosenImage {
  file: File
  /** Le type lu dans le contenu du fichier : c'est lui que l'envoi annonce. */
  type: 'image/jpeg' | 'image/png'
}

export interface SendReportVariables {
  cle: CleIdempotence
  report: BugReportRequest
  image: ChosenImage | null
}

export interface SendReportResult {
  report: BugReportLine
  /** Le signalement est parti, l'image non : le serveur l'a refusée (trop lourde, illisible…), et la renvoyer ne changerait rien. */
  imageRefused: ErreurApi | null
}

// Ce que l'API refuse d'une image pour de bon : la reprendre ne la ferait pas passer. Une limite (`429`) ou une panne, elle, se rejoue.
const refusedForGood = (error: unknown): error is ErreurApi =>
  error instanceof ErreurApi && !(error instanceof TropDeDemandes) && error.status >= 400 && error.status < 500

/**
 * Le signalement, puis son image : deux requêtes, dont chacune se rejoue sans doublon (le signalement par son `id` et sa clé, l'image par
 * l'empreinte de ses octets). Une reprise, ou un nouvel « Envoyer » après un échec, rejoue donc les deux avec les MÊMES variables : un
 * signalement déjà reçu répond `already_done`, et seule l'image qui manque part.
 */
async function sendReport({ cle, report, image }: SendReportVariables): Promise<SendReportResult> {
  const sent = await lit(api.POST('/api/v1/me/bug-reports', { params: { header: { 'Idempotency-Key': cle } }, body: report }))
  if (image === null) return { report: sent.report, imageRefused: null }
  try {
    await lit(
      api.PUT('/api/v1/me/bug-reports/{id}/image', {
        params: { path: { id: report.id } },
        body: image.file,
        // L'image part telle quelle, en corps brut : ni JSON ni formulaire.
        bodySerializer: (file: Blob) => file,
        headers: { 'Content-Type': image.type },
      }),
    )
    return { report: sent.report, imageRefused: null }
  } catch (error) {
    if (refusedForGood(error)) return { report: sent.report, imageRefused: error }
    throw error
  }
}

export const useSendReport = () => useMutation(optionsEcriture(sendReport))
