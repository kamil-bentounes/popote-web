import { useEffect, useRef, useState } from 'react'

/** Une ligne des réglages qui s'ouvre pour un changement : refermée, elle rend le focus au bouton qui l'a ouverte (`opener`). */
export function useEditing() {
  const [editing, setEditing] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  const focusBack = useRef(false)
  useEffect(() => {
    if (editing || !focusBack.current) return
    focusBack.current = false
    opener.current?.focus()
  }, [editing])
  return {
    editing,
    opener,
    open: () => setEditing(true),
    close: () => {
      focusBack.current = true
      setEditing(false)
    },
    /** Refermée sans rendre le focus : le bouton qui l'a ouverte n'est plus là (une proposition attend). */
    dismiss: () => setEditing(false),
  }
}
