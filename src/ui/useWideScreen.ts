import { useSyncExternalStore } from 'react'

// Le seuil du PC dans les specs (« à partir de 900 px ») ; la mise en page, elle, le dit en `min-[900px]:`.
const QUERY = '(min-width: 900px)'

// Hors du composant : une fonction recréée à chaque rendu ferait se réabonner React à chaque fois.
function subscribe(callback: () => void): () => void {
  const query = window.matchMedia(QUERY)
  query.addEventListener('change', callback)
  return () => query.removeEventListener('change', callback)
}
const read = (): boolean => window.matchMedia(QUERY).matches
const readOnServer = (): boolean => false

/**
 * L'écran est-il celui d'un PC (900 px et plus) ? Pour ce que le PC montre autrement, pas seulement ailleurs : ce qui ne fait que
 * changer de place se dit en CSS. Suivi dans le temps : une fenêtre qu'on élargit passe au PC.
 */
export function useWideScreen(): boolean {
  return useSyncExternalStore(subscribe, read, readOnServer)
}
