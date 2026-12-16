import { useQuery } from '@tanstack/react-query'
import { assistantLimitOptions, todayThreadOptions } from '../api/ressources/assistant'
import { backOf } from './assistant-view'
import { useConversation } from './usePopote'

/** Ce que la feuille et la colonne lisent : la conversation, le fil du jour et la limite, lus tant que `enabled`. */
export function usePopoteView(enabled: boolean) {
  const conversation = useConversation()
  const { data: thread = null, isLoading: threadLoading } = useQuery({ ...todayThreadOptions, enabled })
  const { data: limit } = useQuery({ ...assistantLimitOptions, enabled })
  const resting = limit?.mode === 'rest'
  return { ...conversation, thread, threadLoading, resting, back: resting ? backOf(limit) : null }
}
export type PopoteView = ReturnType<typeof usePopoteView>

/** Popote se repose (P9). `read` : lire la limite ; sinon, ce qu'un autre écran en a déjà lu, sans rien demander. */
export function usePopoteResting(read: boolean) {
  return useQuery({ ...assistantLimitOptions, enabled: read }).data?.mode === 'rest'
}
