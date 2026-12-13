import { ErreurApi } from '../../api/erreurs'
import { StaleKitchen } from '../../api/ressources/kitchen'
import { phraseDErreur } from '../../etats/phrase-erreur'
import { settings } from '../../textes/settings'

const textes = settings.kitchen

/** Pourquoi une écriture de la cuisine n'a pas pris, en une phrase. */
export function refusalText(error: Error): string {
  if (error instanceof StaleKitchen) return `${textes.stale.strong} ${textes.stale.after}`
  if (error instanceof ErreurApi && error.code === 'complement_sans_proteines') return textes.supplement.noProtein
  return phraseDErreur(error).phrase
}
