import { useSyncExternalStore } from 'react'

// Le seuil du PC de toutes les specs (« à partir de 900 px »), le même que les classes `min-[900px]:`.
export const WIDE_SCREEN = '(min-width: 900px)'

// Hors du composant : une fonction recréée à chaque rendu ferait se réabonner React à chaque fois.
function subscribe(onChange: () => void): () => void {
  const query = window.matchMedia(WIDE_SCREEN)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}
const read = (): boolean => window.matchMedia(WIDE_SCREEN).matches
const readOnServer = (): boolean => false

/**
 * L'écran est-il celui d'un PC ? Pour un écran dont la structure change avec la largeur, ce que le CSS ne sait pas faire seul
 * (des onglets qui deviennent des colonnes titrées, par exemple) ; une simple mise en page reste aux classes `min-[900px]:`.
 */
export function useWideScreen(): boolean {
  return useSyncExternalStore(subscribe, read, readOnServer)
}
