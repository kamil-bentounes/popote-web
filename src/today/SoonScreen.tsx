import { Link } from '@tanstack/react-router'
import { CadreEtat } from '../etats/CadreEtat'
import { etats } from '../textes/etats'
import { today as texts } from '../textes/today'

/**
 * La page d'attente d'un monde que l'accueil montre déjà mais qui n'est pas encore construit (la Semaine, le Frigo, Cuisiner, les
 * objectifs) : une tuile ne mène jamais à une erreur. La barre « Parle-moi » reste, comme sur toute page du foyer.
 */
export function SoonScreen() {
  return (
    <CadreEtat marmite="repos">
      <h1 className="titre text-titre-s">{texts.soon.title}</h1>
      <div className="mt-5 flex justify-center">
        <Link to="/" className="lien">
          {etats.retourAccueil}
        </Link>
      </div>
    </CadreEtat>
  )
}
