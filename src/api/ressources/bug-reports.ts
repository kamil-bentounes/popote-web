import { infiniteQueryOptions, queryOptions, useMutation, useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import { ErreurApi, estRefus, TropDeDemandes } from '../erreurs'
import type { CleIdempotence } from '../idempotence'
import { optionsEcriture } from '../reprises'
import type { components } from '../schema'

// Les signalements de bugs (spec « Foyer et réglages », § 10.1 et § 10.2).

type Schemas = components['schemas']

/** Ce qui part : le texte de la personne, l'écran (son code), la version du front et les numéros des dernières erreurs. Rien d'autre. */
export type BugReportRequest = Required<Schemas['SignalementDemande']>
/** Une ligne de « Mes signalements ». `text_start` : les 80 premiers caractères, nul une fois le texte effacé. */
export type BugReportLine = Schemas['LigneDeSignalement']
type BugReportPage = Schemas['Page_LigneDeSignalement_']
/** Ce qui a été envoyé, l'appareil copié de la session qui a signalé, et les mots du plus ancien au plus récent. */
export type BugReport = Schemas['Signalement']
type WordRequest = Schemas['MotDemande']

const PAGE_SIZE = 20
const REPORTS = ['moi', 'signalements'] as const

/** « Mes signalements », le plus récent d'abord, page par page. */
export const bugReportsOptions = infiniteQueryOptions({
  queryKey: REPORTS,
  queryFn: ({ pageParam, signal }) =>
    lit(
      client.GET('/api/v1/me/bug-reports', {
        params: { query: pageParam === null ? { limit: PAGE_SIZE } : { limit: PAGE_SIZE, cursor: pageParam } },
        signal,
      }),
    ),
  initialPageParam: null as string | null,
  getNextPageParam: (page) => page.next_cursor,
})

export const bugReportOptions = (id: string) =>
  queryOptions({
    queryKey: [...REPORTS, id],
    queryFn: ({ signal }) => lit(client.GET('/api/v1/me/bug-reports/{id}', { params: { path: { id } }, signal })),
  })

/** L'image jointe à un signalement : une adresse pour `<img>`, lue avec la session de son auteur seul. */
export const bugReportImageUrl = (reportId: string) => `/api/v1/me/bug-reports/${encodeURIComponent(reportId)}/image`

const updateLines = (queryClient: QueryClient, update: (line: BugReportLine) => BugReportLine) =>
  queryClient.setQueryData<InfiniteData<BugReportPage, string | null>>(REPORTS, (data) =>
    data === undefined ? data : { ...data, pages: data.pages.map((page) => ({ ...page, items: page.items.map(update) })) },
  )

/**
 * Le point vert éteint (§ 10.2) : les signalements réparés sont dits vus, et la liste lue le reflète sans se relire. Une lecture partie
 * avant est annulée : sa réponse, antérieure, rallumerait le point. Sans clé : l'effet est le même rejoué.
 */
export function useMarkFixedSeen() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => lit(client.POST('/api/v1/me/bug-report-views')),
    onSuccess: async () => {
      await queryClient.cancelQueries({ queryKey: REPORTS, exact: true })
      updateLines(queryClient, (line) => (line.fixed_unseen ? { ...line, fixed_unseen: false } : line))
    },
  })
}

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
  const sent = await lit(client.POST('/api/v1/me/bug-reports', { params: { header: { 'Idempotency-Key': cle } }, body: report }))
  if (image === null) return { report: sent.report, imageRefused: null }
  try {
    await lit(
      client.PUT('/api/v1/me/bug-reports/{id}/image', {
        params: { path: { id: report.id } },
        // L'image part telle quelle, en corps brut : ni JSON ni formulaire. Le contrat type ce corps binaire (`format: binary`) en chaîne.
        body: image.file as unknown as string,
        bodySerializer: (file) => file,
        headers: { 'Content-Type': image.type },
      }),
    )
    return { report: sent.report, imageRefused: null }
  } catch (error) {
    if (refusedForGood(error)) return { report: sent.report, imageRefused: error }
    throw error
  }
}

/** Le signalement reçu entre dans « Mes signalements » : la liste se relit, l'API seule sait où il se range. */
export function useSendReport() {
  const queryClient = useQueryClient()
  return useMutation({ ...optionsEcriture(sendReport), onSuccess: () => queryClient.invalidateQueries({ queryKey: REPORTS, exact: true }) })
}

export interface AddWordVariables {
  cle: CleIdempotence
  word: WordRequest
}

/**
 * « Ajouter un mot » (§ 10.2), rejoué sans doublon par son identifiant et sa clé. Le mot rendu entre dans le détail lu ; un refus
 * (réparé ou fermé entre-temps) relit le détail, qui dit alors son état.
 */
export function useAddWord(reportId: string) {
  const queryClient = useQueryClient()
  const key = bugReportOptions(reportId).queryKey
  return useMutation({
    ...optionsEcriture(({ cle, word }: AddWordVariables) =>
      lit(client.POST('/api/v1/me/bug-reports/{id}/words', { params: { path: { id: reportId }, header: { 'Idempotency-Key': cle } }, body: word })),
    ),
    onSuccess: ({ message }) =>
      queryClient.setQueryData(key, (report) =>
        report === undefined || report.messages.some(({ id }) => id === message.id) ? report : { ...report, messages: [...report.messages, message] },
      ),
    onError: (error) => {
      if (estRefus(error, 409, 'signalement_clos')) void queryClient.invalidateQueries({ queryKey: key })
    },
  })
}
