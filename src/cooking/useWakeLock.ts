import { useEffect, useState } from 'react'

/**
 * Garde l'écran allumé tant que le composant est affiché (§ 11) : on cuisine sans toucher le téléphone. Le navigateur rend le verrou
 * quand la page se cache ; il se redemande à son retour. Rend `false` quand le navigateur ne l'a pas ou l'a refusé, l'écran se mettant
 * alors en veille (§ 19 le dit) ; `true` une fois tenu ; `null` avant la première réponse.
 */
export function useWakeLock(): boolean | null {
  const [holds, setHolds] = useState<boolean | null>(() => ('wakeLock' in navigator ? null : false))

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
        if (held.mounted) {
          held.lock = lock
          setHolds(true)
        } else void lock.release()
      } catch {
        // Refusé (économie d'énergie, page cachée entre-temps) : l'écran se met en veille comme d'habitude.
        if (held.mounted) setHolds(false)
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

  return holds
}
