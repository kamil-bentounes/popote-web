import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { autreMembre, useFoyer } from '../api/ressources/foyer'
import { compte as textes } from '../textes/compte'
import { Enter } from '../ui/Enter'
import { Croix, Fleche, Retour } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { TelechargerMesDonnees } from './TelechargerMesDonnees'

/**
 * « Tu pars ? » (spec « Entrer », § 4.10) : quitter le foyer, ou tout supprimer. On n'y vient que d'un foyer (la route y veille). Seule
 * dedans, quitter n'a pas de sens : le foyer disparaîtrait avec elle, et seul « Supprimer mon compte » reste.
 */
export function PagePartir() {
  const { data: foyer } = useFoyer()
  const autre = autreMembre(foyer)

  return (
    <Screen className="min-h-dvh px-4.5 pt-11.5 pb-10">
      <div className="mx-auto flex max-w-130 flex-col gap-3">
        <Enter rang={0}>
          <Link to="/compte" activeOptions={{ exact: true }} aria-label={textes.retourEnArriere} className="bouton bouton--blanc bouton--petit size-11.5 p-0 text-[22px]">
            <Retour />
          </Link>
        </Enter>
        <Enter rang={1} className="flex items-end justify-between gap-3">
          <h1 className="titre text-titre-l">{textes.tuPars}</h1>
          <Pot etat="inquiet" className="size-29.5 flex-none" />
        </Enter>
        <Enter rang={2}>
          <p className="text-gris">{autre ? textes.dansLesDeuxCas(autre.first_name) : textes.seuleDansLeFoyer}</p>
        </Enter>
        {autre && (
          <Enter rang={3}>
            <Choix to="/compte/quitter" signe={<Fleche />} sens="change" titre={textes.quitterLeFoyer} detail={textes.quitterLeFoyerDetail} />
          </Enter>
        )}
        <Enter rang={4}>
          <Choix to="/compte/supprimer" signe={<Croix />} sens="perd" titre={textes.supprimerMonCompte} detail={textes.supprimerMonCompteDetail} />
        </Enter>
        <Enter rang={5} className="mt-2 flex flex-col">
          <Link to="/compte" activeOptions={{ exact: true }} className="bouton">
            {textes.finalementJeReste}
          </Link>
        </Enter>
        <Enter rang={6}>
          <TelechargerMesDonnees variant="lien">{textes.telechargerDAbord}</TelechargerMesDonnees>
        </Enter>
      </div>
    </Screen>
  )
}

interface ChoixProps {
  to: '/compte/quitter' | '/compte/supprimer'
  signe: ReactNode
  sens: 'change' | 'perd'
  titre: string
  detail: string
}

/** Un bloc à toucher qui mène au geste : son signe (celui des lignes d'effet), son nom, ce qu'il fait. */
function Choix({ to, signe, sens, titre, detail }: ChoixProps) {
  return (
    <Link
      to={to}
      className="bloc block p-4 text-encre no-underline focus-visible:outline-4 focus-visible:outline-offset-3 focus-visible:outline-encre"
    >
      <span data-sens={sens} className="effet items-start p-0">
        <i aria-hidden="true">{signe}</i>
        <span>
          <b className="block font-titre text-titre-s font-semibold">{titre}</b> <span className="mt-0.5 block text-note text-gris">{detail}</span>
        </span>
      </span>
    </Link>
  )
}
