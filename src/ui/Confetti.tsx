import * as m from 'motion/react-m'
import { useEffect, useEffectEvent, useRef, useState, type HTMLAttributes } from 'react'
import { classes } from './classes'
import { COULEURS_CONFETTI, graineAleatoire, trajectoires, type Trajectoire } from './confetti'
import { variantesConfetti } from './mouvement'
import { sans, sansInteraction, type Interactif } from './nonInteractif'
import { useMouvementReduit } from './useMouvementReduit'

const NOMBRE_PAR_DEFAUT = 30

/**
 * Le filet : un jet dure 2 s au plus ; passé 3 s, le calque s'en va même si Motion n'a jamais rendu la main (onglet masqué, animation
 * sautée, préférence de mouvement qui change en vol). Sans lui, le calque resterait et le déclencheur serait muet à jamais.
 */
const FILET_MS = 3000

const nombreDeParticules = (nombre: number): number => (Number.isFinite(nombre) ? Math.max(0, Math.floor(nombre)) : NOMBRE_PAR_DEFAUT)

export type ConfettiProps = Omit<HTMLAttributes<HTMLDivElement>, Interactif | 'children' | 'style' | 'aria-hidden' | `dangerously${string}`> & {
  /** Un compteur que le parent incrémente à chaque réussite : chaque valeur PLUS GRANDE que la précédente lance un jet. La valeur de départ, et une valeur qui baisse (un compteur remis à zéro), ne lancent rien. */
  declencheur: number
  /** D'où part le jet, en px depuis le coin haut gauche du calque (le plus proche parent positionné). */
  origine: { x: number; y: number }
  /** Une graine fixe rejoue le même jet (le banc et les tests) ; sans elle, chaque jet tire la sienne du navigateur. */
  graine?: number
  /** Combien de particules, 60 au plus ; 30 par défaut. Une valeur qui n'est pas un entier positif est arrondie vers le bas, ou ramenée au défaut : un effet décoratif ne fait pas tomber l'écran. */
  nombre?: number
}

interface Particule extends Trajectoire {
  id: number
}

/**
 * Les confettis du système (règle 7 : une réussite se fête, une seule fois). Un calque décoratif, caché, qui ne prend aucun toucher
 * (`.confetti-calque`), posé sur le plus proche parent positionné et qu'il rogne ; chaque particule est un `m.i` que Motion fait voler
 * (`variantesConfetti`) puis qu'on retire. Un seul jet à la fois : un déclencheur qui arrive pendant le vol n'ajoute rien (il ne
 * s'empile pas, il ne se met pas en file). Rien du tout en mouvement réduit : la joie de la marmite et le texte disent la réussite,
 * le mouvement n'y ajoute que de la fête. Le calque ne dit rien aux lecteurs d'écran : l'écran annonce la réussite lui-même.
 * Le calque n'existe que le temps du jet, et porte alors `data-confettis="en-vol"` : `attendLeRepos` (banc) guette sa disparition.
 */
export function Confetti({ declencheur, origine, graine, nombre = NOMBRE_PAR_DEFAUT, className, ...reste }: ConfettiProps) {
  const reduit = useMouvementReduit()
  const [vol, setVol] = useState<Particule[]>([])
  const vu = useRef(declencheur)

  const lance = useEffectEvent(() => {
    if (reduit) return
    const tirage = trajectoires(graine ?? graineAleatoire(), nombreDeParticules(nombre)).map((t, id) => ({ ...t, id }))
    // Un jet en cours reste tel quel : l'état courant décide, non une valeur lue avant.
    setVol((courant) => (courant.length > 0 ? courant : tirage))
  })

  useEffect(() => {
    const precedent = vu.current
    if (precedent === declencheur) return
    vu.current = declencheur
    if (declencheur > precedent) lance()
  }, [declencheur])

  const enVol = vol.length > 0
  useEffect(() => {
    if (!enVol) return
    const minuteur = setTimeout(() => setVol([]), FILET_MS)
    return () => clearTimeout(minuteur)
  }, [enVol])

  // Un passage en mouvement réduit en plein vol : Motion coupe alors les déplacements, les particules resteraient empilées sur l'origine.
  // oxlint-disable-next-line react/set-state-in-effect -- une préférence de l'utilisateur change : on arrête le jet, on ne dérive pas un état
  useEffect(() => void (reduit && setVol((courant) => (courant.length > 0 ? [] : courant))), [reduit])

  // Pas de calque au repos : un calque vide, posé par-dessus l'écran, rendrait « incomplet » (recouvert) le contraste de tout le texte dessous aux yeux d'axe.
  if (!enVol || reduit) return null
  return (
    <div
      {...sans(sansInteraction(reste), /^(children|style|dangerously.*)$/)}
      aria-hidden="true"
      className={classes('confetti-calque', className)}
      data-confettis="en-vol"
    >
      {vol.map((particule) => (
        <m.i
          key={particule.id}
          {...variantesConfetti(particule)}
          className={`confetti confetti--${particule.couleur % COULEURS_CONFETTI}`}
          style={{ left: origine.x, top: origine.y }}
          onAnimationComplete={() => setVol((courant) => courant.filter((p) => p.id !== particule.id))}
        />
      ))}
    </div>
  )
}
