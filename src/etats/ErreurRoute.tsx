import { useQueryErrorResetBoundary } from '@tanstack/react-query'
import { useRouter, type ErrorComponentProps } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { useUneSaisieEstEnCours } from '../pwa/saisie-en-cours'
import { estEchecDeChargementDeModule } from './chargement-module'
import { ErreurEcran } from './ErreurEcran'
import { useEnLigne } from './reseau'
import { mayReloadAlone } from './reload-after-deployment'

/**
 * La frontière d'erreur de chaque route (la règle de la spec : une frontière par route), dans la coque. Quand un morceau de code a
 * disparu, la page se recharge seule, une fois, dès qu'aucune saisie n'est en cours (`mayReloadAlone`). « Réessayer » rejoue le
 * chargement de la route (`invalidate`), sauf quand un morceau de code n'a pas pu être chargé : le routeur garde l'échec, seul un
 * rechargement de la page repart de zéro. Hors ligne, rien ne se recharge : la page du navigateur remplacerait l'appli sans jamais
 * revenir ; le rechargement attend le retour du réseau. Une lecture qui a levé sa panne (`throwOnError`) est remise à zéro avant :
 * sans cela, l'écran remonté relèverait l'erreur gardée en cache au lieu de relire.
 */
export function ErreurRoute({ error }: ErrorComponentProps) {
  const routeur = useRouter()
  const lectures = useQueryErrorResetBoundary()
  const saisieEnCours = useUneSaisieEstEnCours()
  const enLigne = useEnLigne()
  const moduleManquant = estEchecDeChargementDeModule(error)
  const [rechargeAuRetour, setRechargeAuRetour] = useState(false)
  useEffect(() => {
    if (!moduleManquant || !enLigne) return
    if (rechargeAuRetour || (!saisieEnCours && mayReloadAlone(Date.now()))) location.reload()
  }, [moduleManquant, enLigne, rechargeAuRetour, saisieEnCours])
  const reessayer = () => {
    if (moduleManquant) {
      if (enLigne) location.reload()
      else setRechargeAuRetour(true)
    } else {
      // Le bouton disparaît pendant que la route se recharge : le focus tomberait sur `body`. Il reste dans le contenu.
      document.getElementById('contenu')?.focus()
      lectures.reset()
      void routeur.invalidate()
    }
  }
  return <ErreurEcran erreur={error} reessayer={reessayer} />
}
