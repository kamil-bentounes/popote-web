import { queryOptions } from '@tanstack/react-query'
import { erreurs as textes } from '../../textes/erreurs'
import { parisDay } from '../../week/days'
import { lit } from '../appel'
import type { components } from '../schema'
import { client, clientReveilGere, creeClient } from '../client'
import { depuisReponse, ErreurApi, ErreurReseau } from '../erreurs'
import type { CleIdempotence } from '../idempotence'
import { readServerSentEvents } from '../sse'

/* Popote, l'assistant (plan socle 0.5 IA, P5, P7, P8 et P9) : ses fils, un tour en flux, ses blocs, l'étiquette, la dictée, sa limite. */
type Schemas = components['schemas']
export type ThreadMessage = Schemas['ThreadMessage']
// Le contrat porte deux schémas nommés « Segment », de même forme : celui du fil est le seul que l'écran lit.
export type Segment = ThreadMessage['segments'][number]
export type Thread = Schemas['Thread']
export type ScreenId = Schemas['ScreenId']
export type TurnTarget = Schemas['TurnTarget']
export type TurnRequest = Schemas['TurnRequest']
export type TurnReply = Schemas['TurnReply']
export type GoAction = Schemas['GoAction']
export type AssistantLimit = Schemas['AssistantLimit']
/** La limite lue, avec le jour de Paris du serveur quand il l'a rendue : « aujourd'hui » et « demain » se comptent de lui. */
export type LimitReading = AssistantLimit & { serverDay: string }
/** Un bloc de Popote, l'un de ceux que l'API rend : récapitulatif d'un repas, fait retenu, charges dites, réglage, dépense ou avance. */
export type Block = NonNullable<Thread['last_block']>
/** « Valider », « Me rembourser plutôt » (une dépense ou une avance seulement), ou l'abandon du bloc. */
export type BlockAction = Schemas['BlockValidation']['action']
/** Ce que la validation a écrit : le bloc, et le repas ou l'avance notés. */
export type BlockValidated = Schemas['BlockValidated']
export type MealRecapBlock = Schemas['RecapBlock']
export type MealRecap = Schemas['MealRecap']
export type MealRecapLine = Schemas['RecapLine']
/** Un bouton d'une question de Popote, et la valeur qu'il pose. */
export type Choice = Schemas['Choice']
export type LineCorrection = Schemas['LineCorrection']
export type LabelReading = Schemas['LabelReading']
/** Ce qui ne va pas dans une réponse, au geste « Ce n'est pas ça » (plan IA, I14c). */
export type FeedbackCause = Schemas['FeedbackRequest']['cause']
/** Le tour d'une réponse de Popote : ce que vise un retour sur elle. */
export type AnsweredTurn = { threadId: string; turnId: string }

/** Qui attend la réponse : l'appli, sous l'écran de réveil, ou le mode vocal, qui dit lui-même le réveil de l'API (spec § 7). */
export type Asker = 'app' | 'voice'

type Api = typeof client

// Le tour arrive en flux : ce client rend la réponse dès ses en-têtes, et la lecture borne son silence (`SILENCE_MS`).
const streamingApi = creeClient({ enFlux: true })
const voiceApi = clientReveilGere
const voiceStreamingApi = creeClient({ enFlux: true, reveilGere: true })
const clientOf = (asker: Asker): Api => (asker === 'voice' ? voiceApi : client)

// L'API envoie un battement toutes les 15 s : deux de manqués, la connexion est morte.
const SILENCE_MS = 40_000

/**
 * Le fil du jour : le dernier fil de la personne s'il a servi aujourd'hui (jour de Paris du serveur), lu avec ses messages ; sinon aucun, et le
 * premier envoi en commence un (spec § 6 : le fil « montre la journée en cours »).
 */
export const todayThreadOptions = queryOptions({
  queryKey: ['popote', 'thread'],
  queryFn: ({ signal }) => readTodayThread(client, signal),
  staleTime: 0,
})

/** Le même fil, lu pour le mode vocal (`Asker`). */
export const voiceTodayThreadOptions = queryOptions({ ...todayThreadOptions, queryFn: ({ signal }) => readTodayThread(voiceApi, signal) })

async function readTodayThread(source: Api, signal: AbortSignal): Promise<Thread | null> {
  const listing = source.GET('/api/v1/threads', { params: { query: { limit: 1 } }, signal })
  const { items } = await lit(listing)
  const latest = items[0]
  if (latest === undefined || parisDay(latest.last_activity_at) !== serverDayOf((await listing).response)) return null
  return lit(source.GET('/api/v1/threads/{id}', { params: { path: { id: latest.id } }, signal }))
}

/**
 * Le jour de Paris du serveur quand il a répondu, d'après son en-tête `Date` : l'écran ne compte rien avec l'horloge de l'appareil
 * (spec Aujourd'hui, § 3), qui peut avancer d'un jour. Elle ne sert qu'à défaut de l'en-tête.
 */
