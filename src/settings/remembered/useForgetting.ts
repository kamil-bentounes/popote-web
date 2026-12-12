import { useEffect, useRef, useState } from 'react'
import { ErreurApi } from '../../api/erreurs'
import { nouvelleCle } from '../../api/idempotence'
import { useForget, useUndoForget, type RememberedGenre } from '../../api/ressources/remembered'
import { phraseDErreur } from '../../etats/phrase-erreur'
import { settings } from '../../textes/settings'

const textes = settings.remembered

// « Annuler » reste offert 10 secondes après la réponse (spec § 7), le temps que l'API laisse. Le minuteur ne compare aucune date à
// l'heure de l'appareil : passé ce temps, l'offre disparaît ; avant, c'est l'API qui dit s'il est trop tard.
const UNDO_WINDOW_MS = 10_000

/** Une ligne de la page : la chose d'un genre que sa croix oublie. `null` : le titre de l'écran. */
export type Line = { genre: RememberedGenre; itemId: string } | null

export const lineKey = (genre: RememberedGenre, itemId: string) => `${genre}:${itemId}`

export interface ForgetRequest {
  genre: RememberedGenre
  /** `null` : tout le genre. */
  itemId: string | null
  /** La ligne qui prend le focus quand celle-ci s'en va (spec § 15). */
  focusAfter: Line
  /** La ligne qui le reprend si l'oubli est annulé. */
  focusOnUndo: Line
}

interface Offer {
  forgettingId: string
  focusOnUndo: Line
}

function undoRefusal(error: Error): string {
  if (error instanceof ErreurApi) {
    if (error.code === 'annulation_expiree' || error.code === 'oubli_introuvable') return textes.tooLate
    if (error.code === 'deja_reappris') return textes.relearned
    if (error.code === 'source_disparue') return textes.gone
  }
  return phraseDErreur(error).phrase
}

/**
 * Oublier une chose retenue, puis « Annuler » pendant 10 secondes. Une écriture à la fois : les autres croix attendent sa réponse.
 * Le focus suit la spec (§ 15) : la ligne suivante, ou le titre, quand une ligne s'en va ; la ligne remise quand l'oubli est annulé.
 */
export function useForgetting() {
  const forgetWrite = useForget()
  const undoWrite = useUndoForget()
  const [offer, setOffer] = useState<Offer | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [spoken, setSpoken] = useState('')
  // L'état d'une écriture n'est vu qu'au rendu suivant : deux appuis dans le même instant liraient tous deux « rien ne part ».
  const writing = useRef(false)
  const crosses = useRef(new Map<string, HTMLButtonElement>())
  const title = useRef<HTMLHeadingElement>(null)
  const undoButton = useRef<HTMLButtonElement>(null)
  const pendingFocus = useRef<Line | undefined>(undefined)

  // Après le rendu qui suit la réponse : l'écriture ne rend la main qu'une fois la page relue, ses lignes sont donc déjà dessinées.
  useEffect(() => {
    const target = pendingFocus.current
    if (target === undefined) return
    pendingFocus.current = undefined
    const cross = target === null ? undefined : crosses.current.get(lineKey(target.genre, target.itemId))
    ;(cross ?? title.current)?.focus()
  })

  useEffect(() => {
    if (offer === null) return
    const timer = setTimeout(() => {
      if (writing.current) return
      if (document.activeElement === undoButton.current) title.current?.focus()
      setOffer(null)
    }, UNDO_WINDOW_MS)
    return () => clearTimeout(timer)
  }, [offer])

  const begin = () => {
    if (writing.current) return false
    writing.current = true
    setRefusal(null)
    // Vidée d'abord : la même phrase deux fois de suite est annoncée deux fois.
    setSpoken('')
    return true
  }
  const end = () => {
    writing.current = false
  }

  const forget = ({ genre, itemId, focusAfter, focusOnUndo }: ForgetRequest) => {
    if (!begin()) return
    setOffer(null)
    const id = crypto.randomUUID()
    forgetWrite.mutate(
      { id, genre, itemId, cle: nouvelleCle() },
      {
        onSuccess: () => {
          pendingFocus.current = focusAfter
          setOffer({ forgettingId: id, focusOnUndo })
          setSpoken(`${textes.forgotten.strong} ${textes.forgotten.after}`)
        },
        onError: (error) => {
          // L'autre l'a oubliée entre-temps : c'est fait, rien à annuler.
          if (error instanceof ErreurApi && error.code === 'element_introuvable') {
            pendingFocus.current = focusAfter
            setSpoken(textes.alreadyForgotten)
          } else setRefusal(phraseDErreur(error).phrase)
        },
        onSettled: end,
      },
    )
  }

  const undo = () => {
    if (offer === null || !begin()) return
    undoWrite.mutate(offer.forgettingId, {
      onSuccess: () => {
        pendingFocus.current = offer.focusOnUndo
        setSpoken(textes.undone)
      },
      onError: (error) => {
        pendingFocus.current = null
        setRefusal(undoRefusal(error))
      },
      onSettled: () => {
        end()
        setOffer(null)
      },
    })
  }

  const crossRef = (key: string) => (button: HTMLButtonElement | null) => {
    if (button === null) crosses.current.delete(key)
    else crosses.current.set(key, button)
  }

  return {
    forget,
    undo,
    offer: offer !== null,
    refusal,
    spoken,
    /** L'oubli en cours, le temps de sa réponse et de la relecture qui la suit. */
    forgetting: forgetWrite.isPending ? forgetWrite.variables : undefined,
    undoing: undoWrite.isPending,
    title,
    undoButton,
    crossRef,
  }
}
