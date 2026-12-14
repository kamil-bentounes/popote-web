import type { HTMLAttributes } from 'react'
import { classes } from './classes'
import { sans, sansInteraction, type Interactif } from './nonInteractif'

export type SunVariant = 'ciel' | 'rose'

export type SunProps = Omit<HTMLAttributes<HTMLDivElement>, Interactif | 'children' | 'style' | 'aria-hidden'> & {
  /** Jaune par défaut (les écrans de moment fort) ; `ciel` pour l'attente et la voix, `rose` pour la fête. */
  variant?: SunVariant
}

/**
 * Le soleil du système (`.soleil`) : un décor de 700 px qui tourne (la rotation, en CSS, est coupée en mouvement réduit). Il est
 * posé par son parent (position absolue, `top` par un utilitaire) et ne dit rien : caché des lecteurs d'écran, sans rôle, jamais
 * focalisable, au type comme à l'exécution. Il déborde de son écran : le parent le rogne par `overflow: clip`, pas `hidden`, qui
 * laisserait le navigateur faire défiler l'écran sur ce débord pour montrer un contrôle du bas, et en cacher le haut ; et un lien
 * d'évitement ou tout contrôle posé au-dessus doit être positionné lui aussi, sinon le soleil le recouvre.
 */
export function Sun({ variant, className, ...reste }: SunProps) {
  // `variant` hors de la liste ne rend aucune classe de teinte : seul `ciel` ou `rose` s'écrit.
  return <div {...sans(sansInteraction(reste), ['children', 'style'])} aria-hidden="true" className={classes('soleil', (variant === 'ciel' || variant === 'rose') && `soleil--${variant}`, className)} />
}
