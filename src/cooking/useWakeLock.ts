import { useEffect } from 'react'

/**
 * Garde l'écran allumé tant que le composant est affiché (§ 11) : on cuisine sans toucher le téléphone. Le navigateur rend le verrou
 * quand la page se cache ; il se redemande à son retour. Un navigateur qui le refuse ou ne l'a pas laisse l'écran se mettre en veille.
 */
export function useWakeLock() {
  useEffect(() => {
    if (!('wakeLock' in navigator)) return
    // `requesting` : une demande à la fois, deux en vol laisseraient un verrou que personne ne rend.
    const held: { lock: WakeLockSentinel | null; requesting: boolean; mounted: boolean } = { lock: null, requesting: false, mounted: true }

    const acquire = async () => {
      if (held.requesting || document.visibilityState === 'hidden' || (held.lock !== null && !held.lock.released)) return
      held.requesting = true
      try {
        const lock = await navigator.wakeLock.request('screen')
        // Démonté pendant la demande : personne d'autre ne le rendrait.
        if (held.mounted) held.lock = lock
        else void lock.release()
      } catch {
        // Refusé (économie d'énergie, page cachée entre-temps) : l'écran se met en veille comme d'habitude.
      } finally {
        held.requesting = false
      }
    }

    void acquire()
    document.addEventListener('visibilitychange', acquire)
    return () => {
      held.mounted = false
      document.removeEventListener('visibilitychange', acquire)
      if (held.lock !== null && !held.lock.released) void held.lock.release()
    }
  }, [])
}
