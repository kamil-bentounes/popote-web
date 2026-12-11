import * as m from 'motion/react-m'
import { classes } from '../ui/classes'
import { variantesAnneau } from '../ui/mouvement'
import { useMouvementReduit } from '../ui/useMouvementReduit'

/**
 * La grande pastille de l'empreinte (spec « Entrer », § 4.3) : un rond de papier, l'empreinte au trait, et l'anneau menthe qui se ferme
 * autour pendant que la personne pose son doigt. Un décor : c'est le bouton qui dit l'attente.
 */
export function PastilleEmpreinte({ ferme, className }: { ferme: boolean; className?: string }) {
  const reduit = useMouvementReduit()
  return (
    <div aria-hidden="true" className={classes('relative grid place-items-center rounded-full border-[length:var(--trait)] border-encre bg-papier shadow-dur', className)}>
      {ferme && (
        // Le cercle part du haut (`-rotate-90`) et déborde de la pastille, comme l'anneau de la maquette.
        <svg viewBox="0 0 100 100" className="absolute -inset-4 size-[calc(100%+2rem)] -rotate-90 overflow-visible">
          <m.circle cx="50" cy="50" r="46" fill="none" strokeWidth="9" strokeLinecap="round" className="stroke-menthe" {...variantesAnneau(reduit)} />
        </svg>
      )}
      <svg viewBox="0 0 48 48" fill="none" strokeWidth="2.6" strokeLinecap="round" className="size-[56%] stroke-encre">
        <path d="M14 40c-3-6-3-13 0-19a11.5 11.5 0 0 1 21 3c1.6 6 .6 12-2 17" />
        <path d="M19 42c-2.5-6-2.5-12 0-17a6 6 0 0 1 11 2c1.2 5 .5 10-1.5 15" />
        <path d="M24.5 27c.8 5 .3 10-1.5 15" />
        <path d="M9 30c-.5-5 .5-10 3.5-14M18 9.5a15.5 15.5 0 0 1 19 6" />
      </svg>
    </div>
  )
}
