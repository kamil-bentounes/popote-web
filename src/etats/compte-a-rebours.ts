import { useEffect, useState } from 'react'

/** Le pas de relecture de l'horloge : moins d'une seconde, pour que l'affichage change à la seconde juste. */
const PAS_MS = 250

/**
 * Les secondes qu'il reste avant l'échéance, de `secondes` à 0. Fondé sur l'**échéance** (l'heure du départ plus la durée), jamais sur
 * un compteur de tics : les minuteurs d'un onglet en arrière-plan sont ralentis, un compte de tics prendrait du retard. L'horloge est relue
 * à chaque pas et au retour de l'onglet (`visibilitychange`). Une seconde entamée compte encore : on ne dit jamais « 0 » avant l'échéance.
 * La durée est lue au montage : une nouvelle erreur de limite démonte l'écran (le routeur remonte la route), le décompte repart alors.
 */
export function useCompteARebours(secondes: number): number {
  const [echeance] = useState(() => Date.now() + secondes * 1000)
  const [restant, setRestant] = useState(secondes)
  const fini = restant === 0
  useEffect(() => {
    const relit = () => setRestant(Math.max(0, Math.ceil((echeance - Date.now()) / 1000)))
    document.addEventListener('visibilitychange', relit)
    const minuteur = fini ? undefined : setInterval(relit, PAS_MS)
    return () => {
      document.removeEventListener('visibilitychange', relit)
      clearInterval(minuteur)
    }
  }, [echeance, fini])
  return restant
}
