import * as m from 'motion/react-m'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { maintien } from '../textes/maintien'
import { Button } from './Button'
import { variantesMaintien, variantesMaintienFige, type PhaseMaintien } from './mouvement'
import { useMouvementReduit } from './useMouvementReduit'

/** Règle 8 du système : « un appui de 2 secondes » confirme un geste grave (supprimer, retirer quelqu'un). Défini ici une seule fois. */
export const DUREE_MAINTIEN_MS = 2000

export interface HoldButtonProps {
  /**
   * Appelé une seule fois par maintien abouti. Le bouton reste armé ensuite : un second maintien rappelle `onHold`. Un écran dont l'action est
   * asynchrone passe donc `occupe` pendant l'action, sinon deux maintiens feraient deux fois l'action.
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
  /**
   * Le geste lancé par `onHold` est en cours : le bouton est en pause sans changer ce qu'il dit (« Supprimé », « C'est fait »). Quand il
   * retombe à faux (le geste a échoué), le bouton revient au repos.
   */
  occupe?: boolean
  className?: string
  /**
   * Réservé au banc : montre un état sans interaction ni minuteur (`tenu` : le voile figé à 50 %). Aucun écran ne s'en sert : un test
   * le garde.
   */
  forceEtat?: 'tenu' | 'arme' | 'abouti'
}

type Source = 'pointeur' | 'clavier'

const MINUTEUR_MAX_MS = 2 ** 31 - 1

/** Un bouton armé (après un appui bref) se désarme au bout de 5 s : la confirmation par deux appuis a une fin (WCAG 3.3.4). */
export const ARMEMENT_MS = 5000
/** Un second appui plus proche que cela du premier est un double clic accidentel : il ne confirme pas. */
export const DELAI_CONFIRMATION_MS = 600
/** Un clic qui suit son `pointerup` de si près est celui de cet appui, non un clic seul (lecteur d'écran, commande vocale). */
const SUITE_DU_POINTEUR_MS = 500
/** La part du voile montrée par l'état figé « tenu » du banc. */
const MI_COURSE = 50

/**
 * Tenu au doigt jusqu'au bout, le geste peut changer l'écran sous le doigt encore posé : le navigateur fait alors du relâchement un clic
 * sur ce qui a pris la place du bouton (« Télécharger mes données » après « Quitter le foyer »). Ce clic-là est avalé, à la fenêtre
 * puisque le bouton n'est sans doute plus là. Un nouvel appui lève la garde ; un clic seul (lecteur d'écran) passe, le doigt encore posé
 * ou levé depuis 0,5 s.
 */
function avaleLeClicDuRelachement() {
  let releveLe: number | null = null
  const leve = () => {
    window.removeEventListener('pointerdown', leve, true)
    window.removeEventListener('pointerup', releve, true)
    window.removeEventListener('click', avale, true)
  }
  const releve = (evenement: globalThis.PointerEvent) => {
    if (evenement.isPrimary) releveLe = performance.now()
  }
  const avale = (evenement: MouseEvent) => {
    if (releveLe === null) return
    leve()
    if (performance.now() - releveLe >= SUITE_DU_POINTEUR_MS) return
    evenement.preventDefault()
    evenement.stopPropagation()
  }
  window.addEventListener('pointerdown', leve, true)
  window.addEventListener('pointerup', releve, true)
  window.addEventListener('click', avale, true)
}

const estTouchePourMaintenir = (touche: string): boolean => touche === ' ' || touche === 'Enter'
const aUnModificateur = (evenement: KeyboardEvent): boolean => evenement.ctrlKey || evenement.altKey || evenement.metaKey || evenement.shiftKey

/**
 * Le bouton à maintenir (`.bouton.maintenir`) : le geste de suppression. Le voile avance pendant `durationMs`, puis `onHold` part, une
 * seule fois. Au pointeur : `pointerdown` démarre, `pointerup`, `pointerleave` et `pointercancel` annulent. Au clavier (WCAG 2.1.1) : Espace
 * ou Entrée démarrent (un `keydown` répété est ignoré), `keyup`, `blur` et Échap annulent. Un seul minuteur, nettoyé au démontage ; le
 * voile n'est qu'un affichage, jamais l'horloge. Un clic, lui, ne fait rien : ni Espace ni Entrée n'en produisent ici (`preventDefault`).
 * Tenu au doigt jusqu'au bout, le clic que fait le relâchement est avalé, même sur l'écran suivant (`avaleLeClicDuRelachement`).
 *
 *
 * **L'alternative sans maintien** (WCAG 2.1.1, 2.5.1) : une personne qui ne peut pas tenir 2 s (clavier, doigt, lecteur d'écran, commande vocale)
 * confirme par deux appuis brefs. Un appui relâché avant la fin, ou un `click` que ni un pointeur ni une touche n'ont précédé, ARME le bouton
 * (libellé et annonce « Appuie encore pour confirmer ») ; un second appui accepté entre 0,6 s et 5 s appelle `onHold`. Le maintien confirme
 * toujours d'un coup. Pas de case « Je confirme » : la preuve d'identité (`preuveFaite`) reste exigée dans les deux cas.
 *
 * La région d'annonce (`<output>`, de rôle `status`) est dans le premier rendu et ne change que de texte : une région montée avec son texte n'est pas annoncée de façon fiable.
 * Hors d'un `<form>` : `form.reset()` en vide le contenu.
 */
