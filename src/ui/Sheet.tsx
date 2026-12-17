import * as m from 'motion/react-m'
import { useEffect, useEffectEvent, useId, useRef, useState, type ReactElement, type ReactNode, type Ref, type RefObject } from 'react'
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
  /**
   * La feuille est fermée, quelle qu'en soit la cause (la personne ou le parent) : appelé une fois, le dialogue fermé et le focus rendu par le
   * navigateur. C'est là qu'un parent pose le focus ailleurs que sur l'élément qui l'a ouverte (disparu, par exemple).
   */
  afterClose?: () => void
  /**
   * Ce qui prend le focus à l'ouverture, à la place du premier focalisable que choisit le navigateur. `autoFocus` n'y suffit pas : React
   * ne pose pas l'attribut, il appelle `focus()` au montage, avant `showModal()`, dans un dialogue encore fermé.
   */
  initialFocus?: RefObject<HTMLElement | null>
  /** Le titre, et le nom du dialogue pour un lecteur d'écran. */
  title: string
  /** Le titre, que le parent focalise après un geste qui le change (le jour marqué « je ne note pas ») : il devient focalisable par le code. */
  titleRef?: Ref<HTMLHeadingElement>
  /** Un en-tête autour du titre (la marmite, une ligne, la croix de Popote) : il reçoit le titre, qui reste le nom du dialogue. */
  header?: (title: ReactElement) => ReactNode
  children: ReactNode
  className?: string
  /** Un panneau collé à droite, de toute la hauteur, qui glisse de côté (le détail d'un jour sur PC) au lieu d'une feuille qui monte. */
  side?: boolean
}

type Phase = 'fermee' | 'ouverte' | 'sortie'

/**
 * La feuille qui monte du bas (`.feuille`) pour une saisie courte : un `<dialog>` natif ouvert par `showModal()`. Le piège de focus, Échap, la
 * page derrière inerte et le retour du focus à l'élément qui l'a ouverte sont ceux du navigateur. Motion la monte et la redescend ; Échap et le
 * clic sur le fond jouent la sortie AVANT `close()` : le navigateur fermerait aussitôt (le `cancel` est donc annulé), et rien ne glisserait.
 * La fermeture suit un minuteur de la durée du glissement (testable à l'horloge simulée), non la fin de l'animation. Fermée, elle ne garde
 * pas son contenu : une saisie repart à neuf à chaque ouverture.
 */
export function Sheet({ open, onClose, afterClose, initialFocus, title, titleRef, header = (heading) => heading, children, className, side = false }: SheetProps) {
  const reduit = useMouvementReduit()
  const identifiantTitre = useId()
  const dialogue = useRef<HTMLDialogElement>(null)
  const [phase, setPhase] = useState<Phase>('fermee')
  const [ouvertVu, setOuvertVu] = useState(false)
  // Le dialogue est affiché (`showModal()` fait) : Motion ne monte la feuille qu'alors. Sur un `display: none` il ne peut pas mesurer les 105 % de sa propre
  // hauteur, et WebKit saute alors le glissement (la feuille apparaît posée).
  const [affichee, setAffichee] = useState(false)
  // La personne (et non le parent) a demandé la fermeture : seule alors `onClose` part.
  const demandee = useRef(false)
  // Un appui parti du contenu (une sélection de texte) et relâché sur le fond n'est pas un clic sur le fond : `null`, aucun appui vu (un clic d'une aide technique).
  const appuiSurLeFond = useRef<boolean | null>(null)
  // `dialog.close()` de la feuille elle-même : son événement `close` n'est pas une fermeture du navigateur.
  const fermeParNous = useRef(false)
  const previens = useEffectEvent(() => onClose())
  const previensFermee = useEffectEvent(() => afterClose?.())
  const focaliseAuDebut = useEffectEvent(() => initialFocus?.current?.focus())
  if (typeof title !== 'string' || title.trim() === '') throw new RangeError('Sheet : `title` est vide')

  // Dérivé du prop pendant le rendu (comme `Pot`) : un effet ajouterait un rendu où la feuille est ouverte sans son contenu.
  if (ouvertVu !== open) {
    setOuvertVu(open)
    if (open) setPhase('ouverte')
    else if (phase === 'ouverte') setPhase('sortie')
  }

  useEffect(() => {
    if (phase !== 'ouverte') return
    // Une feuille rouverte en pleine sortie n'est plus « demandée » par la personne : sa prochaine fermeture dira qui la veut.
    demandee.current = false
    if (dialogue.current && !dialogue.current.open) {
      dialogue.current.showModal()
      focaliseAuDebut()
    }
    // oxlint-disable-next-line react/set-state-in-effect -- attendre que le dialogue soit affiché (`showModal`, un effet de bord du DOM) avant de lancer le mouvement
    setAffichee(true)
  }, [phase])

  const sortieMs = dureeSortieFeuille(reduit)
  useEffect(() => {
    if (phase !== 'sortie') return
    const minuteur = setTimeout(() => {
      // Le drapeau ne se pose que si `close()` produira un événement : sur un dialogue déjà fermé il resterait levé et masquerait la prochaine fermeture du navigateur.
      fermeParNous.current = dialogue.current?.open ?? false
      dialogue.current?.close()
      setPhase('fermee')
      setAffichee(false)
      if (demandee.current) previens()
      demandee.current = false
      previensFermee()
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
      {...variantesFeuille(phase === 'ouverte' && affichee, reduit, side)}
      className={classes('feuille', side && 'feuille--cote', className)}
      aria-labelledby={identifiantTitre}
      // React fait remonter `cancel` et `close` d'une feuille emboîtée (la ligne dans le panneau du jour) : seuls les siens la ferment.
      onCancel={(evenement) => {
        if (evenement.target !== evenement.currentTarget) return
        evenement.preventDefault()
        demande()
      }}
      // Le fond (`::backdrop`) est le `<dialog>` lui-même pour la souris et le doigt ; le contenu est dans `.feuille-corps`, que ce clic n'atteint pas.
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- le clavier a Échap (`onCancel`), natif au dialogue
      onPointerDown={(evenement) => void (appuiSurLeFond.current = evenement.target === evenement.currentTarget)}
      onClick={(evenement) => {
        const appui = appuiSurLeFond.current
        appuiSurLeFond.current = null
        if (evenement.target === evenement.currentTarget && appui !== false) demande()
      }}
      onClose={(evenement) => {
        if (evenement.target !== evenement.currentTarget) return
        if (fermeParNous.current) {
          fermeParNous.current = false
          return
        }
        // Le navigateur l'a fermée sans `cancel` annulable (Échap sans geste récent) : rien à jouer, la personne l'a fermée.
        demandee.current = false
        setPhase('fermee')
        setAffichee(false)
        onClose()
        afterClose?.()
      }}
    >
      {phase !== 'fermee' && (
        // Inerte pendant la sortie : un second appui sur « Ajouter » pendant qu'elle redescend ne soumet pas deux fois.
        <div className="feuille-corps" inert={phase === 'sortie'}>
          {header(
            <h2 id={identifiantTitre} ref={titleRef} tabIndex={titleRef === undefined ? undefined : -1} className="titre text-titre-s wrap-break-word hyphens-auto outline-none">
              {title}
            </h2>,
          )}
          {children}
        </div>
      )}
    </m.dialog>
  )
}
