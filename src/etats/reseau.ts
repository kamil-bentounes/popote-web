import { onlineManager } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'

/**
 * La même source que le client de requêtes (`onlineManager`) : le bandeau et la pause des lectures et des écritures ne peuvent pas se
 * contredire. Le gestionnaire suppose le réseau présent au départ et n'écoute que `online` et `offline` : une appli ouverte SANS réseau
 * (une PWA lancée dans le métro) le croirait en ligne. `demarreReseau` lui donne le vrai état de départ.
 */
export function demarreReseau(): void {
  onlineManager.setOnline(navigator.onLine)
}

export function useEnLigne(): boolean {
  return useSyncExternalStore(
    (abonne) => onlineManager.subscribe(abonne),
    () => onlineManager.isOnline(),
    () => true,
  )
}
