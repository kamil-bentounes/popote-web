import { Link } from '@tanstack/react-router'
import { etats } from '../textes/etats'
import { Block } from '../ui/Block'
import { Pot } from '../ui/Pot'

/**
 * La page « introuvable », rendue dans la coque (la route `$` et le `notFoundComponent` de la racine). Une page, non une alerte : une
 * adresse inconnue n'interrompt personne, elle a son titre de niveau 1 et rien n'est annoncé. La marmite est décorative ; pas de
 * « Réessayer » (recommencer ne trouverait rien de plus), seulement le retour. Ni Motion ni `Enter` : elle s'affiche aussi hors d'un
 * fournisseur de mouvement, comme l'écran d'erreur.
 */
export function NonTrouvee() {
  return (
    <div className="flex flex-col items-center gap-6 px-4 py-8">
      <Pot etat="inquiet" className="size-36" />
      <Block className="w-full max-w-sm px-6 py-5 text-center">
        <h1 className="titre text-titre-s">{etats.introuvableTitre}</h1>
        <p className="mt-2">{etats.introuvableAide}</p>
        <div className="mt-5 flex justify-center">
          <Link to="/" className="lien">{etats.retourAccueil}</Link>
        </div>
      </Block>
    </div>
  )
}
