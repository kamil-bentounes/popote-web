import type { SVGProps } from 'react'
import { classes } from './classes'
import { sans, sansInteraction, type Interactif } from './nonInteractif'

/**
 * Les signes du système en SVG : une coche, une croix, une flèche, une flèche ronde, une roue, un retour, un téléphone, un ordinateur, un cadenas,
 * un micro, une flamme, les quatre mondes de l'accueil, les signes des réglages, les deux autres onglets du frigo, un four, des plaques, un cœur,
 * un sens interdit, un plus, un moins, une horloge, trois points, un crayon, un pouce, une poignée et un appareil photo. Ils remplacent
 * les glyphes ✕ ✓ →, que la police du système ne dessine pas toujours (revue 17). Un signe n'est jamais le seul porteur du sens (WCAG 1.4.1) : il est décoratif, et le texte à côté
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
/** Relire, actualiser : la flèche qui revient sur elle-même (celle du prototype du Budget). */
export const FlecheRonde = (props: IconeProps) => <Icone {...props} trace="M20 12a8 8 0 1 1-2.5-5.8M20 4v4.5h-4.5" />
/** Les réglages : une roue dentée, son moyeu et huit dents. */
export const Roue = (props: IconeProps) => (
  <Icone {...props} trace="M12 7.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9zM12 10.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3zM12 3v4.5M12 16.5V21M3 12h4.5M16.5 12H21M5.6 5.6l3.2 3.2M15.2 15.2l3.2 3.2M5.6 18.4l3.2-3.2M15.2 8.8l3.2-3.2" />
)
/** Revenir à l'écran d'avant. */
export const Retour = (props: IconeProps) => <Icone {...props} trace="M15 5l-7 7 7 7" />
/** Un appareil photo : prendre le ticket de caisse. */
export const Camera = (props: IconeProps) => <Icone {...props} trace="M4 8h3.5L9 5.5h6L16.5 8H20v11H4zM12 10.5a3 3 0 100 6 3 3 0 000-6z" />
/** Un téléphone (la liste des appareils). */
export const Telephone = (props: IconeProps) => <Icone {...props} trace="M8 3h8a1 1 0 011 1v16a1 1 0 01-1 1H8a1 1 0 01-1-1V4a1 1 0 011-1zM11 18h2" />
/** Un ordinateur (la liste des appareils). */
export const Ordinateur = (props: IconeProps) => <Icone {...props} trace="M5 5h14v10H5zM3 19h18" />
/** Parler à Popote, à la voix (le micro de la barre « Parle-moi » et du mode vocal). */
export const Micro = (props: IconeProps) => <Icone {...props} trace="M12 4a3 3 0 013 3v4a3 3 0 01-6 0V7a3 3 0 013-3zM6 11a6 6 0 0012 0M12 17v3" />
/** La série de jours notés (« 7 jours ») ; pleine de tomate par `className` (`fill-tomate`). */
export const Flamme = (props: IconeProps) => <Icone {...props} trace="M12 2c1 4 6 6 6 12a6 6 0 01-12 0c0-3 2-4 2-7 2 1 3 3 3 5 1-3 0-6 1-10z" />
/** Les tuiles de l'accueil (prototype « Aujourd'hui ») : la semaine, le frigo, le budget, cuisiner. */
export const Calendrier = (props: IconeProps) => <Icone {...props} trace="M5 6h14v14H5zM5 10h14M9 3v4M15 3v4" />
export const Frigo = (props: IconeProps) => <Icone {...props} trace="M7 3h10a1 1 0 011 1v16a1 1 0 01-1 1H7a1 1 0 01-1-1V4a1 1 0 011-1zM6 10h12M9 6v2M9 13v3" />
export const Euro = (props: IconeProps) => <Icone {...props} trace="M12 4a8 8 0 100 16 8 8 0 000-16zM15 9.5a3.5 3.5 0 100 5M8 11h5M8 13h5" />
export const Casserole = (props: IconeProps) => <Icone {...props} trace="M5 10h14v6a3 3 0 01-3 3H8a3 3 0 01-3-3zM3 10h18M9 6h6" />
/** Un geste qui demande une preuve d'identité. */
export const Cadenas = (props: IconeProps) => <Icone {...props} trace="M7 11V8a5 5 0 0110 0v3M5 11h14v10H5z" />
/** Mes objectifs : une cible. */
export const Target = (props: IconeProps) => <Icone {...props} trace="M12 3a9 9 0 100 18 9 9 0 000-18zM12 8a4 4 0 100 8 4 4 0 000-8zM12 12h.01" />
/** Les notifications : une cloche. */
export const Bell = (props: IconeProps) => <Icone {...props} trace="M6 17v-6a6 6 0 0112 0v6l2 2H4zM10 21h4" />
/** Notre foyer : une maison. */
export const House = (props: IconeProps) => <Icone {...props} trace="M4 11l8-7 8 7v9H4zM10 20v-6h4v6" />
/** Popote et moi : une étincelle. */
export const Sparkle = (props: IconeProps) => <Icone {...props} trace="M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z" />
/** L'aide : un point d'interrogation cerclé. */
export const Help = (props: IconeProps) => <Icone {...props} trace="M12 3a9 9 0 100 18 9 9 0 000-18zM9.5 9.5a2.5 2.5 0 115 0c0 1.5-2.5 2-2.5 4M12 17h.01" />
/** Une petite bête (« Signaler un bug »). */
export const Bug = (props: IconeProps) => <Icone {...props} trace="M8 9h8v6a4 4 0 01-8 0zM12 5v4M8 12H4M16 12h4M8 16l-3 2M16 16l3 2M9 5l1.5 2M15 5l-1.5 2" />
/** Un four (les appareils d'une recette). */
export const Oven = (props: IconeProps) => <Icone {...props} trace="M4 4h16v16H4zM4 9h16M7.5 6.5h1M11 6.5h1M8 12h8v5H8z" />
/** Des plaques de cuisson, quatre feux (les appareils d'une recette). */
export const Hob = (props: IconeProps) => (
  <Icone {...props} trace="M8 5a3 3 0 1 0 0 6a3 3 0 1 0 0-6zM16 5a3 3 0 1 0 0 6a3 3 0 1 0 0-6zM8 13a3 3 0 1 0 0 6a3 3 0 1 0 0-6zM16 13a3 3 0 1 0 0 6a3 3 0 1 0 0-6z" />
)
/** « On aime ». */
export const Heart = (props: IconeProps) => <Icone {...props} trace="M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0112 7.2a4.2 4.2 0 017.5 2.6C19.5 15.4 12 20 12 20z" />
/** « Plus jamais » : un sens interdit. */
export const Never = (props: IconeProps) => <Icone {...props} trace="M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM5.6 5.6l12.8 12.8" />
/** Une de plus. */
export const Plus = (props: IconeProps) => <Icone {...props} trace="M12 5v14M5 12h14" />
/** Une de moins. */
export const Minus = (props: IconeProps) => <Icone {...props} trace="M5 12h14" />
/** Les onglets du frigo (prototype Semaine et Frigo) : le congélateur et le placard, après le frigo. */
export const Flocon = (props: IconeProps) => <Icone {...props} trace="M12 3v18M4.5 7.5l15 9M19.5 7.5l-15 9M9 4.5l3 2.5 3-2.5M9 19.5l3-2.5 3 2.5" />
export const Placard = (props: IconeProps) => <Icone {...props} trace="M4 4h16v16H4zM12 4v16M9 11v2M15 11v2" />

/** Une durée : celle d'une étape, un minuteur ; et ce qui attend le réseau (« En attente. »). */
export const Horloge = (props: IconeProps) => <Icone {...props} trace="M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 7v5l3 2" />

/** « … » : trois points, que les bouts ronds du trait dessinent. */
export const Points = (props: IconeProps) => <Icone {...props} trace="M5 12h.01M12 12h.01M19 12h.01" />

/** Changer un nom. */
export const Pencil = (props: IconeProps) => <Icone {...props} trace="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3" />
/** Ce qui se glisse pour changer de place. */
export const Poignee = (props: IconeProps) => <Icone {...props} trace="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" />
/** « On refait ? » : levé, on aime ; tourné d'un demi-tour (`rotate-180`), pas pour nous. */
export const Pouce = (props: IconeProps) => <Icone {...props} trace="M7 11v9H4v-9h3zm0 0l4-8a2 2 0 012 2v4h5a2 2 0 012 2.3l-1.2 7A2 2 0 0116.8 20H7" />
