import type { ReactNode } from 'react'
import type { EtatMarmite } from '../ui/etatsMarmite'
import { Block } from '../ui/Block'
import { classes } from '../ui/classes'
import { Pot } from '../ui/Pot'

/**
 * La mise en page commune des écrans d'état (l'erreur, la page introuvable, « trop de demandes ») : la marmite décorative, puis un bloc
 * centré qui porte le texte et les gestes. La marmite n'a pas d'`annonce` : chaque écran n'a qu'une région annoncée, la sienne.
 * Ni Motion ni `Enter` : ces écrans s'affichent aussi quand le fournisseur de mouvement manque ou a échoué.
 */
export function CadreEtat({ marmite, className, children }: { marmite: EtatMarmite; className?: string; children: ReactNode }) {
  return (
    <div className={classes('flex flex-col items-center gap-6 px-4 py-8', className)}>
      <Pot etat={marmite} className="size-36" />
      <Block className="w-full max-w-sm px-6 py-5 text-center">{children}</Block>
    </div>
  )
}
