import { Link } from '@tanstack/react-router'
import { useEffect, type ReactNode } from 'react'
import { checkForNewVersion } from '../pwa/new-version'
import { etats } from '../textes/etats'
import { navigation } from '../textes/navigation'
import { useHidesTalkBar } from '../today/talk-bar-visibility'
import { CadreEtat } from './CadreEtat'

interface ContenuIntrouvableProps {
  retour: ReactNode
  /** Ce qui manque, quand ce n'est pas la page : une session que l'API ne trouve plus, par exemple. */
  titre?: string
  aide?: string
}

/**
 * Ce que l'on voit d'une page « introuvable », rendue dans la coque (la route `$` et le `notFoundComponent` de la racine). Une page, non une alerte : une
 * adresse inconnue n'interrompt personne, elle a son titre de niveau 1 et rien n'est annoncé. La marmite est décorative ; pas de
 * « Réessayer » (recommencer ne trouverait rien de plus), seulement le retour. Ni Motion ni `Enter` : elle s'affiche aussi hors d'un
 * fournisseur de mouvement, comme l'écran d'erreur.
 */
export function ContenuIntrouvable({ retour, titre = etats.introuvableTitre, aide = etats.introuvableAide }: ContenuIntrouvableProps) {
  return (
    <CadreEtat marmite="inquiet">
      <h1 className="titre text-titre-s">{titre}</h1>
      <p className="mt-2">{aide}</p>
      <div className="mt-5 flex justify-center">{retour}</div>
    </CadreEtat>
  )
}

/**
 * La page, avec son lien du routeur. Le banc, qui n'a pas de routeur, rend `ContenuIntrouvable` avec un simple geste. Un `notFound()`
 * levé sous la coque connectée s'y affiche : la page cache alors la barre « Parle-moi », comme l'écran d'erreur.
 */
export function NonTrouvee() {
  useHidesTalkBar()
  // Un `notFound()` levé par un chargeur n'exécute pas le `head` de la route fautive (ni celui de la route `$`, qui n'est pas appariée) :
  // la page prend elle-même son titre (WCAG 2.4.2). Pour la route `$`, c'est le même texte que son `head`.
  useEffect(() => void (document.title = navigation.titreIntrouvable), [])
  // Une page ouverte avant un déploiement ne connaît pas les pages qu'il ajoute : s'il y a une nouvelle version, elle prend la main et la
  // page se recharge (`MiseAJour`) ; sinon la page reste, elle est vraiment introuvable.
  useEffect(() => void checkForNewVersion(), [])
  return <ContenuIntrouvable retour={<Link to="/" className="lien">{etats.retourAccueil}</Link>} />
}
