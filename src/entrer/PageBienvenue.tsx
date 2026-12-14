import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { myGoalsOptions } from '../api/ressources/goals'
import { useMoi } from '../api/ressources/moi'
import { invitation as textes } from '../textes/invitation'
import { Block } from '../ui/Block'
import { Confetti } from '../ui/Confetti'
import { Enter } from '../ui/Enter'
import { DecorEntree } from './DecorEntree'
import { origineDesConfettis } from './origine-des-confettis'

/** La joie de l'arrivée, puis la marmite parle (maquette). */
const JOIE_MS = 1300

/**
 * La bienvenue dans le foyer qu'on vient de rejoindre (spec « Entrer », § 4.8). Des trois blocs de la spec, seul celui des objectifs est
 * là, et seulement s'ils manquent : le congélateur et la semaine attendent que l'API les dise (R9).
 */
export function PageBienvenue() {
  const { data: moi } = useMoi()
  const { data: goals } = useQuery(myGoalsOptions)
  const [parle, setParle] = useState(false)
  // Les confettis partent quand leur déclencheur monte : il passe à 1 une fois l'écran posé, et n'y revient jamais.
  const [fete, setFete] = useState(0)
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- lancer la fête au montage : un effet, pas un état dérivé
    setFete(1)
    const minuteur = setTimeout(() => setParle(true), JOIE_MS)
    return () => clearTimeout(minuteur)
  }, [])

  return (
    <DecorEntree soleil="rose" disposition="bienvenue" marmite={parle ? 'parole' : 'joie'} fete={<Confetti declencheur={fete} origine={origineDesConfettis()} />}>
      <div className="flex flex-col gap-3 pt-2.5 pb-8 min-[900px]:pt-0 min-[900px]:pb-0">
        <Enter rang={1}>
          <h1 className="titre text-center text-titre-m">{textes.bienvenue(moi.display_name)}</h1>
        </Enter>
        {goals?.latest === null && (
          <Enter rang={2}>
            <Block className="flex items-center gap-3 px-4 py-3.5">
              <span
                aria-hidden="true"
                className="grid size-11.5 flex-none place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-rose-pale font-titre text-bouton"
              >
                ★
              </span>
              <p>
                <b>{textes.objectifsDebut}</b>
                {textes.objectifsFin}
              </p>
            </Block>
          </Enter>
        )}
        <Enter rang={3}>
          <Link to="/" className="bouton">
            {textes.entrerDansLaCuisine}
          </Link>
        </Enter>
      </div>
    </DecorEntree>
  )
}
