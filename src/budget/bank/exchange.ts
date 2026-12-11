import { ErreurApi } from '../../api/erreurs'
import { isReturnToken, returnFromBank } from '../../api/ressources/budget-bank'
import type { ReturnIssue } from './BankReturn'

/**
 * Échange le jeton rendu par la banque. C'est l'API qui le vérifie (inconnu, rejoué, périmé, d'une autre personne : `404`) et qui
 * dit l'issue ; le front ne conclut rien seul. Sans jeton bien formé, rien ne part : rien n'est branché.
 */
export async function exchange(params: URLSearchParams): Promise<ReturnIssue> {
  const state = params.get('state')
  if (!isReturnToken(state)) return 'lost'
  const code = params.get('code')
  const error = params.get('error')
  try {
    const { outcome } = await returnFromBank({ state, ...(code !== null && { code }), ...(error !== null && { error }) })
    return outcome
  } catch (erreur) {
    if (erreur instanceof ErreurApi && (erreur.status === 404 || erreur.status === 410)) return 'lost'
    // Réseau, 5xx, 429 : la frontière de la route propose « Réessayer », qui rejoue l'échange (le jeton n'a pas servi).
    throw erreur
  }
}