function serverDayOf(response: Response): string {
  const sent = Date.parse(response.headers.get('Date') ?? '')
  return parisDay(new Date(Number.isNaN(sent) ? Date.now() : sent).toISOString())
}

async function readLimit(source: Api, signal: AbortSignal): Promise<LimitReading> {
  const reading = source.GET('/api/v1/assistant/limite', { signal })
  const limit = await lit(reading)
  return { ...limit, serverDay: serverDayOf((await reading).response) }
}

/** La limite de Popote pour le foyer (P9) : `rest`, elle ne répond plus jusqu'à `back_at`. */
export const assistantLimitOptions = queryOptions({
  queryKey: ['popote', 'limit'],
  queryFn: ({ signal }) => readLimit(client, signal),
  staleTime: 0,
})

/** La même limite, lue pour le mode vocal (`Asker`) : à son ouverture, elle réveille aussi l'API pendant que la personne parle. */
export const voiceAssistantLimitOptions = queryOptions({ ...assistantLimitOptions, queryFn: ({ signal }) => readLimit(voiceApi, signal) })

/** Commence un fil. La clé est gardée par l'appelant jusqu'à la réponse : rejouer la création n'ouvre pas un second fil. */
export function createThread(key: CleIdempotence, asker: Asker = 'app'): Promise<{ id: string }> {
  return lit(clientOf(asker).POST('/api/v1/threads', { params: { header: { 'Idempotency-Key': key } } }))
}

/**
 * La dictée (P8) : le son d'une phrase, en WAV (`voice/wav.ts`), rend le texte compris, à relire avant de l'envoyer comme message.
 * La clé rejoue la même dictée sans la refaire. Le son ne part que dans ce corps : rien ne le garde, ni ici ni côté serveur.
 */
export async function transcribe(audio: Blob, key: CleIdempotence, signal?: AbortSignal): Promise<string> {
  const { text } = await lit(
    voiceApi.POST('/api/v1/assistant/transcriptions', {
      params: { header: { 'Idempotency-Key': key } },
      // Le son part tel quel, en corps brut : le contrat type ce corps binaire en chaîne.
      body: audio as unknown as string,
      bodySerializer: (body) => body,
      headers: { 'Content-Type': 'audio/wav' },
      signal,
    }),
  )
  return text
}

/** Ce que le flux dit avant la réponse : son texte (`text`), ou que Popote se repose jusqu'à `backAt` (`rest`). */
export type TurnProgress = { kind: 'text'; segments: Segment[] } | { kind: 'rest'; backAt: string | null }

/** Le tour s'est clos sans réponse (`erreur` du flux) : `panne`, `delai`, ou `fil_perdu` (le fil n'existe plus). */
export class TurnInterrupted extends Error {
  override readonly name = 'TurnInterrupted'
  readonly issue: string

  constructor(issue: string) {
    super(`tour interrompu : ${issue}`)
    this.issue = issue
  }
}

/**
 * Joue un tour : `onProgress` reçoit le texte dès qu'il est écrit, la promesse rend la réponse (`fin`). Le même `turn_id` avec le même
 * corps reprend le tour sans doubler le message, ou rend la réponse gardée, en JSON. Lève `ErreurApi` (refus), `TurnInterrupted`,
 * ou `ErreurReseau` (coupure, flux muet, flux clos sans réponse).
 */
export async function sendTurn(
  threadId: string,
  turn: TurnRequest,
  onProgress: (progress: TurnProgress) => void,
  { signal, asker = 'app' }: { signal?: AbortSignal; asker?: Asker } = {},
): Promise<TurnReply> {
  const { data, error, response } = await (asker === 'voice' ? voiceStreamingApi : streamingApi).POST('/api/v1/threads/{id}/messages', {
    params: { path: { id: threadId } },
    body: turn,
    parseAs: 'stream',
    signal,
  })
  if (!response.ok) throw depuisReponse(response, error)
  if (!data) throw new ErreurApi({ status: response.status, title: textes.inattendu })
  if (mediaType(response) === 'application/json') return replyOf(await new Response(data).json())
  for await (const { event, data: payload } of readServerSentEvents(data, { idleMs: SILENCE_MS })) {
    if (event === 'texte') onProgress({ kind: 'text', segments: segmentsOf(field(parsed(payload), 'segments')) })
    else if (event === 'limite') onProgress({ kind: 'rest', backAt: instantOf(field(parsed(payload), 'back_at')) })
    else if (event === 'fin') return replyOf(parsed(payload))
    else if (event === 'erreur') throw new TurnInterrupted(String(field(parsed(payload), 'issue') ?? 'panne'))
  }
  throw new ErreurReseau('coupure', { cause: new Error('flux clos sans réponse') })
}

