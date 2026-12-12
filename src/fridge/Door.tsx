import { useEffect, useState } from 'react'
import { Pot } from '../ui/Pot'
import { useMouvementReduit } from '../ui/useMouvementReduit'
import { classes } from '../ui/classes'

/** Le temps de lire le mot sur la porte fermée avant qu'elle s'ouvre (prototype : la porte attend son arrivée, puis tourne). */
const OPENS_AFTER = 700

/**
 * La porte du frigo (§ 8) : vert menthe, un aimant en marmite et un mot. Elle s'ouvre toute seule à l'arrivée et reste ouverte ; avec
 * le mouvement réduit, elle est ouverte d'emblée. Un dessin : le mot est dit à côté, pour un lecteur d'écran, par l'écran.
 */
export function Door({ word }: { word: string }) {
  const reducedMotion = useMouvementReduit()
  const [open, setOpen] = useState(reducedMotion)

  useEffect(() => {
    if (open) return
    const timer = setTimeout(() => setOpen(true), OPENS_AFTER)
    return () => clearTimeout(timer)
  }, [open])

  return (
    <div
      aria-hidden="true"
      data-door=""
      data-open={open}
      className={classes(
        'absolute inset-0 z-20 origin-left transition-transform duration-[var(--duree-ecran)] ease-sortie transform-3d',
        open ? 'pointer-events-none [transform:perspective(1400px)_rotateY(-96deg)]' : '[transform:perspective(1400px)_rotateY(0deg)]',
      )}
    >
      <div className="absolute inset-0 rounded-[30px] border-[length:var(--trait)] border-encre bg-menthe shadow-[inset_0_5px_0_rgb(255_255_255/0.45)] backface-hidden">
        <span className="absolute top-6 left-4 h-22 w-2.5 rounded-full bg-papier/45" />
        <span className="absolute inset-x-0 top-34 h-[var(--trait)] bg-encre" />
        <span className="absolute top-12 right-5 h-14 w-3.5 rounded-full border-[length:var(--trait-fin)] border-encre bg-papier" />
        <span className="absolute top-44 right-5 h-28 w-3.5 rounded-full border-[length:var(--trait-fin)] border-encre bg-papier" />
        <span className="absolute top-40 left-12 size-6 rounded-full border-[length:var(--trait-fin)] border-encre bg-jaune" />
        <span className="absolute bottom-12 left-16 size-5 rounded-full border-[length:var(--trait-fin)] border-encre bg-ciel" />
        <span className="absolute right-12 bottom-24 size-7 rounded-full border-[length:var(--trait-fin)] border-encre bg-rose" />
        <p className="absolute top-52 left-7 w-44 -rotate-3 rounded-lg border-[length:var(--trait-fin)] border-encre bg-papier px-3 pt-5 pb-3 font-titre text-titre-s leading-tight text-balance shadow-dur-petit">
          <Pot etat="repos" className="absolute -top-8 -left-2 size-14 -rotate-10" />
          {word}
        </p>
      </div>
      {/* Le dos de la porte, qu'on voit une fois ouverte : ses balconnets, sans le mot. */}
      <div className="absolute inset-0 rotate-y-180 rounded-[30px] border-[length:var(--trait)] border-encre bg-menthe-pale backface-hidden">
        <span className="absolute inset-x-3 top-24 h-3 rounded-full border-[length:var(--trait-fin)] border-encre bg-papier" />
        <span className="absolute inset-x-3 top-56 h-3 rounded-full border-[length:var(--trait-fin)] border-encre bg-papier" />
        <span className="absolute inset-x-3 bottom-20 h-3 rounded-full border-[length:var(--trait-fin)] border-encre bg-papier" />
      </div>
    </div>
  )
}
