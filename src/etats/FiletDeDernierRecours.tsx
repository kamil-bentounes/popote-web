import { Component, useEffect, useRef, type ReactNode } from 'react'
import { trackError } from '../error-tracking/report'
import { phraseDErreur } from './phrase-erreur'
import { etats } from '../textes/etats'
import { ContenuErreur } from './ErreurEcran'

/**
 * La page quand TOUT a planté : la racine des routes, le routeur, le client de requêtes ou le fournisseur de mouvement. Plus de coque, plus de
 * lien d'évitement, plus de routeur : elle se suffit. Un `<main>` (qui reçoit le focus : l'alerte vient d'être insérée), le contenu de l'écran d'erreur
 * (la phrase du catalogue, jamais le message de l'erreur), un lien ordinaire vers « / » (une navigation complète, qui repart de zéro) et
 * « Réessayer », qui recharge la page. Ni routeur, ni Motion, ni requête : rien de ce qui a peut-être planté.
 */
function PageDeDernierRecours({ erreur, recharge }: { erreur: unknown; recharge: () => void }) {
  const principal = useRef<HTMLElement>(null)
  useEffect(() => {
    document.title = etats.erreurTitre
    principal.current?.focus()
  }, [])
  return (
    <main ref={principal} tabIndex={-1} className="min-h-dvh outline-none">
      <ContenuErreur erreur={erreur} reessayer={recharge} retour={<a href="/" className="lien">{etats.retourAccueil}</a>} />
    </main>
  )
}

interface Props {
  children: ReactNode
  /** Pour les tests : le rechargement de la page. */
  recharge?: () => void
}

interface Etat {
  /** Dans une boîte : `undefined` (un `throw undefined`) est une erreur comme une autre. */
  erreur: { valeur: unknown } | null
}

/**
 * Le dernier filet de `main.tsx`, autour de tout le reste. Une frontière d'erreur de React attrape les erreurs de RENDU (pas celles d'un
 * gestionnaire d'événement ni d'une promesse, que le suivi des erreurs voit par ses écouteurs, `startErrorTracking`). Les routes ont chacune la leur (`ErreurRoute`) :
 * celle-ci ne sert que si la racine, le routeur ou un fournisseur lui-même plante.
 */
export class FiletDeDernierRecours extends Component<Props, Etat> {
  override state: Etat = { erreur: null }

  static getDerivedStateFromError(valeur: unknown): Etat {
    return { erreur: { valeur } }
  }

  override componentDidCatch(valeur: unknown): void {
    const { reference } = phraseDErreur(valeur)
    // La référence seulement : ni message, ni pile, ni détail (React et le navigateur gardent les leurs dans la console).
    console.error('erreur de dernier recours :', reference ?? 'sans référence')
    trackError(valeur, { mechanism: 'last-resort', reference })
  }

  override render(): ReactNode {
    const { erreur } = this.state
    if (erreur === null) return this.props.children
    return <PageDeDernierRecours erreur={erreur.valeur} recharge={this.props.recharge ?? (() => window.location.reload())} />
  }
}
