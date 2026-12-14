import { queryOptions } from '@tanstack/react-query'
import { erreurs as textes } from '../../textes/erreurs'
import { parisDay } from '../../week/days'
import { lit } from '../appel'
import type { components } from '../schema'
import { client, creeClient } from '../client'
import { depuisReponse, ErreurApi, ErreurReseau } from '../erreurs'
import type { CleIdempotence } from '../idempotence'
import { readServerSentEvents } from '../sse'

/* Popote, l'assistant (plan socle 0.5 IA, P5 et P9) : ses fils, un tour en flux, sa limite. */
type Schemas = components['schemas']
export type ThreadMessage = Schemas['ThreadMessage']
// Le contrat porte deux schémas nommés « Segment », de même forme : celui du fil est le seul que l'écran lit.
export type Segment = ThreadMessage['segments'][number]
export type Thread = Schemas['Thread']
export type ScreenId = Schemas['ScreenId']
export type TurnTarget = Schemas['TurnTarget']
export type TurnRequest = Schemas['TurnRequest']
export type TurnReply = Schemas['TurnReply']
export type AssistantLimit = Schemas['AssistantLimit']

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
    // Une action (un bouton vers un écran) vient avec les blocs (H5b) : d'ici là, la réponse est son texte.
    action: null,
    mode: mode === 'reduced' || mode === 'rest' ? mode : 'normal',
    back_at: instantOf(field(value, 'back_at')),
    reduced_reason: reducedReasonOf(field(value, 'reduced_reason')),
    remaining_today: countOf(field(value, 'remaining_today')),
    served_by: typeof servedBy === 'string' ? servedBy : null,
  }
}
