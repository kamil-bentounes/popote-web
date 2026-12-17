import { useEffect, useId, useRef, type FocusEvent } from 'react'
import { focusLost } from '../ui/focus'

/**
 * Les pas de parts d'une recette du menu : un pas qui atteint sa limite se désactive et lâche le focus. S'il l'avait, le focus passe
 * au premier bouton encore actif de la rangée, que `describedBy` relie à `limit`, la raison montrée à l'écran.
 */
export function useStepLimit(limit: string | null) {
  const row = useRef<HTMLDivElement>(null)
  const lastFocused = useRef<HTMLElement | null>(null)
  const noteId = useId()
  useEffect(() => {
    const left = lastFocused.current
    if (limit === null || !(left instanceof HTMLButtonElement) || !left.disabled) return
    // Un navigateur rend le focus à la page ; jsdom le laisse sur le bouton désactivé.
    if (!focusLost() && document.activeElement !== left) return
    const next = [...(row.current?.querySelectorAll('button') ?? [])].find((button) => !button.disabled)
    next?.focus()
  }, [limit])
  const onFocus = (event: FocusEvent<HTMLElement>) => {
    lastFocused.current = event.target
  }
  return { row, onFocus, noteId, describedBy: limit === null ? undefined : noteId }
}
