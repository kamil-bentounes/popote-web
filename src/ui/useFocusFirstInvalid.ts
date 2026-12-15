import { useEffect, useRef, useState } from 'react'

/**
 * Un envoi refusé porte le focus au premier champ en erreur : au clavier, la personne y est, et son lecteur d'écran lit le champ avec
 * l'erreur qui le décrit. Le focus attend le rendu qui marque les champs : chaque refus compte, le même champ refusé deux fois le reprend.
 */
export function useFocusFirstInvalid<Form extends HTMLElement>() {
  const form = useRef<Form>(null)
  const [refusals, setRefusals] = useState(0)
  useEffect(() => {
    if (refusals > 0) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [refusals])
  return { form, refused: () => setRefusals((count) => count + 1) }
}
