import { etats } from '../textes/etats'
import { classes } from '../ui/classes'
import { useEnLigne } from './reseau'
import { useAnnonce } from './useAnnonce'

/**
 * L'état de chargement d'une route (`defaultPendingComponent`, F19b) : un texte, et des blocs-squelettes aux couleurs du système
 * (`.squelette`, le filet) à la place de ce qui arrive. Le squelette ne pulse que 5 fois, 4,5 s en tout (moins de 5 s : WCAG 2.2.2), et finit à pleine opacité et jamais sous
 * `prefers-reduced-motion`. La région `status` est montée vide et reçoit son texte après le montage : c'est ce qui la fait annoncer
 * (une région posée avec son texte déjà dedans ne l'est pas de façon fiable). Le texte visible est caché des lecteurs d'écran : la
 * région le dit déjà. Hors ligne, la route attend le retour du réseau (sa lecture est en pause) : la phrase le dit, au lieu d'un
 * « Un instant… » sans fin. Aucun Motion : la route en attente s'affiche aussi hors d'un fournisseur de mouvement.
 */
export function Chargement({ className }: { className?: string }) {
  const phrase = useEnLigne() ? etats.chargement : etats.chargementHorsLigne
  const dit = useAnnonce(phrase)
  return (
    <div className={classes('flex flex-col gap-4 p-4', className)}>
      <p aria-hidden="true" className="texte-doux">{phrase}</p>
      <output className="sr-seul">{dit}</output>
      <div aria-hidden="true" className="squelette h-9 w-2/3" />
      <div aria-hidden="true" className="squelette h-24 w-full" />
      <div aria-hidden="true" className="squelette h-24 w-full" />
    </div>
  )
}
