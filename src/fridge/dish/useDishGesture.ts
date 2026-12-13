import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { ErreurApi, ErreurReseau } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import {
  cancelGesture,
  dishKey,
  GestureRefused,
  writeGesture,
  type DishDetail,
  type GestureCancelled,
  type GestureDone,
  type GestureRequest,
  type GestureWrite,
} from '../../api/ressources/dish'
import { fridgeKey } from '../../api/ressources/fridge'
import { weekOptions } from '../../api/ressources/week'
import { reessaie } from '../../api/reprises'
import { useEnLigne } from '../../etats/reseau'
import type { Phrase } from '../../textes/budget'
import { fridge } from '../../textes/fridge'
import { formatDayMonth } from '../../week/days'
import type { GestureButton } from './useGestureChoice'

const texts = fridge.gestures

/** « Annuler » reste offert six secondes après le geste (§ 10). */
export const UNDO_DELAY_MS = 6_000

/** Où va le focus quand la fiche change sous la personne : la part touchée, la phrase qui dit ce qui s'est passé, ou l'étape suivante. */
export type Landing = { on: 'token'; portionId: string } | { on: 'phrase' | 'heading' | 'question' } | { on: 'gesture'; button: GestureButton }

/** Un geste ou son annulation. Son identifiant et sa clé naissent au toucher et se gardent d'un essai à l'autre. */
type Sent =
  | { kind: 'gesture'; write: GestureWrite; key: CleIdempotence }
  | { kind: 'cancel'; gestureId: string; releasedMeals: number; key: CleIdempotence }

type Outcome = { kind: 'done'; done: GestureDone } | { kind: 'undone'; cancelled: GestureCancelled }

/** Une écriture pas encore notée : son issue est inconnue (à rejouer à l'identique), ou elle est refusée sans raison à dire. */
type Failure = { status: 'uncertain'; sent: Sent } | { status: 'refused' }

// Le serveur traite encore la même clé : l'issue n'est pas connue, et rejouer la même clé ne fera pas le geste deux fois.
const unknownOutcome = (error: Error) => error instanceof ErreurReseau || (error instanceof ErreurApi && error.code === 'requete_en_cours')

/** Congelées, les parts se gardent jusqu'à la date que le serveur leur donne : la plus proche, lue sur la fiche relue. */
function frozenUntil(write: GestureWrite, dish: DishDetail | null): string | null {
  const ids = new Set(write.parts.map((part) => part.portion_id))
  const dates = (dish?.portions ?? []).filter((portion) => ids.has(portion.portion_id)).map((portion) => portion.due_on)
  return dates.length === 0 ? null : formatDayMonth(dates.sort()[0]!)
}

function donePhrase(write: GestureWrite, dish: DishDetail | null): Phrase {
  const count = write.parts.length
  switch (write.gesture) {
    case 'eat':
      return texts.done.eat
    case 'ate_expired':
      return texts.done.ate_expired
    case 'discard':
      return texts.done.discard()
    case 'take_out':
      return texts.done.take_out(count)
    case 'freeze':
      return texts.done.freeze(count, frozenUntil(write, dish))
    case 'correct':
      return texts.done.correct
    case 'remove':
      return texts.done.remove(count)
  }
}

const firstToken = (dish: DishDetail | null, among?: readonly string[]): Landing => {
  const portion = dish?.portions.find((part) => among === undefined || among.includes(part.portion_id))
  return portion === undefined ? { on: 'phrase' } : { on: 'token', portionId: portion.portion_id }
}

/**
 * Manger, sortir, congeler, jeter, annuler, corriger, retirer (§ 9, § 10), tout ou rien sur les parts montrées. Fait, la fiche se montre telle que
 * le serveur l'a relue, le frigo et la semaine sont à relire, Popote dit ce qui est fait et « Annuler » reste offert un moment après les
 * gestes qui s'annulent. Refusé parce que les parts ou le repas ont changé, rien n'est écrit et la fiche à jour se montre. Un seul envoi à la fois,
 * même sous un double appui.
 */
