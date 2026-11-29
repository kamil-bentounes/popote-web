import * as m from 'motion/react-m'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { maintien } from '../textes/maintien'
import { Button } from './Button'
import { variantesMaintien, type PhaseMaintien } from './mouvement'
import { useMouvementReduit } from './useMouvementReduit'

/** Règle 8 du système : « un appui de 2 secondes » confirme un geste grave (supprimer, retirer quelqu'un). Défini ici une seule fois. */
export const DUREE_MAINTIEN_MS = 2000

export interface HoldButtonProps {
  /**
   * Appelé une seule fois par maintien abouti. Le bouton reste armé ensuite : un second maintien rappelle `onHold`. Un écran dont l'action est
   * asynchrone passe donc `preuveFaite` à faux ou démonte le bouton, sinon deux maintiens feraient deux fois l'action.
   */
  onHold: () => void
  /** Ce que dit le bouton au repos (« Maintiens pour supprimer »). */
  label: string
  /** Ce qu'il dit une fois le geste fait (« Supprimé »). */
  doneLabel: string
  /** Lu comme description du bouton ; par défaut, « Maintiens appuyé 2 secondes pour confirmer ». */
  hint?: string
  /** Lue au départ de chaque maintien ; en millisecondes, de 1 à 2 147 483 647 (la borne d'un minuteur). */
  durationMs?: number
  /**
   * La preuve d'identité est faite. Sans elle le bouton est en pause : ni le maintien ni rien d'autre ne compte. C'est l'écran qui la pose
   * (parcours « Mon compte ») ; obligatoire pour qu'un appelant ne l'oublie pas.
   */
  preuveFaite: boolean
  className?: string
}

type Source = 'pointeur' | 'clavier'

const MINUTEUR_MAX_MS = 2 ** 31 - 1

const estTouchePourMaintenir = (touche: string): boolean => touche === ' ' || touche === 'Enter'
const aUnModificateur = (evenement: KeyboardEvent): boolean => evenement.ctrlKey || evenement.altKey || evenement.metaKey || evenement.shiftKey

/**
 * Le bouton à maintenir (`.bouton.maintenir`) : le geste de suppression. Le voile avance pendant `durationMs`, puis `onHold` part, une
 * seule fois. Au pointeur : `pointerdown` démarre, `pointerup`, `pointerleave` et `pointercancel` annulent. Au clavier (WCAG 2.1.1) : Espace
 * ou Entrée démarrent (un `keydown` répété est ignoré), `keyup`, `blur` et Échap annulent. Un seul minuteur, nettoyé au démontage ; le
 * voile n'est qu'un affichage, jamais l'horloge. Un clic, lui, ne fait rien : ni Espace ni Entrée n'en produisent ici (`preventDefault`).
 *
 * La région d'annonce (`<output>`, de rôle `status`) est dans le premier rendu et ne change que de texte : une région montée avec son texte n'est pas annoncée de façon fiable.
 * Hors d'un `<form>` : `form.reset()` en vide le contenu.
 */
