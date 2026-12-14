import { useQueryClient } from '@tanstack/react-query'
import { createContext, use, useRef, useState } from 'react'
import { ErreurApi, TropDeDemandes } from '../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import {
  assistantLimitOptions,
  createThread,
  sendTurn,
  TurnInterrupted,
  todayThreadOptions,
  voiceTodayThreadOptions,
  type AnsweredTurn,
  type AssistantLimit,
  type Asker,
  type LimitReading,
  type Segment,
  type Thread,
  type TurnReply,
  type TurnRequest,
} from '../api/ressources/assistant'
import { todayOptions } from '../api/ressources/today'
import { parisDay } from '../week/days'
import { screenOf } from './popote-screen'

/** Le repas dont parle un tour, avec la part qui y était prévue. */
export type Target = NonNullable<TurnRequest['target']>

/** Le tour qui n'est pas encore dans le fil : le message de la personne, puis ce que Popote en a déjà écrit. */
export interface Exchange {
  request: TurnRequest
  reply: Segment[] | null
  status: 'waiting' | 'failed'
}

const THREAD = todayThreadOptions.queryKey
const LIMIT = assistantLimitOptions.queryKey

/**
 * La conversation avec Popote (spec § 6, § 8), une pour toute la coque (`PopoteConversation`) : la barre et « + Dessert » ouvrent la
 * même feuille sur le même tour. Elle vit au-dessus de la feuille, qui jette son contenu fermée : un tour parti continue la feuille
 * fermée (couper le flux couperait le tour côté serveur), et la feuille rouverte le retrouve. Un seul tour à la fois. Une panne garde
 * le message de la personne ; « Réessayer » rejoue le même tour, que l'API reprend sans le doubler. La limite atteinte à l'envoi le
 * garde aussi : c'est une panne que le fil tait tant que Popote se repose.
 */
