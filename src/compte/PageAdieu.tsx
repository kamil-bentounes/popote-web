import { Link } from '@tanstack/react-router'
import { useEffect } from 'react'
import { DecorEntree } from '../entrer/DecorEntree'
import { compte as textes } from '../textes/compte'
import { Enter } from '../ui/Enter'
import { oublieLAdieu } from './adieu'

/**
 * `/adieu` (spec « Entrer », § 4.10) : le compte est supprimé. L'écran ne se montre qu'une fois : quitté, il oublie l'annonce, et y revenir
 * (le bouton « précédent ») mène à la porte.
 */
export function PageAdieu() {
  useEffect(() => oublieLAdieu, [])
  return (
    <DecorEntree soleil="ciel" marmite="inquiet" disposition="issue">
      <div className="flex flex-col gap-3 pt-6 pb-8 text-center min-[900px]:pt-0 min-[900px]:pb-0">
        <Enter rang={1}>
          <h1 className="titre text-titre-m">{textes.cEstSupprime}</h1>
        </Enter>
        <Enter rang={2}>
          <p className="text-gris">{textes.merci}</p>
        </Enter>
        <Enter rang={3} className="mt-3 flex flex-col">
          <Link to="/entrer" replace className="bouton bouton--blanc">
            {textes.fermer}
          </Link>
        </Enter>
      </div>
    </DecorEntree>
  )
}
