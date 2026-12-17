import { createContext } from 'react'

/**
 * La ligne ouverte du ticket, quand on y a écrit : en toucher une autre, ou déplacer une étape, la fermerait et jetterait ce qui a été
 * écrit. Le ticket le demande d'abord, dans la ligne ouverte (`EditForm`).
 */
export interface UnsavedEdit {
  /** Un champ de la ligne ouverte a changé. */
  changed: () => void
  /** Le ticket demande s'il jette ce qui a été écrit. */
  asking: boolean
  keep: () => void
  discard: () => void
}

export const UnsavedEditContext = createContext<UnsavedEdit | null>(null)
