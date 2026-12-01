import { useEffect, useState } from 'react'

/** L'échéance de chaque erreur déjà vue : un écran démonté puis remonté (le réveil qui s'ouvre et se ferme, le routeur) reprend la sienne. */
const echeances = new WeakMap<object, number>()

/** Le pas de relecture de l'horloge : moins d'une seconde, pour que l'affichage change à la seconde juste. */
const PAS_MS = 250

/**
 * Les secondes qu'il reste avant l'échéance, de `secondes` à 0. Fondé sur l'**échéance** (l'heure du départ plus la durée), jamais sur
 * un compteur de tics : les minuteurs d'un onglet en arrière-plan sont ralentis, un compte de tics prendrait du retard. L'horloge est relue
 * à chaque pas et au retour de l'onglet (`visibilitychange`). Une seconde entamée compte encore : on ne dit jamais « 0 » avant l'échéance.
 * `cle` (l'erreur) fixe l'échéance au premier montage : remonté, l'écran reprend la même et ne repart pas de la durée pleine ; une erreur
 * neuve a la sienne. Sans `cle`, l'échéance est celle du montage. La durée est lue une fois par échéance.
 */
export function useCompteARebours(secondes: number, cle?: object): number {
  const [echeance] = useState(() => {
    const connue = cle === undefined ? undefined : echeances.get(cle)
    if (connue !== undefined) return connue
    const neuve = Date.now() + secondes * 1000
    if (cle !== undefined) echeances.set(cle, neuve)
    return neuve
  })
  const [restant, setRestant] = useState(() => Math.max(0, Math.ceil((echeance - Date.now()) / 1000)))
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
