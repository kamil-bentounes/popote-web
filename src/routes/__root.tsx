import type { QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext, HeadContent, Outlet, useRouter, useRouterState } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { BandeauReseau } from '../etats/BandeauReseau'
import { ErreurRoute } from '../etats/ErreurRoute'
import { NonTrouvee } from '../etats/NonTrouvee'
import { useEnVeille } from '../etats/useEnVeille'
import { Transverses } from '../etats/Transverses'
import { navigation } from '../textes/navigation'
import { focusArrival } from '../ui/focusArrival'

/** L'écran de cuisine continue sans réseau : le bandeau y dit ce qui marche encore (spec du monde Cuisiner, § 19). */
const KITCHEN_ROUTE = '/_connecte/cuisiner/session/$id/cuisine'

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  // Le titre par défaut, pour toute page sans titre propre (la page « introuvable ») : `index.html` n'en a plus.
  head: () => ({ meta: [{ title: navigation.titreAccueil }] }),
  component: Racine,
  errorComponent: ErreurRoute,
  notFoundComponent: NonTrouvee,
})

/**
 * Quand le CHEMIN change (pas un simple paramètre de recherche ou fragment, pas au premier chargement),
 * le focus passe au contenu : sans cela, après une navigation, un lecteur d'écran reste sur le lien
 * cliqué (WCAG 2.4.3). On suit le chemin RÉSOLU (`resolvedLocation`) : `location` change dès le début
 * de la navigation, alors que l'ancien contenu est encore à l'écran quand un chargement est lent.
 *
 * Le premier chemin résolu n'est pas toujours celui du premier chargement : une navigation partie avant
 * sa fin (la barre est déjà là pendant qu'un écran attend) le remplace sans qu'il soit jamais résolu.
 * L'entrée de l'historique les distingue : une redirection du premier chargement la remplace (même
 * index), une navigation de l'utilisateur en ouvre une autre.
 */
function useFocusAuChangementDeChemin(chemin: string | undefined, entree: number | undefined, enVeille: boolean) {
  const { history } = useRouter()
  // Lue quand la coque paraît : l'utilisateur n'a encore rien pu faire dans l'application.
  const [arrivee] = useState(() => ({ chemin: history.location.pathname, entree: history.location.state.__TSR_index }))
  const precedent = useRef<string | null>(null)
  const enAttente = useRef(false)
  useEffect(() => {
    if (chemin === undefined) return
    const change = precedent.current === null ? entree !== arrivee.entree && chemin !== arrivee.chemin : precedent.current !== chemin
    if (change) {
      // Sous l'écran de réveil la coque est inerte : le focus n'y va pas. La navigation qui a réveillé l'API (un lien cliqué) se
      // termine souvent là : on garde le focus pour l'instant où l'écran part, sans quoi il retournerait au lien cliqué.
      if (enVeille) enAttente.current = true
      else focusArrival()
    }
    precedent.current = chemin
  }, [chemin, entree, arrivee, enVeille])
  useEffect(() => {
    // Cet effet vient après celui de l'écran (un enfant) : le focus qu'il y rend à l'élément d'avant est repris ici.
    if (enVeille || !enAttente.current) return
    enAttente.current = false
    focusArrival()
  }, [enVeille])
}

function Racine() {
  const chemin = useRouterState({ select: (etat) => etat.resolvedLocation?.pathname })
  const entree = useRouterState({ select: (etat) => etat.resolvedLocation?.state.__TSR_index })
  // Tant que l'écran de réveil est là, rien de la coque (lien d'évitement compris) ne reçoit ni focus ni clic : il est hors de `#coque`.
  const enVeille = useEnVeille()
  const inKitchen = useRouterState({ select: (etat) => etat.matches.some((match) => match.routeId === KITCHEN_ROUTE) })
  useFocusAuChangementDeChemin(chemin, entree, enVeille)
  return (
    <>
      <HeadContent />
      <div id="coque" inert={enVeille}>
        <a
          className="evitement"
          href="#contenu"
          onClick={(evenement) => {
            evenement.preventDefault()
            document.getElementById('contenu')?.focus()
          }}
        >
          {navigation.allerAuContenu}
        </a>
        <BandeauReseau enCuisine={inKitchen} />
        <main id="contenu" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
      <Transverses />
    </>
  )
}
