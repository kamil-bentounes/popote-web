import type { QueryClient } from '@tanstack/react-query'
import { redirect } from '@tanstack/react-router'
import { cheminSur } from '../api/chemin-sur'
import { ErreurApi } from '../api/erreurs'
import type { components } from '../api/schema'
import { moiOptions } from '../api/ressources/moi'
import { ouvertSansFoyer } from './sans-foyer'

/**
 * La garde des écrans connectés (`_connecte`, et le retour de la banque, qui s'ouvre d'abord sans session). Elle lit `moi` ; seule
 * une `401` (pas de session) renvoie à « Entrer », avec la page demandée en `retour`. Toute autre panne (503, réseau, 403…)
 * remonte à la frontière de la route : une personne connectée dont l'API est en panne n'a pas à se reconnecter.
 * Elle conduit une personne sans foyer à `/sans-foyer`, et rend `moi` à la route qui garde. Elle fait confiance à `moi` déjà en cache (voir `moi.ts`) : l'expiration vide le cache (`suitLaSession`), la déconnexion le videra au parcours « Entrer ».
 */
export async function exigeUneSession(queryClient: QueryClient, location: { pathname: string; searchStr: string }): Promise<components['schemas']['Moi']> {
  let moi
  try {
    moi = await queryClient.ensureQueryData(moiOptions)
  } catch (erreur) {
    // Le chemin et la requête, jamais l'URL absolue ni le fragment : `cheminSur` refuse tout le reste.
    if (erreur instanceof ErreurApi && erreur.status === 401) {
      // Plus de session : rien de ce que la page d'avant avait lu ne doit rester pour la personne qui se connectera ensuite.
      queryClient.clear()
      throw redirect({ to: '/entrer', search: { retour: cheminSur(location.pathname + location.searchStr) } })
    }
    throw erreur
  }
  // Connectée mais sans foyer (partie, retirée) : seules `/sans-foyer`, `/compte` et `/invitation` s'ouvrent. Un `403 aucun_foyer` y mène aussi (`suitLeFoyer`).
  if (!moi.household && !ouvertSansFoyer(location.pathname)) throw redirect({ to: '/sans-foyer', replace: true })
  return moi
}