export function useDishGesture(dishId: string, { land, closeChoice }: { land: (landing: Landing) => void; closeChoice: () => void }) {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const [said, setSaid] = useState<Phrase | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [undoable, setUndoable] = useState<{ gestureId: string; releasedMeals: number } | null>(null)

  useEffect(() => {
    if (undoable === null) return
    const timer = setTimeout(() => setUndoable(null), UNDO_DELAY_MS)
    return () => clearTimeout(timer)
  }, [undoable])

  const show = async (dish: DishDetail | null) => {
    // Une lecture partie avant l'écriture ne doit pas remettre l'ancienne fiche par-dessus celle que le serveur vient de rendre.
    await queryClient.cancelQueries({ queryKey: dishKey(dishId), exact: true })
    // Sans fiche, le plat n'a plus de part : la feuille le montre vide plutôt que de se fermer sous le doigt (« Annuler » la remplit).
    queryClient.setQueryData<DishDetail>(dishKey(dishId), (current) => dish ?? (current && { ...current, portions: [] }))
    void queryClient.invalidateQueries({ queryKey: fridgeKey })
    void queryClient.invalidateQueries({ queryKey: weekOptions.queryKey })
  }

  const mutation = useMutation<Outcome, Error, Sent>({
    retry: reessaie,
    mutationFn: async (sent) =>
      sent.kind === 'gesture'
        ? { kind: 'done', done: await writeGesture(sent.write, sent.key) }
        : { kind: 'undone', cancelled: await cancelGesture(sent.gestureId, sent.key) },
    onSuccess: async (outcome, sent) => {
      setFailure(null)
      if (outcome.kind === 'done' && sent.kind === 'gesture') {
        await show(outcome.done.dish)
        setSaid(donePhrase(sent.write, outcome.done.dish))
        const { gestureId, releasedMeals } = outcome.done
        setUndoable(gestureId === null ? null : { gestureId, releasedMeals })
        closeChoice()
        land(firstToken(outcome.done.dish))
      } else if (outcome.kind === 'undone' && sent.kind === 'cancel') {
        const { dish, restored, not_restored } = outcome.cancelled
        await show(dish)
        setSaid(texts.undone(restored.length, sent.releasedMeals > 0, not_restored.length))
        setUndoable(null)
        land(firstToken(dish, restored))
      }
    },
    onError: async (error, sent) => {
      if (unknownOutcome(error)) setFailure({ status: 'uncertain', sent })
      else if (error instanceof GestureRefused) {
        setFailure(null)
        await show(error.dish)
        if (error.refusal === 'annulation_trop_tard') {
          setSaid(texts.tooLate)
          setUndoable(null)
        } else {
          setSaid(error.refusal === 'repas_change' ? texts.mealChanged : error.refusal === 'repas_deja_note' ? texts.mealNoted : texts.changed)
          closeChoice()
        }
        land({ on: 'phrase' })
      } else if (error instanceof ErreurApi && error.status === 404) {
        // Le plat est parti (mangé, jeté par l'autre) : la fiche relue le dit.
        setFailure(null)
        void queryClient.invalidateQueries({ queryKey: dishKey(dishId), exact: true })
        void queryClient.invalidateQueries({ queryKey: fridgeKey })
      } else setFailure({ status: 'refused' })
    },
  })

  // L'état de la mutation ne se rend qu'après coup : deux appuis dans la même tâche (un double appui) le verraient libre tous les deux.
  const sending = useRef(false)
  const start = (sent: Sent) => {
    if (sending.current) return
    sending.current = true
    setFailure(null)
    mutation.mutate(sent, { onSettled: () => void (sending.current = false) })
  }

  return {
    /** Ce que Popote dit du dernier geste ; une écriture pas notée le dit à sa place. */
    said,
    failure: failure?.status ?? null,
    /** Hors ligne, l'écriture attend le réseau : seule l'absence de réseau fait dire « En attente. ». */
    pending: mutation.isPaused && !online,
    busy: mutation.isPending,
    /** « Annuler » s'offre tant que le délai court et qu'aucun envoi n'est en route. */
    undoable: undoable !== null && !mutation.isPending,
    /** Un nouveau « Combien ? » : la phrase et « Annuler » du geste d'avant s'effacent. */
    forget: () => {
      setSaid(null)
      setFailure(null)
      setUndoable(null)
    },
    send: (request: GestureRequest) => start({ kind: 'gesture', write: { ...request, id: crypto.randomUUID(), dishId }, key: nouvelleCle() }),
    cancel: () => {
      if (undoable !== null) start({ kind: 'cancel', ...undoable, key: nouvelleCle() })
    },
    /** Rejoue l'écriture à l'issue inconnue, même identifiant, même clé : le serveur ne la fera pas deux fois. */
    retry: () => {
      if (failure?.status === 'uncertain') start(failure.sent)
    },
  }
}

export type DishGestureState = ReturnType<typeof useDishGesture>
