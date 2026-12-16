import { useEffect, useRef, useState } from 'react'

/**
 * Une ligne des réglages qui s'ouvre pour un changement : refermée, elle rend le focus au bouton qui l'a ouverte (`opener`). Le budget
 * relu juste après peut emporter ce bouton (le changement attend l'accord de l'autre : `openable` passe à faux) ; le focus va alors à
 * la ligne elle-même (`row`), qui le dit, plutôt que de tomber sur la page.
 */
export function useEditing(openable = true) {
  const [editing, setEditing] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  const row = useRef<HTMLLIElement>(null)
  const focusBack = useRef(false)
  // Le focus vient d'être rendu au bouton : la relecture qui suit la fermeture arrive après lui.
  const returned = useRef(false)
  useEffect(() => {
    if (editing || !focusBack.current) return
    focusBack.current = false
    returned.current = true
    const back = opener.current ?? row.current
    back?.focus()
  }, [editing])
  useEffect(() => {
    if (openable || !returned.current) return
    returned.current = false
    if (document.activeElement === document.body) row.current?.focus()
  }, [openable])
  return {
    editing,
    opener,
    row,
    open: () => {
      returned.current = false
      setEditing(true)
    },
    close: () => {
      focusBack.current = true
      setEditing(false)
    },
    /** Refermée sans rendre le focus : le bouton qui l'a ouverte n'est plus là (une proposition attend). */
    dismiss: () => setEditing(false),
  }
}
