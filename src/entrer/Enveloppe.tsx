import { classes } from '../ui/classes'

/**
 * L'enveloppe du code (spec « Entrer », § 4.2) : un décor à côté de la marmite, jamais du texte. Un SVG caché des lecteurs d'écran ; les
 * couleurs lisent les jetons (papier, rose, encre), le trait est celui du système (3,5).
 */
export function Enveloppe({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 80 62" className={classes('overflow-visible stroke-encre', className)} strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round">
      <rect x="2" y="8" width="76" height="52" rx="12" className="fill-papier" />
      <path d="M2 22 40 46 78 22 66 10H14Z" className="fill-rose" />
      <path d="M2 56 28 34M78 56 52 34" fill="none" />
    </svg>
  )
}
