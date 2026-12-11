import type { ReactNode } from 'react'
import { Enter } from '../ui/Enter'
import { classes } from '../ui/classes'
import type { EtatMarmite } from '../ui/etatsMarmite'
import { Ground } from '../ui/Ground'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sun, type SunVariant } from '../ui/Sun'

/*
 * (Tailwind ne lit que des noms de classe écrits en entier : jamais de `${préfixe}grid`.)
 * La mise en page des écrans d'avant la connexion (spec « Entrer », § 4 et § 8). Un téléphone : le décor (soleil, marmite, sol) en haut, le
 * contenu dessous. Un PC (900 px et plus) : deux moitiés, le décor à gauche sur toute la hauteur, le contenu à droite dans une colonne de
 * 340 px centrée. 900 px n'est pas un jeton : c'est le seuil de la spec (`min-[900px]:`).
 */

/**
 * Sur un téléphone, écran par écran (maquette) : la hauteur du sol (porte : 300 px, code : 268 px, empreinte : 332 px, invitation : 292 px,
 * bienvenue : 286 px, issue d'un lien : 300 px), la place de ce qui est posé au-dessus et la taille de la marmite. La place descend sous
 * le sol d'assez pour que sa courbe, plus basse aux bords, ne soit pas rognée.
 */
const DISPOSITIONS = {
  porte: { sol: 'top-75', place: 'pt-26', marmite: 'size-48' },
  code: { sol: 'top-67', place: 'pt-24 pb-12', marmite: 'size-40' },
  cle: { sol: 'top-83', place: 'pt-29 pb-16', marmite: 'size-48' },
  invitation: { sol: 'top-73', place: 'pt-30 pb-19', marmite: 'size-48' },
  bienvenue: { sol: 'top-71.5', place: 'pt-23 pb-7', marmite: 'size-44' },
  issue: { sol: 'top-75', place: 'pt-26 pb-4.5', marmite: 'size-48' },
} as const

/** Au centre du décor : la marmite, ou une autre figure (la pastille de l'empreinte), déjà à sa taille. */
type Figure = { marmite: EtatMarmite; figure?: never } | { figure: ReactNode; marmite?: never }

type Props = Figure & {
  soleil?: SunVariant
  /** Ce qui se pose à côté de la marmite (l'enveloppe du code) ; positionné par l'appelant, dans un conteneur `relative`. */
  decor?: ReactNode
  /** Posé sur le décor, sous la marmite : la marque et son accroche. */
  marque?: ReactNode
  /** Le bouton « retour », en haut à gauche de l'écran. */
  retour?: ReactNode
  /** Une bulle de la marmite, au-dessus d'elle. */
  bulle?: ReactNode
  /** Le calque de confettis : il se pose dans le décor, qui le rogne. */
  fete?: ReactNode
  /** L'écran dont c'est le décor, pour sa mise en page sur un téléphone. */
  disposition?: keyof typeof DISPOSITIONS
  children: ReactNode
}

export function DecorEntree({ soleil, marmite, figure, decor, marque, retour, bulle, fete, disposition = 'porte', children }: Props) {
  return (
    <Screen className="relative min-h-dvh min-[900px]:grid min-[900px]:grid-cols-2">
      {retour}
      <div className="relative overflow-hidden min-[900px]:flex min-[900px]:flex-col min-[900px]:items-center min-[900px]:justify-center min-[900px]:border-r-[length:var(--trait)] min-[900px]:border-encre">
        <Sun
          variant={soleil}
          // Sur un PC le soleil devient un grand décor, centré sur sa moitié (1600 px : la maquette PC).
          className="min-[900px]:top-1/2 min-[900px]:-mt-[50rem] min-[900px]:size-[100rem] min-[900px]:-ml-[50rem]"
        />
        <Ground className={classes(DISPOSITIONS[disposition].sol, 'min-[900px]:hidden')} />
        <div className={classes('relative flex flex-col items-center', DISPOSITIONS[disposition].place, 'min-[900px]:pt-0 min-[900px]:pb-0')}>
          <Enter rang={0} className="relative">
            {bulle}
            {marmite === undefined ? figure : <Pot etat={marmite} className={classes(DISPOSITIONS[disposition].marmite, 'min-[900px]:size-80')} />}
            {decor}
          </Enter>
          {marque}
        </div>
        {fete}
      </div>
      <div className="relative flex flex-col px-4.5 min-[900px]:items-center min-[900px]:justify-center min-[900px]:px-0">
        <div className="w-full min-[900px]:max-w-85">{children}</div>
      </div>
    </Screen>
  )
}