export function HoldButton({
  onHold,
  label,
  doneLabel,
  hint,
  durationMs = DUREE_MAINTIEN_MS,
  preuveFaite,
  occupe = false,
  className,
  forceEtat,
}: HoldButtonProps) {
  if (!(durationMs > 0 && durationMs <= MINUTEUR_MAX_MS)) throw new RangeError(`HoldButton : durée invalide (${durationMs})`)
  const reduit = useMouvementReduit()
  const idIndication = useId()
  const [phase, setPhase] = useState<PhaseMaintien>('repos')
  const [arme, setArme] = useState(false)
  // Chaque maintien repart d'un voile vide : une nouvelle clé remonte le voile (le précédent est resté plein s'il avait abouti).
  const [essai, setEssai] = useState(0)
  const [annonce, setAnnonce] = useState('')
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null)
  const source = useRef<Source | null>(null)
  const minuteurArme = useRef<ReturnType<typeof setTimeout> | null>(null)
  const armeLe = useRef<number | null>(null)
  const pointeurRelacheLe = useRef(Number.NEGATIVE_INFINITY)
  const debutLe = useRef(0)

  const arreteMaintien = () => {
    if (minuteur.current === null) return
    clearTimeout(minuteur.current)
    minuteur.current = null
    source.current = null
  }
  const arreteArmement = () => {
    if (minuteurArme.current !== null) clearTimeout(minuteurArme.current)
    minuteurArme.current = null
    armeLe.current = null
  }

  const confirme = () => {
    if (minuteur.current !== null && source.current === 'pointeur') avaleLeClicDuRelachement()
    arreteMaintien()
    arreteArmement()
    setArme(false)
    setPhase('abouti')
    setAnnonce(maintien.fait)
    onHold()
  }
  // Les minuteurs appellent le dernier rendu, non celui où ils ont été posés : le rappel peut avoir changé entre-temps.
  const confirmeDuDernierRendu = useRef(confirme)
  useEffect(() => {
    confirmeDuDernierRendu.current = confirme
  })

  // Une preuve qui change remet le bouton au repos, pendant le rendu (et non dans un effet).
  const [preuveVue, setPreuveVue] = useState(preuveFaite)
  if (preuveVue !== preuveFaite) {
    setPreuveVue(preuveFaite)
    setPhase('repos')
    setArme(false)
    // Vide, sinon le prochain armement redirait le même texte, que la région n'annonce pas.
    setAnnonce(phase === 'tenu' ? maintien.relache : '')
  }
  const [occupeVu, setOccupeVu] = useState(occupe)
  if (occupeVu !== occupe) {
    setOccupeVu(occupe)
    if (!occupe) {
      setPhase('repos')
      setAnnonce('')
    }
  }
  const enPause = !preuveFaite || occupe

  const demarre = (origine: Source) => {
    if (!preuveFaite) {
      setAnnonce(maintien.preuveRequise)
      return
    }
    if (occupe || minuteur.current !== null) return
    source.current = origine
    debutLe.current = performance.now()
    minuteur.current = setTimeout(() => confirmeDuDernierRendu.current(), durationMs)
    setEssai((n) => n + 1)
    setPhase('tenu')
    setAnnonce(maintien.enCours)
  }

  /** Un appui bref : le premier arme, le second (0,6 s à 5 s plus tard) confirme. */
  const appuiBref = (debut: number) => {
    if (armeLe.current === null) {
      armeLe.current = performance.now()
      minuteurArme.current = setTimeout(() => {
        minuteurArme.current = null
        armeLe.current = null
        setArme(false)
        // Vide, pour que le prochain armement redise la phrase (une région n'annonce qu'un texte qui change) ; sauf si un maintien parle déjà.
        if (minuteur.current === null) setAnnonce('')
      }, ARMEMENT_MS)
      setArme(true)
      setAnnonce(maintien.arme)
      return
    }
    // Le délai se compte depuis le DÉBUT du second appui : relâché plus tard, un appui commencé trop tôt reste un double clic.
    if (debut - armeLe.current >= DELAI_CONFIRMATION_MS) confirme()
    else setAnnonce(maintien.arme)
  }

  /** Le pointeur ou la touche se relève avant la fin : c'est un appui bref. */
  const relache = (origine: Source) => {
    if (minuteur.current === null || source.current !== origine) return
    arreteMaintien()
    setPhase('repos')
    appuiBref(debutLe.current)
  }

  /** Le geste est abandonné (le pointeur sort ou est interrompu, Échap, le focus part) : rien n'est fait, et sans origine le bouton armé se désarme. */
  const annule = (origine?: Source) => {
    const tenait = minuteur.current !== null && (origine === undefined || source.current === origine)
    const etaitArme = origine === undefined && armeLe.current !== null
    if (!tenait && !etaitArme) return
    if (tenait) {
      arreteMaintien()
      setPhase('repos')
    }
    if (etaitArme) {
      arreteArmement()
      setArme(false)
    }
    setAnnonce(maintien.relache)
  }

  // Une preuve retirée, un geste lancé ou un démontage : aucun minuteur ne survit.
  useEffect(() => {
    if (enPause) {
      arreteMaintien()
      arreteArmement()
    }
  }, [enPause])
  useEffect(
    () => () => {
      arreteMaintien()
      arreteArmement()
    },
    [],
  )

  const auxTouches = (evenement: KeyboardEvent<HTMLButtonElement>) => {
    if (evenement.key === 'Escape') return annule()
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
    if (!evenement.isPrimary || evenement.button > 0) return
    pointeurRelacheLe.current = performance.now()
    relache('pointeur')
  }
  const auPointeurAbandonne = (evenement: PointerEvent<HTMLButtonElement>) => {
    if (evenement.isPrimary) annule('pointeur')
  }
  // Un clic que ni le pointeur ni une touche n'ont produit : l'activation d'un lecteur d'écran ou d'une commande vocale.
  const auClic = () => {
    const maintenant = performance.now()
    if (occupe || maintenant - pointeurRelacheLe.current < SUITE_DU_POINTEUR_MS) return
    // Après une réussite le bouton montre « Supprimé » : un nouveau geste repart du repos, sans quoi le libellé contredirait l'annonce.
    setPhase('repos')
    appuiBref(maintenant)
  }

  const phaseAffichee = forceEtat === 'tenu' || forceEtat === 'abouti' ? forceEtat : phase
  const armeAffiche = forceEtat === 'arme' || arme
  const intitule = !preuveFaite
    ? maintien.preuveRequise
    : phaseAffichee === 'abouti'
      ? doneLabel
      : armeAffiche && phaseAffichee !== 'tenu'
        ? maintien.arme
        : label
  const actif = forceEtat === undefined
  return (
    <>
      <Button
        variant="danger"
        pause={enPause}
        className={className === undefined ? 'maintenir' : `maintenir ${className}`}
        aria-describedby={idIndication}
        data-tenu={phaseAffichee === 'tenu' ? '' : undefined}
        data-arme={armeAffiche && phaseAffichee !== 'abouti' ? '' : undefined}
        data-abouti={phaseAffichee === 'abouti' ? '' : undefined}
        onPointerDown={actif ? auPointeurEnfonce : undefined}
        onPointerUp={actif ? auPointeurRelache : undefined}
        onPointerLeave={actif ? auPointeurAbandonne : undefined}
        onPointerCancel={actif ? auPointeurAbandonne : undefined}
        onKeyDown={actif ? auxTouches : undefined}
        onKeyUp={actif ? auRelachementDeTouche : undefined}
        onBlur={actif ? () => annule() : undefined}
        onClick={actif ? auClic : undefined}
        onContextMenu={(evenement) => evenement.preventDefault()}
      >
        <m.i
          key={essai}
          className="voile"
          aria-hidden="true"
          {...(forceEtat === 'tenu' ? variantesMaintienFige(MI_COURSE) : variantesMaintien(phaseAffichee, durationMs, reduit))}
        />
        <span>{intitule}</span>
      </Button>
      <span id={idIndication} className="sr-seul">
        {hint ?? maintien.indication(durationMs)}
      </span>
      <output className="sr-seul">{annonce}</output>
    </>
  )
}