export function usePopote({ pathname }: { pathname: string }) {
  const queryClient = useQueryClient()
  const [exchange, setExchange] = useState<Exchange | null>(null)
  // Le bouton ou la question de la dernière réponse : le prochain envoi l'efface.
  const [action, setAction] = useState<TurnReply['action']>(null)
  // Le tour de la dernière réponse, que « Ce n'est pas ça » vise : le fil relu ne le donne pas.
  const [answered, setAnswered] = useState<AnsweredTurn | null>(null)
  const playing = useRef(false)
  // Gardée jusqu'à la réponse : une création rejouée après une coupure rend le même fil.
  const threadKey = useRef<CleIdempotence | null>(null)

  function rest(backAt: string | null) {
    queryClient.setQueryData(LIMIT, (known): LimitReading => ({ ...(known ?? unknownLimit()), available: false, mode: 'rest', back_at: backAt }))
    void queryClient.invalidateQueries({ queryKey: LIMIT })
  }

  async function threadId(asker: Asker): Promise<string> {
    const current = await queryClient.ensureQueryData(asker === 'voice' ? voiceTodayThreadOptions : todayThreadOptions)
    if (current !== null) return current.id
    threadKey.current ??= nouvelleCle()
    const { id } = await createThread(threadKey.current, asker)
    threadKey.current = null
    const created: Thread = { id, messages: [], pending_block: null, last_block: null, last_turn: null }
    queryClient.setQueryData(THREAD, created)
    return id
  }

  async function play(request: TurnRequest, asker: Asker) {
    if (playing.current) return
    playing.current = true
    setAction(null)
    setAnswered(null)
    setExchange({ request, reply: null, status: 'waiting' })
    try {
      const id = await threadId(asker)
      const reply = await sendTurn(
        id,
        request,
        (progress) => {
          if (progress.kind === 'text') setExchange({ request, reply: progress.segments, status: 'waiting' })
          else rest(progress.backAt)
        },
        { asker },
      )
      if (reply.mode === 'rest') rest(reply.back_at)
      await queryClient.cancelQueries({ queryKey: THREAD })
      queryClient.setQueryData(THREAD, (known) => known && { ...known, messages: [...known.messages, ...turnMessages(request, reply.segments)] })
      setExchange(null)
      setAction(reply.action)
      setAnswered({ threadId: id, turnId: request.turn_id })
      // Le fil relu donne aux messages leur heure et leur bloc ; jusque-là, ceux du tour tiennent leur place.
      void queryClient.invalidateQueries({ queryKey: THREAD })
    } catch (error) {
      if (error instanceof TropDeDemandes && error.code === 'limite_assistant') {
        // La demande n'a pas été lue : elle reste au fil, et « Réessayer » la rejoue quand Popote revient.
        rest(new Date(Date.now() + error.retryApresS * 1000).toISOString())
        setExchange({ request, reply: null, status: 'failed' })
        return
      }
      if (error instanceof ErreurApi && error.code === 'assistant_indisponible') void queryClient.invalidateQueries({ queryKey: LIMIT })
      // Le fil n'existe plus (échu à minuit, ou perdu) : le prochain essai en commence un autre, avec un tour neuf.
      const lost = (error instanceof ErreurApi && error.code === 'fil_introuvable') || (error instanceof TurnInterrupted && error.issue === 'fil_perdu')
      if (lost) queryClient.setQueryData(THREAD, null)
      setExchange({ request: lost ? { ...request, turn_id: crypto.randomUUID() } : request, reply: null, status: 'failed' })
    } finally {
      playing.current = false
    }
  }

  /**
   * Part si Popote est libre : faux sinon (le texte reste dans le champ). Le mode vocal se nomme (`Asker`) : il dit lui-même le réveil.
   * `target` vise un repas précis (le rattrapage d'un repas passé) ; sans lui, c'est celui que montre l'accueil, sur l'accueil.
   */
  function send(text: string, { asker = 'app', target }: { asker?: Asker; target?: Target } = {}): boolean {
    const content = text.trim()
    if (content === '' || playing.current) return false
    const screen = screenOf(pathname)
    void play({ turn_id: crypto.randomUUID(), text: content, screen, target: target ?? (screen === '/' ? homeTarget() : null) }, asker)
    return true
  }

  /** Le repas que montre l'accueil : « ce soir » se comprend de lui, jamais de l'heure de l'appareil. */
  function homeTarget(): TurnRequest['target'] {
    const today = queryClient.getQueryData(todayOptions.queryKey)
    if (today === undefined) return null
    return { day: today.day, meal: today.meal, portion_id: today.meal_row.dish?.portion_id ?? null }
  }

  const retry = ({ asker = 'app' }: { asker?: Asker } = {}) => {
    if (exchange?.status === 'failed') void play(exchange.request, asker)
  }

  return { exchange, action, answered, send, retry }
}

export type Conversation = ReturnType<typeof usePopote>

/** Posée par la coque connectée, qui tient la conversation. */
export const PopoteConversation = createContext<Conversation | null>(null)

export function useConversation(): Conversation {
  const conversation = use(PopoteConversation)
  if (conversation === null) throw new Error('useConversation hors de PopoteConversation')
  return conversation
}

/**
 * Le 429 qui met Popote au repos avant que la limite ait été lue : le reste vient de la relecture. Son retour est compté depuis
 * l'horloge de l'appareil (`Retry-After`), son jour aussi, jusqu'à cette relecture.
 */
function unknownLimit(): LimitReading {
  const limit: AssistantLimit = {
    available: false,
    mode: 'rest',
    cause: null,
    back_at: null,
    remaining_day_pct: null,
    remaining_month_pct: null,
    day_back_at: null,
    month_back_at: null,
    warn_below_pct: null,
  }
  return { ...limit, serverDay: parisDay(new Date().toISOString()) }
}

function turnMessages(request: TurnRequest, segments: Segment[]): Thread['messages'] {
  const at = new Date().toISOString()
  const person = { role: 'person' as const, at, segments: [{ t: 'txt' as const, v: request.text }], block_ref: null }
  return segments.length === 0 ? [person] : [person, { role: 'assistant' as const, at, segments, block_ref: null }]
}
