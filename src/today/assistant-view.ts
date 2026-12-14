import type { AssistantLimit, Block, Thread } from '../api/ressources/assistant'
import { formatTime } from '../cooking/phrases'
import { parisDay, shiftDay } from '../week/days'

// Ce que la feuille de Popote et le mode vocal lisent du fil et de la limite de l'assistant.

/** Le bloc que montre un message : seuls le bloc en attente et le dernier bloc du fil viennent avec lui, entiers. */
export function blockOf(thread: Thread, ref: Thread['messages'][number]['block_ref']): Block | null {
  if (ref === null) return null
  return [thread.pending_block, thread.last_block].find((block) => block?.id === ref.id) ?? null
}

/** L'heure du retour de Popote (« 6 h ») s'il est demain, jour de Paris ; sinon rien (la spec ne connaît que « demain »). */
export function backTomorrowAt({ back_at: backAt }: AssistantLimit): string | null {
  if (backAt === null) return null
  return parisDay(backAt) === shiftDay(parisDay(new Date().toISOString()), 1) ? formatTime(backAt) : null
}
