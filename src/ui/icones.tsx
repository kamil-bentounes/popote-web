import type { SVGProps } from 'react'
import { classes } from './classes'
import { sans, sansInteraction, type Interactif } from './nonInteractif'

/**
 * Les signes du système en SVG : une coche, une croix, une flèche, un retour, un téléphone, un ordinateur, un micro, une flamme. Ils remplacent les glyphes ✕ ✓ →, que la police du système ne
 * dessine pas toujours (revue 17). Un signe n'est jamais le seul porteur du sens (WCAG 1.4.1) : il est décoratif, et le texte à côté
 * dit la même chose. Ils prennent la couleur du texte (`currentColor`) ; la taille vient du contexte (`.effet`, `.suivi`) ou de `className`.
 */
type IconeProps = Omit<SVGProps<SVGSVGElement>, Interactif | `aria-${string}` | 'children' | 'focusable' | 'viewBox' | 'style'>

// Un signe décoratif n'a ni nom ni voix : JSX ne vérifie pas les attributs à trait d'union, donc on les retire à l'exécution.
const NI_NOM_NI_STYLE = /^(aria-.*|style|children|focusable|viewBox)$/

function Icone({ trace, className, ...reste }: IconeProps & { trace: string }) {
  return (
    <svg {...sans(sansInteraction(reste), NI_NOM_NI_STYLE)} viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={classes('icone', className)}>
      <path d={trace} />
    </svg>
  )
}

/** Fait, juste, reste. */
export const Coche = (props: IconeProps) => <Icone {...props} trace="M5 12.5l4.5 4.5L19 7.5" />
/** Disparaît, retiré. */
export const Croix = (props: IconeProps) => <Icone {...props} trace="M6 6l12 12M18 6L6 18" />
/** Change, suite. */
export const Fleche = (props: IconeProps) => <Icone {...props} trace="M5 12h14M13 6l6 6-6 6" />
/** Revenir à l'écran d'avant. */
export const Retour = (props: IconeProps) => <Icone {...props} trace="M15 5l-7 7 7 7" />
/** Un téléphone (la liste des appareils). */
export const Telephone = (props: IconeProps) => <Icone {...props} trace="M8 3h8a1 1 0 011 1v16a1 1 0 01-1 1H8a1 1 0 01-1-1V4a1 1 0 011-1zM11 18h2" />
/** Un ordinateur (la liste des appareils). */
export const Ordinateur = (props: IconeProps) => <Icone {...props} trace="M5 5h14v10H5zM3 19h18" />
/** Parler à Popote, à la voix (le micro de la barre « Parle-moi » et du mode vocal). */
export const Micro = (props: IconeProps) => <Icone {...props} trace="M12 4a3 3 0 013 3v4a3 3 0 01-6 0V7a3 3 0 013-3zM6 11a6 6 0 0012 0M12 17v3" />
/** La série de jours notés (« 7 jours ») ; pleine de tomate par `className` (`fill-tomate`). */
export const Flamme = (props: IconeProps) => <Icone {...props} trace="M12 2c1 4 6 6 6 12a6 6 0 01-12 0c0-3 2-4 2-7 2 1 3 3 3 5 1-3 0-6 1-10z" />