export function HoldButton({ onHold, label, doneLabel, hint, durationMs = DUREE_MAINTIEN_MS, preuveFaite, className }: HoldButtonProps) {
  if (!(durationMs > 0 && durationMs <= MINUTEUR_MAX_MS)) throw new RangeError(`HoldButton : durée invalide (${durationMs})`)
  const reduit = useMouvementReduit()
  const idIndication = useId()
  const [phase, setPhase] = useState<PhaseMaintien>('repos')
  // Chaque maintien repart d'un voile vide : une nouvelle clé remonte le voile (le précédent est resté plein s'il avait abouti).
  const [essai, setEssai] = useState(0)
  const [annonce, setAnnonce] = useState('')
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null)
  const source = useRef<Source | null>(null)

  // Le minuteur appelle le dernier rendu, non celui où le maintien a commencé : le rappel peut avoir changé entre-temps (une preuve retirée, elle, arrête le minuteur : voir plus bas).
  const confirme = useRef<() => void>(() => undefined)
  useEffect(() => {
    confirme.current = () => {
      minuteur.current = null
      source.current = null
      setPhase('abouti')
      setAnnonce(maintien.fait)
      onHold()
    }
  })

  // Une preuve qui change remet le bouton au repos, pendant le rendu (et non dans un effet).
  const [preuveVue, setPreuveVue] = useState(preuveFaite)
  if (preuveVue !== preuveFaite) {
    setPreuveVue(preuveFaite)
    setPhase('repos')
    if (phase === 'tenu') setAnnonce(maintien.relache)
  }

  const arrete = () => {
    if (minuteur.current === null) return
    clearTimeout(minuteur.current)
    minuteur.current = null
    source.current = null
  }

  const demarre = (origine: Source) => {
    if (!preuveFaite) {
      setAnnonce(maintien.preuveRequise)
      return
    }
    if (minuteur.current !== null) return
    source.current = origine
    minuteur.current = setTimeout(() => confirme.current(), durationMs)
    setEssai((n) => n + 1)
    setPhase('tenu')
    setAnnonce(maintien.enCours)
  }

  const relache = (origine?: Source) => {
    if (minuteur.current === null || (origine !== undefined && source.current !== origine)) return
    arrete()
    setPhase('repos')
    setAnnonce(maintien.relache)
  }

  // Une preuve retirée en cours de maintien ou un démontage : le minuteur ne survit à aucun des deux.
  useEffect(() => {
    if (!preuveFaite) arrete()
  }, [preuveFaite])
  useEffect(() => arrete, [])

  const auxTouches = (evenement: KeyboardEvent<HTMLButtonElement>) => {
    if (evenement.key === 'Escape') return relache()
    if (!estTouchePourMaintenir(evenement.key) || aUnModificateur(evenement)) return
    // Sans cela, Entrée ou Espace feraient aussi un clic (et enverraient un formulaire).
    evenement.preventDefault()
    if (!evenement.repeat) demarre('clavier')
  }
  const auRelachementDeTouche = (evenement: KeyboardEvent<HTMLButtonElement>) => {
    if (!estTouchePourMaintenir(evenement.key)) return
    evenement.preventDefault()
    relache('clavier')
  }
  // Le doigt ou le bouton principal seulement : un second doigt, ou un clic droit relâché, ne touche pas au maintien du premier.
  const auPointeurEnfonce = (evenement: PointerEvent<HTMLButtonElement>) => {
    if (evenement.button === 0 && evenement.isPrimary) demarre('pointeur')
  }
  const auPointeurRelache = (evenement: PointerEvent<HTMLButtonElement>) => {
    if (evenement.isPrimary && evenement.button <= 0) relache('pointeur')
  }

  const intitule = !preuveFaite ? maintien.preuveRequise : phase === 'abouti' ? doneLabel : label
  return (
    <>
      <Button
        variant="danger"
        pause={!preuveFaite}
        className={className === undefined ? 'maintenir' : `maintenir ${className}`}
        aria-describedby={idIndication}
        data-tenu={phase === 'tenu' ? '' : undefined}
        data-abouti={phase === 'abouti' ? '' : undefined}
        onPointerDown={auPointeurEnfonce}
        onPointerUp={auPointeurRelache}
        onPointerLeave={auPointeurRelache}
        onPointerCancel={auPointeurRelache}
        onKeyDown={auxTouches}
        onKeyUp={auRelachementDeTouche}
        onBlur={() => relache()}
        onContextMenu={(evenement) => evenement.preventDefault()}
      >
        <m.i key={essai} className="voile" aria-hidden="true" {...variantesMaintien(phase, durationMs, reduit)} />
        <span>{intitule}</span>
      </Button>
      <span id={idIndication} className="sr-seul">
        {hint ?? maintien.indication(durationMs)}
      </span>
      <output className="sr-seul">{annonce}</output>
    </>
  )
}
