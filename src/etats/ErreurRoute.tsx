import { useRouter, type ErrorComponentProps } from '@tanstack/react-router'
import { estEchecDeChargementDeModule } from './chargement-module'
import { ErreurEcran } from './ErreurEcran'

/**
 * La frontière d'erreur de chaque route (la règle de la spec : une frontière par route), dans la coque. « Réessayer » rejoue le
 * chargement de la route (`invalidate`), sauf quand un morceau de code n'a pas pu être chargé : le routeur garde l'échec, seul un
 * rechargement de la page repart de zéro.
 */
export function ErreurRoute({ error }: ErrorComponentProps) {
  const routeur = useRouter()
  const reessayer = () => {
    if (estEchecDeChargementDeModule(error)) location.reload()
    else {
      // Le bouton disparaît pendant que la route se recharge : le focus tomberait sur `body`. Il reste dans le contenu.
      document.getElementById('contenu')?.focus()
      void routeur.invalidate()
    }
  }
  return <ErreurEcran erreur={error} reessayer={reessayer} />
}
