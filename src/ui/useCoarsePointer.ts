import { useSyncExternalStore } from 'react'

const COARSE_POINTER = '(pointer: coarse)'

// Hors du composant : une fonction recréée à chaque rendu ferait se réabonner React à chaque fois.
function subscribe(onChange: () => void): () => void {
  const query = window.matchMedia(COARSE_POINTER)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}
const read = (): boolean => window.matchMedia(COARSE_POINTER).matches
const readOnServer = (): boolean => false

/** L'appareil se pilote-t-il d'abord au doigt ? Pour une consigne qui nomme le geste : le doigt, ou le clic et le clavier. */
export function useCoarsePointer(): boolean {
  return useSyncExternalStore(subscribe, read, readOnServer)
}
