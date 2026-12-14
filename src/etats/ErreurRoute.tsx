import { useQueryErrorResetBoundary } from '@tanstack/react-query'
import { useRouter, type ErrorComponentProps } from '@tanstack/react-router'
import { useEffect } from 'react'
import { useUneSaisieEstEnCours } from '../pwa/saisie-en-cours'
import { estEchecDeChargementDeModule } from './chargement-module'
import { ErreurEcran } from './ErreurEcran'

const DERNIER_RECHARGEMENT = 'popote:rechargement-apres-deploiement'
// Plus long qu'un rechargement qui échoue de nouveau, plus court que l'écart entre deux déploiements.
const ECART_ENTRE_DEUX_RECHARGEMENTS_MS = 5 * 60_000

/**
 * Une page ouverte avant un déploiement demande un morceau de code que le déploiement a retiré : un rechargement la répare. Il se fait
 * seul, au plus une fois par déploiement : la date du dernier est gardée pour la session de l'onglet, et un échec qui suit de près
 * (le morceau manque encore, ou on est hors ligne) laisse l'écran et son « Réessayer ». Sans session lisible, rien n'empêcherait une
 * boucle : pas de rechargement seul.
 */
function peutRechargerSeul(maintenant: number): boolean {
  try {
    const dernier = Number(sessionStorage.getItem(DERNIER_RECHARGEMENT))
    sessionStorage.setItem(DERNIER_RECHARGEMENT, String(maintenant))
    return !(maintenant - dernier < ECART_ENTRE_DEUX_RECHARGEMENTS_MS)
  } catch {
    return false
  }
}

/**
 * La frontière d'erreur de chaque route (la règle de la spec : une frontière par route), dans la coque. Quand un morceau de code a
 * disparu, la page se recharge seule, une fois, dès qu'aucune saisie n'est en cours (`peutRechargerSeul`). « Réessayer » rejoue le
 * chargement de la route (`invalidate`), sauf quand un morceau de code n'a pas pu être chargé : le routeur garde l'échec, seul un
 * rechargement de la page repart de zéro. Une lecture qui a levé sa panne (`throwOnError`) est remise à zéro avant : sans cela,
 * l'écran remonté relèverait l'erreur gardée en cache au lieu de relire.
 */
export function ErreurRoute({ error }: ErrorComponentProps) {
  const routeur = useRouter()
  const lectures = useQueryErrorResetBoundary()
  const saisieEnCours = useUneSaisieEstEnCours()
  useEffect(() => {
    if (!saisieEnCours && estEchecDeChargementDeModule(error) && peutRechargerSeul(Date.now())) location.reload()
  }, [error, saisieEnCours])
  const reessayer = () => {
    if (estEchecDeChargementDeModule(error)) location.reload()
    else {
      // Le bouton disparaît pendant que la route se recharge : le focus tomberait sur `body`. Il reste dans le contenu.
      document.getElementById('contenu')?.focus()
      lectures.reset()
      void routeur.invalidate()
    }
  }
  return <ErreurEcran erreur={error} reessayer={reessayer} />
}
