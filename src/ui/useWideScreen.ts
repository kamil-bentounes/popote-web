import { useSyncExternalStore } from 'react'

/** La largeur du PC dans les specs (« Sur PC, à partir de 900 px ») : la même que les `min-[900px]:` du CSS. */
export const WIDE_SCREEN = '(min-width: 900px)'

// Hors du composant : une fonction recréée à chaque rendu ferait se réabonner React à chaque fois.
function subscribe(onChange: () => void): () => void {
  const query = window.matchMedia(WIDE_SCREEN)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}
const read = (): boolean => window.matchMedia(WIDE_SCREEN).matches

/** L'écran a-t-il la mise en page du PC ? Suivi dans le temps : une fenêtre se redimensionne, une tablette tourne. */
export function useWideScreen(): boolean {
  return useSyncExternalStore(subscribe, read)
}
