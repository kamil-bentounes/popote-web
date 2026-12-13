import { queryOptions } from '@tanstack/react-query'
import { erreurs as textes } from '../../textes/erreurs'
import { parisDay } from '../../week/days'
import { lit } from '../appel'
import type { components } from '../schema'
import { client, creeClient } from '../client'
import { depuisReponse, ErreurApi, ErreurReseau } from '../erreurs'
import type { CleIdempotence } from '../idempotence'
import { readServerSentEvents } from '../sse'

/* Popote, l'assistant (plan socle 0.5 IA, P5 et P9) : ses fils, un tour en flux, ses blocs, sa limite. */
type Schemas = components['schemas']
export type Segment = Schemas['Segment']
export type ThreadMessage = Schemas['ThreadMessage']
// Les blocs « réglage » (spec Foyer § 9.4) et « charges » (spec Budget § 5.2) et leurs refus sont hors du contrat jusqu'à l'entrée
// de popote-api #996 et #949 dans main ; la synchronisation du contrat qui suivra retirera cet élargissement.
export type Block = Omit<Schemas['Block'], 'kind' | 'recompose_reason'> & {
  kind: Schemas['Block']['kind'] | 'reglage' | 'charges'
  recompose_reason: Schemas['Block']['recompose_reason'] | 'reglage_change' | 'couleur_prise'
}
export type Thread = Omit<Schemas['Thread'], 'pending_block' | 'last_block'> & { pending_block: Block | null; last_block: Block | null }
export type ScreenId = Schemas['ScreenId']
export type TurnTarget = Schemas['TurnTarget']
export type TurnRequest = Schemas['TurnRequest']
export type TurnReply = Schemas['TurnReply']
export type GoAction = Schemas['GoAction']
export type AssistantLimit = Schemas['AssistantLimit']
export type LineCorrection = Schemas['LineCorrection']

// Le tour arrive en flux : ce client rend la réponse dès ses en-têtes, et la lecture borne son silence (`SILENCE_MS`).
const streamingApi = creeClient({ enFlux: true })

// L'API envoie un battement toutes les 15 s : deux de manqués, la connexion est morte.
const SILENCE_MS = 40_000

/**
 * Le fil du jour : le dernier fil de la personne s'il a servi aujourd'hui (jour de Paris), lu avec ses messages ; sinon aucun, et le
 * premier envoi en commence un (spec § 6 : le fil « montre la journée en cours »).
 */
export const todayThreadOptions = queryOptions({
  queryKey: ['popote', 'thread'],
  queryFn: async ({ signal }): Promise<Thread | null> => {
    const { items } = await lit(client.GET('/api/v1/threads', { params: { query: { limit: 1 } }, signal }))
    const latest = items[0]
    if (latest === undefined || parisDay(latest.last_activity_at) !== parisDay(new Date().toISOString())) return null
    return lit(client.GET('/api/v1/threads/{id}', { params: { path: { id: latest.id } }, signal }))
  },
  staleTime: 0,
})

/** La limite de Popote pour le foyer (P9) : `rest`, elle ne répond plus jusqu'à `back_at`. */
export const assistantLimitOptions = queryOptions({
  queryKey: ['popote', 'limit'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/assistant/limite', { signal })),
  staleTime: 0,
})

/** Commence un fil. La clé est gardée par l'appelant jusqu'à la réponse : rejouer la création n'ouvre pas un second fil. */
export function createThread(key: CleIdempotence): Promise<{ id: string }> {
  return lit(client.POST('/api/v1/threads', { params: { header: { 'Idempotency-Key': key } } }))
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
export async function sendTurn(threadId: string, turn: TurnRequest, onProgress: (progress: TurnProgress) => void, signal?: AbortSignal): Promise<TurnReply> {
  const { data, error, response } = await streamingApi.POST('/api/v1/threads/{id}/messages', {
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

const BLOCK_REFUSALS = ['bloc_introuvable', 'bloc_version_perimee', 'bloc_deja_traite', 'moment_change', 'bloc_expire', 'bloc_incomplet', 'reglage_change', 'couleur_prise', 'charges_refusees'] as const
export type BlockRefusal = (typeof BLOCK_REFUSALS)[number]

const isBlockRefusal = (code: unknown): code is BlockRefusal => BLOCK_REFUSALS.includes(code as BlockRefusal)

const CHARGE_REFUSALS = ['charge_existe', 'budget_deja_pose', 'plan_non_modifiable', 'sans_place', 'sans_plan'] as const
export type ChargeRefusal = (typeof CHARGE_REFUSALS)[number]

/** La ligne d'un bloc `charges` que le Budget refuse (`charges_refusees`), à partir de 1, et pourquoi. */
export interface RefusedLine {
  line: number
  reason: ChargeRefusal
}

/**
 * Une validation ou une correction refusée : rien n'est écrit. Le refus porte le bloc tel qu'il est, à montrer sans relire le fil ;
 * `bloc_introuvable` n'en porte pas (le bloc n'est plus à la personne, ou plus du tout). `charges_refusees` dit la ligne refusée.
 */
export class BlockRefused extends ErreurApi {
  override readonly name: string = 'BlockRefused'
  readonly refusal: BlockRefusal
  readonly block: Block | null
  readonly refusedLine: RefusedLine | null

  constructor(error: ErreurApi, refusal: BlockRefusal, block: Block | null, refusedLine: RefusedLine | null = null) {
    super(error)
    this.refusal = refusal
    this.block = block
    this.refusedLine = refusedLine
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
    if (failure.code === code) throw new BlockRefused(failure, code, blockOf(field(error, 'block')), refusedLineOf(error))
  }
  return result
}

// Le bloc d'un refus prend la place du bloc montré : sans son identité et sa version, il n'en est pas un (sa charge se relit à part).
function blockOf(value: unknown): Block | null {
  return typeof field(value, 'id') === 'string' && typeof field(value, 'version') === 'number' ? (value as Block) : null
}

function refusedLineOf(error: unknown): RefusedLine | null {
  const line = field(error, 'line')
  const reason = field(error, 'reason')
  if (!Number.isSafeInteger(line) || (line as number) < 1) return null
  return CHARGE_REFUSALS.includes(reason as ChargeRefusal) ? { line: line as number, reason: reason as ChargeRefusal } : null
}

const blockPath = (threadId: string, block: Block) => ({ path: { id: threadId, block_id: block.id } })

/**
 * Valide le bloc à la version que la personne a vue, et rend le bloc validé. Sans clé d'idempotence : la même validation rejouée
 * rend ce qui a été écrit, une version dépassée est refusée. Lève `BlockRefused`.
 */
export async function validateBlock(threadId: string, block: Block): Promise<Block> {
  const body = { action: 'valider' as const, version: block.version }
  const validated = await lit(client.POST('/api/v1/threads/{id}/blocks/{block_id}/validations', { params: blockPath(threadId, block), body }).then(blockRefusalOf))
  return validated.block
}

/** Corrige les lignes vues (ou donne le repas demandé) : le serveur recompose le récapitulatif et rend sa version suivante. */
export function modifyBlock(threadId: string, block: Block, { lines, meal }: { lines: LineCorrection[]; meal: 'lunch' | 'dinner' | null }): Promise<Block> {
  const body = { version: block.version, lines, meal }
  return lit(client.POST('/api/v1/threads/{id}/blocks/{block_id}/modifications', { params: blockPath(threadId, block), body }).then(blockRefusalOf))
}
