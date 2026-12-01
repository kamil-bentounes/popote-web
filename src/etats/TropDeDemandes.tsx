import { useEffect, useId, useState, type ReactNode } from 'react'
import { limite } from '../textes/limite'
import { Button } from '../ui/Button'
import { CadreEtat } from './CadreEtat'
import { useCompteARebours } from './compte-a-rebours'
import { dureeLisible } from './duree-lisible'

interface ContenuProps {
  /** Les secondes qu'il reste ; 0 : on peut réessayer. */
  restant: number
  reessayer: () => void
  retour: ReactNode
  className?: string
}

/**
 * Ce que l'on voit de « trop de demandes » : la marmite qui dort (la connexion est en pause), le titre, l'attente en mots qui décompte,
 * et « Réessayer » en pause jusqu'à zéro (`aria-disabled` : il reste dans l'ordre du clavier, le focus ne saute pas, et à zéro il se
 * réveille sans que le focus bouge). La SEULE région annoncée est un `status` posé vide puis rempli après le montage : il dit deux
 * choses, au début (la durée du départ) et à zéro. Le nombre qui décompte est HORS de cette région : il ne s'annonce pas à chaque seconde.
 * La marmite n'a pas d'`annonce` (sa phrase « Popote se réveille » serait fausse ici).
 */
export function ContenuLimite({ restant, reessayer, retour, className }: ContenuProps) {
  const [depart] = useState(restant)
  const attente = useId()
  const annonce = restant > 0 ? limite.annonceDebut(dureeLisible(depart)) : limite.prete
  const [dit, setDit] = useState('')
  // oxlint-disable-next-line react/set-state-in-effect -- synchroniser une région `status` (technologie d'assistance), pas dériver un état
  useEffect(() => setDit(annonce), [annonce])
  return (
    <CadreEtat marmite="sommeil" className={className}>
      <h1 className="titre text-titre-s">{limite.titre}</h1>
      <p id={attente} className="mt-2">{restant > 0 ? limite.reessaieDans(dureeLisible(restant)) : limite.prete}</p>
      <output className="sr-seul">{dit}</output>
      <div className="mt-5 flex flex-col items-center gap-3">
        <Button pause={restant > 0} onClick={reessayer} aria-describedby={attente}>
          {limite.reessayer}
        </Button>
        {retour}
      </div>
    </CadreEtat>
  )
}

/** L'écran, branché sur l'horloge : `secondes` est le `Retry-After` de l'erreur (borné, lu par le client), `cle` l'erreur elle-même (voir `useCompteARebours`). */
export function TropDeDemandes({ secondes, cle, ...reste }: Omit<ContenuProps, 'restant'> & { secondes: number; cle?: object }) {
  return <ContenuLimite restant={useCompteARebours(secondes, cle)} {...reste} />
}