const mediaType = (response: Response) => (response.headers.get('Content-Type') ?? '').split(';')[0]?.trim().toLowerCase()

/*
 * Les données d'un événement ne passent pas par le client typé : elles sont relues champ par champ. Un texte n'est jamais que du
 * texte (`v`, rendu par React, jamais en HTML) ; un segment mal formé est écarté.
 */
function parsed(payload: string): unknown {
  try {
    return JSON.parse(payload)
  } catch (cause) {
    throw new ErreurApi({ status: 0, title: textes.inattendu }, { cause })
  }
}

const field = (value: unknown, name: string): unknown => (typeof value === 'object' && value !== null && name in value ? (value as Record<string, unknown>)[name] : undefined)

const instantOf = (value: unknown): string | null => (typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null)

function segmentsOf(value: unknown): Segment[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((segment: unknown) => {
    const t = field(segment, 't')
    const v = field(segment, 'v')
    return (t === 'txt' || t === 'gras') && typeof v === 'string' ? [{ t, v }] : []
  })
}

const REDUCED_REASONS: readonly NonNullable<TurnReply['reduced_reason']>[] = ['day', 'month', 'global', 'balance', 'removed', 'off', 'outage']

const reducedReasonOf = (value: unknown): TurnReply['reduced_reason'] => REDUCED_REASONS.find((reason) => reason === value) ?? null

const countOf = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null)

function replyOf(value: unknown): TurnReply {
  const mode = field(value, 'mode')
  const servedBy = field(value, 'served_by')
  return {
    turn_id: String(field(value, 'turn_id') ?? ''),
    segments: segmentsOf(field(value, 'segments')),
    action: actionOf(field(value, 'action')),
    mode: mode === 'reduced' || mode === 'rest' ? mode : 'normal',
    back_at: instantOf(field(value, 'back_at')),
    reduced_reason: reducedReasonOf(field(value, 'reduced_reason')),
    remaining_today: countOf(field(value, 'remaining_today')),
    served_by: typeof servedBy === 'string' ? servedBy : null,
  }
}

/** Un bouton vers un écran, ou une question à deux boutons ; une action mal formée n'en est pas une, un choix mal formé est écarté. */
function actionOf(value: unknown): TurnReply['action'] {
  if (field(value, 'type') === 'go') return goOf(value)
  const question = field(value, 'question')
  const choices = field(value, 'choices')
  if (field(value, 'type') !== 'ask' || typeof question !== 'string' || !Array.isArray(choices)) return null
  return { type: 'ask', question, choices: choices.flatMap((choice: unknown) => goOf(choice) ?? []) }
}

function goOf(value: unknown): GoAction | null {
  const screen = field(value, 'screen')
  const title = field(value, 'title')
  const params = field(value, 'params')
  if (field(value, 'type') !== 'go' || typeof screen !== 'string' || typeof title !== 'string' || title === '') return null
  if (typeof params !== 'object' || params === null) return null
  const entries = Object.entries(params)
  if (!entries.every(([, param]) => typeof param === 'string' || typeof param === 'number')) return null
  return { type: 'go', screen, title, params: Object.fromEntries(entries) as GoAction['params'] }
}

const BLOCK_REFUSALS = [
  'bloc_introuvable',
  'bloc_version_perimee',
  'bloc_deja_traite',
  'moment_change',
  'bloc_expire',
  'bloc_incomplet',
  'reglage_change',
  'couleur_prise',
  'charges_refusees',
  'avance_refusee',
] as const
export type BlockRefusal = (typeof BLOCK_REFUSALS)[number]

const isBlockRefusal = (code: unknown): code is BlockRefusal => BLOCK_REFUSALS.includes(code as BlockRefusal)

/** Pourquoi le Budget refuse une charge (`charges_refusees`), une dépense ou une avance (`avance_refusee`). */
export type BudgetRefusal = NonNullable<Schemas['ProblemeDesCharges']['reason']>
const BUDGET_REFUSALS: readonly BudgetRefusal[] = [
  'charge_existe',
  'budget_deja_pose',
  'plan_non_modifiable',
  'sans_place',
  'sans_plan',
  'deja_passee',
  'deja_avancee',
  'budget_non_pose',
  'date_invalide',
  'place_sans_personne',
  'charge_invalide',
]

/**
 * Une validation ou une correction refusée : rien n'est écrit. Le refus porte le bloc tel qu'il est, à montrer sans relire le fil ;
 * `bloc_introuvable` n'en porte pas (le bloc n'est plus à la personne, ou plus du tout). Un refus du Budget dit pourquoi (`reason`)
 * et, quand il vient d'une ligne du bloc, laquelle (`line`, à partir de 1).
 */
