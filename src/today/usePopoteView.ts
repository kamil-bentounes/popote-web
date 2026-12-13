import { useQuery } from '@tanstack/react-query'
import { assistantLimitOptions, todayThreadOptions } from '../api/ressources/assistant'
import { backTomorrowAt } from './assistant-view'
import { useConversation } from './usePopote'

/** Ce que la feuille et la colonne lisent : la conversation, le fil du jour et la limite, lus tant que `enabled`. */
export function usePopoteView(enabled: boolean) {
  const conversation = useConversation()
  const { data: thread = null, isLoading: threadLoading } = useQuery({ ...todayThreadOptions, enabled })
  const { data: limit } = useQuery({ ...assistantLimitOptions, enabled })
  const resting = limit?.mode === 'rest'
  return { ...conversation, thread, threadLoading, resting, backTime: resting ? backTomorrowAt(limit) : null }
}
export type PopoteView = ReturnType<typeof usePopoteView>
