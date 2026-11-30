import * as m from 'motion/react-m'
import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from 'react'
import { classes } from './classes'
import { dureeSortieFeuille, variantesFeuille } from './mouvement'
import { useMouvementReduit } from './useMouvementReduit'

export interface SheetProps {
  /** La feuille est-elle ouverte ? C'est le parent qui possède cet état : `onClose` lui dit quand la personne l'a fermée. */
  open: boolean
  /**
   * La personne a fermé la feuille (Échap, clic sur le fond) : appelé UNE fois, une fois la feuille redescendue et le dialogue fermé. Le parent
   * doit alors passer `open` à faux. Non appelé quand c'est lui qui la ferme.
   */
  onClose: () => void
  /** Le titre, et le nom du dialogue pour un lecteur d'écran. */
  title: string
  children: ReactNode
  className?: string
}

type Phase = 'fermee' | 'ouverte' | 'sortie'

/**
 * La feuille qui monte du bas (`.feuille`) pour une saisie courte : un `<dialog>` natif ouvert par `showModal()`. Le piège de focus, Échap, la
 * page derrière inerte et le retour du focus à l'élément qui l'a ouverte sont ceux du navigateur. Motion la monte et la redescend ; Échap et le
 * clic sur le fond jouent la sortie AVANT `close()` : le navigateur fermerait aussitôt (le `cancel` est donc annulé), et rien ne glisserait.
 * La fermeture suit un minuteur de la durée du glissement (testable à l'horloge simulée), non la fin de l'animation. Fermée, elle ne garde
 * pas son contenu : une saisie repart à neuf à chaque ouverture.
 */
export function Sheet({ open, onClose, title, children, className }: SheetProps) {
  const reduit = useMouvementReduit()
  const identifiantTitre = useId()
  const dialogue = useRef<HTMLDialogElement>(null)
  const [phase, setPhase] = useState<Phase>('fermee')
  const [ouvertVu, setOuvertVu] = useState(false)
  // La personne (et non le parent) a demandé la fermeture : seule alors `onClose` part.
  const demandee = useRef(false)
  // `dialog.close()` de la feuille elle-même : son événement `close` n'est pas une fermeture du navigateur.
  const fermeParNous = useRef(false)
  const previens = useEffectEvent(() => onClose())
  if (typeof title !== 'string' || title.trim() === '') throw new RangeError('Sheet : `title` est vide')

  // Dérivé du prop pendant le rendu (comme `Pot`) : un effet ajouterait un rendu où la feuille est ouverte sans son contenu.
  if (ouvertVu !== open) {
    setOuvertVu(open)
    if (open) setPhase('ouverte')
    else if (phase === 'ouverte') setPhase('sortie')
  }

  useEffect(() => {
    if (phase === 'ouverte' && dialogue.current && !dialogue.current.open) dialogue.current.showModal()
  }, [phase])

  const sortieMs = dureeSortieFeuille(reduit)
  useEffect(() => {
    if (phase !== 'sortie') return
    const minuteur = setTimeout(() => {
      fermeParNous.current = true
      dialogue.current?.close()
      setPhase('fermee')
      if (demandee.current) previens()
      demandee.current = false
    }, sortieMs)
    return () => clearTimeout(minuteur)
  }, [phase, sortieMs])

  function demande() {
    if (phase !== 'ouverte') return
    demandee.current = true
    setPhase('sortie')
  }

  return (
    <m.dialog
      ref={dialogue}
      initial={false}
      {...variantesFeuille(phase === 'ouverte', reduit)}
      className={classes('feuille', className)}
      aria-labelledby={identifiantTitre}
      onCancel={(evenement) => {
        evenement.preventDefault()
        demande()
      }}
      // Le fond (`::backdrop`) est le `<dialog>` lui-même pour la souris et le doigt ; le contenu est dans `.feuille-corps`, que ce clic n'atteint pas.
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- le clavier a Échap (`onCancel`), natif au dialogue
      onClick={(evenement) => {
        if (evenement.target === evenement.currentTarget) demande()
      }}
      onClose={() => {
        if (fermeParNous.current) {
          fermeParNous.current = false
          return
        }
        // Le navigateur l'a fermée sans `cancel` annulable (Échap sans geste récent) : rien à jouer, la personne l'a fermée.
        demandee.current = false
        setPhase('fermee')
        onClose()
      }}
    >
      {phase !== 'fermee' && (
        <div className="feuille-corps">
          <h2 id={identifiantTitre} className="titre text-titre-s">{title}</h2>
          {children}
        </div>
      )}
    </m.dialog>
  )
}
