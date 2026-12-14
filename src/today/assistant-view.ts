import type { Block, LimitReading, Thread } from '../api/ressources/assistant'
import { formatTime } from '../cooking/phrases'
import { parisDay, shiftDay } from '../week/days'

// Ce que la feuille de Popote et le mode vocal lisent du fil et de la limite de l'assistant.

/** Le bloc que montre un message : seuls le bloc en attente et le dernier bloc du fil viennent avec lui, entiers. */
export function blockOf(thread: Thread, ref: Thread['messages'][number]['block_ref']): Block | null {
  if (ref === null) return null
  return [thread.pending_block, thread.last_block].find((block) => block?.id === ref.id) ?? null
}

/** Le retour de Popote : son heure (« 6 h »), et s'il est demain plutôt qu'aujourd'hui. */
export interface Back {
  time: string
  tomorrow: boolean
}

/**
 * Le retour de Popote s'il est aujourd'hui ou demain, jours de Paris comptés depuis le jour du serveur ; plus loin, ou sans heure,
 * rien : la spec ne promet pas un jour qu'elle ne nomme pas.
 */
export function backOf({ back_at: backAt, serverDay }: LimitReading): Back | null {
  if (backAt === null) return null
  const day = parisDay(backAt)
  if (day !== serverDay && day !== shiftDay(serverDay, 1)) return null
  return { time: formatTime(backAt), tomorrow: day !== serverDay }
}