export class BlockRefused extends ErreurApi {
  override readonly name: string = 'BlockRefused'
  readonly refusal: BlockRefusal
  readonly block: Block | null
  readonly reason: BudgetRefusal | null
  readonly line: number | null

  constructor(error: ErreurApi, refusal: BlockRefusal, block: Block | null, reason: BudgetRefusal | null = null, line: number | null = null) {
    super(error)
    this.refusal = refusal
    this.block = block
    this.reason = reason
    this.line = line
  }
}

type Result<Data> = { data?: Data; error?: unknown; response: Response }

// `lit` ne garde d'un problème que ses champs communs : le bloc d'un refus se lit avant lui.
function blockRefusalOf<Data>(result: Result<Data>): Result<Data> {
  const { error, response } = result
  const code = field(error, 'code')
  if (!response.ok && isBlockRefusal(code)) {
    const failure = depuisReponse(response, error)
    // Seul un vrai problème (`application/problem+json`) porte un code : un corps quelconque n'est pas un refus.
    if (failure.code === code) throw new BlockRefused(failure, code, blockOf(field(error, 'block')), reasonOf(error), lineOf(error))
  }
  return result
}

// Le bloc d'un refus prend la place du bloc montré : sans son identité et sa version, il n'en est pas un (sa charge se relit à part).
function blockOf(value: unknown): Block | null {
  return typeof field(value, 'id') === 'string' && typeof field(value, 'version') === 'number' ? (value as Block) : null
}

// Une raison inconnue n'en est pas une : sa ligne ne se lit pas sans elle.
function reasonOf(error: unknown): BudgetRefusal | null {
  const reason = field(error, 'reason')
  return BUDGET_REFUSALS.includes(reason as BudgetRefusal) ? (reason as BudgetRefusal) : null
}

function lineOf(error: unknown): number | null {
  const line = field(error, 'line')
  return reasonOf(error) !== null && Number.isSafeInteger(line) && (line as number) >= 1 ? (line as number) : null
}

const blockPath = (threadId: string, block: Block) => ({ path: { id: threadId, block_id: block.id } })

/**
 * Valide le bloc à la version que la personne a vue (`rembourser` : une dépense ou une avance que le joint rendra), et rend ce que la
 * validation a écrit. Sans clé d'idempotence : la même validation rejouée rend ce qui a été écrit, une version dépassée est refusée.
 * Lève `BlockRefused`.
 */
export function validateBlock(threadId: string, block: Block, asker: Asker = 'app', action: BlockAction = 'valider'): Promise<BlockValidated> {
  const body = { action, version: block.version }
  return lit(clientOf(asker).POST('/api/v1/threads/{id}/blocks/{block_id}/validations', { params: blockPath(threadId, block), body }).then(blockRefusalOf))
}

/** Corrige les lignes vues (ou donne le repas demandé) : le serveur recompose le récapitulatif et rend sa version suivante. */
export function modifyBlock(
  threadId: string,
  block: Block,
  { lines, meal }: { lines: LineCorrection[]; meal: 'lunch' | 'dinner' | null },
  asker: Asker = 'app',
): Promise<Block> {
  const body = { version: block.version, lines, meal }
  return lit(clientOf(asker).POST('/api/v1/threads/{id}/blocks/{block_id}/modifications', { params: blockPath(threadId, block), body }).then(blockRefusalOf))
}

/**
 * Dit à Popote qu'une réponse n'est pas la bonne, et si la phrase peut servir à ses essais. Un nouvel envoi sur le même tour remplace la
 * cause et l'accord. Une réponse que l'API ne retrouve plus est refusée (`404 reponse_introuvable`).
 */
export function sendFeedback(
  { threadId, turnId }: AnsweredTurn,
  { cause, keepPhrase }: { cause: FeedbackCause; keepPhrase: boolean },
  key: CleIdempotence,
  asker: Asker = 'app',
): Promise<Schemas['Feedback']> {
  const body = { thread_id: threadId, turn_id: turnId, cause, keep_phrase: keepPhrase }
  return lit(clientOf(asker).POST('/api/v1/assistant/retours', { params: { header: { 'Idempotency-Key': key } }, body }))
}

/**
 * Lit l'étiquette d'un produit (P7), d'une à trois photos du même emballage. Rend des valeurs à relire, jamais enregistrées ; une valeur
 * illisible est nulle. Rien ne garde les photos. Sans clé d'idempotence : l'API sert dix minutes la lecture des mêmes photos.
 */
export function readLabel(photos: Blob[], signal?: AbortSignal): Promise<LabelReading> {
  const form = new FormData()
  for (const photo of photos) form.append('photo', photo)
  return lit(
    client.POST('/api/v1/assistant/etiquettes', {
      // Les photos partent telles quelles, en multipart : le contrat type ces parties binaires en chaînes.
      body: form as unknown as { photo: string[] },
      bodySerializer: (body) => body,
      signal,
    }),
  )
}
