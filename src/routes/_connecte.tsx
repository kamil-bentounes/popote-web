import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'
import { ErreurApi } from '../api/erreurs'
import { cheminSur } from '../api/chemin-sur'
import { moiOptions } from '../api/ressources/moi'
import { ErreurRoute } from '../etats/ErreurRoute'
import { ouvertSansFoyer } from '../etats/sans-foyer'
import { usePushReconciliation } from '../push/reconcile'
import { navigation } from '../textes/navigation'

/**
 * La porte des écrans connectés : une route sans chemin dont toute route enfant a besoin d'une session. Elle lit `moi` ; seule
 * une `401` (pas de session) renvoie à « Entrer », avec la page demandée en `retour`. Toute autre panne (503, réseau, 403…)
 * remonte à la frontière de la route : une personne connectée dont l'API est en panne n'a pas à se reconnecter.
 * Elle conduit une personne sans foyer à `/sans-foyer`, et réenregistre l'abonnement push de l'appareil (`usePushReconciliation`). Elle fait confiance à `moi` déjà en cache (voir `moi.ts`) : l'expiration vide le cache (`suitLaSession`), la déconnexion le videra au parcours « Entrer ».
 */
export const Route = createFileRoute('/_connecte')({
  beforeLoad: async ({ context, location }) => {
    let moi
    try {
      moi = await context.queryClient.ensureQueryData(moiOptions)
    } catch (erreur) {
      // Le chemin et la requête, jamais l'URL absolue ni le fragment : `cheminSur` refuse tout le reste.
      if (erreur instanceof ErreurApi && erreur.status === 401) {
        // Plus de session : rien de ce que la page d'avant avait lu ne doit rester pour la personne qui se connectera ensuite.
        context.queryClient.clear()
        throw redirect({ to: '/entrer', search: { retour: cheminSur(location.pathname + location.searchStr) } })
      }
      throw erreur
    }
    // Connectée mais sans foyer (partie, retirée) : seules `/sans-foyer`, `/compte` et `/invitation` s'ouvrent. Un `403 aucun_foyer` y mène aussi (`suitLeFoyer`).
    if (!moi.household && !ouvertSansFoyer(location.pathname)) throw redirect({ to: '/sans-foyer', replace: true })
  },
  component: ConnectedShell,
  head: () => ({ meta: [{ title: navigation.titreAccueil }] }),
  errorComponent: ErreurRoute,
})

function ConnectedShell() {
  usePushReconciliation()
  return <Outlet />
}
