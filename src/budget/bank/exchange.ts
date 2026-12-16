import { ErreurApi } from '../../api/erreurs'
import { isReturnToken, returnFromBank, type AccountUse } from '../../api/ressources/budget-bank'
import type { ReturnIssue } from './BankReturn'
import type { Purpose } from './BankLayout'

/**
 * L'adresse nettoyée du retour : l'issue, et la demande qu'elle termine (le compte, le geste, l'accès qu'il remplace). Elle seule
 * la garde d'un rechargement à l'autre : le jeton ne se rejoue pas et rien ne s'écrit dans le navigateur.
 */
export interface ReturnSearch {
  issue?: ReturnIssue
  usage?: AccountUse
  geste?: Purpose
  remplace?: string
}

/**
 * Échange le jeton rendu par la banque. C'est l'API qui le vérifie (inconnu, rejoué, périmé, d'une autre personne : `404`) et qui
 * dit l'issue et la demande ; le front ne conclut rien seul. Sans jeton bien formé, rien ne part : rien n'est branché.
 */
export async function exchange(params: URLSearchParams): Promise<ReturnSearch> {
  const state = params.get('state')
  if (!isReturnToken(state)) return { issue: 'lost' }
  const code = params.get('code')
  const error = params.get('error')
  try {
    const returned = await returnFromBank({ state, ...(code !== null && { code }), ...(error !== null && { error }) })
    // « Changer de banque » ne part pas de ce front : un tel retour se lit sans le geste, comme une adresse qui n'en dit pas.
    return {
      issue: returned.outcome,
      usage: returned.account_use,
      ...(returned.purpose !== 'change_bank' && { geste: returned.purpose }),
      ...(returned.supersedes !== null && { remplace: returned.supersedes }),
    }
  } catch (erreur) {
    if (erreur instanceof ErreurApi && (erreur.status === 404 || erreur.status === 410)) return { issue: 'lost' }
    // Réseau, 5xx, 429 : la frontière de la route propose « Réessayer », qui rejoue l'échange (le jeton n'a pas servi).
    throw erreur
  }
}
