import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import {
  cancelDone,
  claimStep,
  kitchenOptions,
  markDone,
  rereadKitchen,
  type GestureAnswer,
  type OtherCook,
  type OtherTodo,
} from '../api/ressources/cooking-kitchen'
import { delaiDeReprise, reessaie } from '../api/reprises'

/** « Annuler » reste sous la nouvelle carte 10 secondes (§ 11.2), puis seulement dans « … ». */
const UNDO_SHOWN_MS = 10_000

/** La fin prévue ne se redit que si elle bouge de plus de 5 minutes (§ 11.4). */
const FINISH_MOVE_MS = 5 * 60_000

/** Ce que dit la bulle : la suite d'un geste qu'on n'attendait pas, un envoi qui n'est pas parti, ou la fin prévue qui a bougé. */
export type KitchenNotice =
  | { kind: 'stale' | 'undone' | 'too_late' }
  | { kind: 'taken'; holder: OtherCook | null }
  | { kind: 'failed'; gesture: Gesture['kind'] }
  | { kind: 'finish'; at: string }

/** Le dernier « Fait » de ce téléphone : sa clé l'annule, et son cuisinier dit sous quelle carte proposer « Annuler ». */
interface LastDone {
  gestureKey: string
  cookId: string | null
}

type Gesture =
  | { kind: 'done'; cookId: string | null; stepId: string; gestureKey: string; key: CleIdempotence }
  | { kind: 'claim'; cookId: string | null; step: OtherTodo; key: CleIdempotence }
  | { kind: 'undo'; done: LastDone; key: CleIdempotence }

type Answer = GestureAnswer | 'cancelled' | 'too_late'

function send(id: string, gesture: Gesture): Promise<Answer> {
  switch (gesture.kind) {
    case 'done':
      return markDone(id, gesture.cookId, gesture.stepId, gesture.gestureKey, gesture.key)
    case 'claim':
      return claimStep(id, gesture.cookId, gesture.step, gesture.key)
    case 'undo':
      return cancelDone(id, gesture.done.gestureKey, gesture.key)
  }
}

const stepOf = (gesture: Gesture) => (gesture.kind === 'done' ? gesture.stepId : gesture.kind === 'claim' ? gesture.step.step_id : null)

/**
 * « Fait », « Annuler » et « Aider » (§ 11.2) : un geste à la fois, rejoué avec les mêmes clés en cas de panne ; il dure jusqu'à
 * l'écran relu, si bien qu'un second appui ne vise jamais la carte qui vient d'être faite. La carte suivante vient de l'API, sans
 * attendre de recalcul (§ 11.4), et prend le focus. Un geste refusé n'écrit rien : l'écran relu montre la cuisine à jour, et la bulle
 * dit pourquoi. `finishAt` est la fin prévue de l'écran : la bulle la redit quand elle bouge de plus de 5 minutes.
 */
export function useKitchenGestures(id: string, finishAt: string | null) {
  const queryClient = useQueryClient()
  const [lastDone, setLastDone] = useState<LastDone | null>(null)
  const [undoShown, setUndoShown] = useState(false)
  // La bulle et la fin qu'elle a annoncée vont ensemble : une fin qui bouge se dit dans la même mise à jour.
  const [bubble, setBubble] = useState<{ notice: KitchenNotice | null; finish: string | null }>({ notice: null, finish: finishAt })
  const setNotice = (notice: KitchenNotice | null) => setBubble((current) => ({ ...current, notice }))
  // Un objet neuf par geste abouti : la place de ce cuisinier donne le focus à sa nouvelle carte, une fois.
  const [focus, setFocus] = useState<{ cookId: string | null } | null>(null)
  const sending = useRef(false)

  // Sans écart de plus de 5 minutes, l'heure annoncée reste la référence : de petits glissements finissent par se dire.
  if (finishAt !== bubble.finish) {
    if (finishAt === null || bubble.finish === null) setBubble({ ...bubble, finish: finishAt })
    else if (Math.abs(Date.parse(finishAt) - Date.parse(bubble.finish)) > FINISH_MOVE_MS)
      setBubble({ notice: { kind: 'finish', at: finishAt }, finish: finishAt })
  }

  // Qui a l'étape refusée, dans l'écran relu : `null` si l'écran ne la voit chez personne.
  const holderOf = (stepId: string | null) =>
    queryClient.getQueryData(kitchenOptions(id, null).queryKey)?.kitchen.others.find((cook) => cook.current?.step_id === stepId) ?? null

  const mutation = useMutation<Answer, Error, Gesture>({
    scope: { id: `cuisine-${id}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: async (gesture) => {
      const answer = await send(id, gesture)
      await rereadKitchen(queryClient, id)
      return answer
    },
    onSuccess: (answer, gesture) => {
      if (answer === 'written' && gesture.kind === 'done') {
        setLastDone({ gestureKey: gesture.gestureKey, cookId: gesture.cookId })
        setUndoShown(true)
      }
      if (answer === 'cancelled' || answer === 'too_late') setLastDone(null)
      // Écrit, la bulle n'a rien à dire : la fin prévue que l'écran relu vient peut-être d'annoncer reste.
      const said = noticeOf(answer, () => holderOf(stepOf(gesture)))
      if (said !== null) setNotice(said)
      setFocus({ cookId: gesture.kind === 'undo' ? gesture.done.cookId : gesture.cookId })
    },
    onError: (_, gesture) => {
      setNotice({ kind: 'failed', gesture: gesture.kind })
      void rereadKitchen(queryClient, id)
    },
    onSettled: () => {
      sending.current = false
    },
  })

  useEffect(() => {
    if (!undoShown) return
    const hide = setTimeout(() => setUndoShown(false), UNDO_SHOWN_MS)
    return () => clearTimeout(hide)
  }, [undoShown, lastDone])

  const start = (gesture: Gesture) => {
    if (sending.current) return
    sending.current = true
    setNotice(null)
    mutation.mutate(gesture)
  }

  return {
    done: (cookId: string | null, stepId: string) =>
      start({ kind: 'done', cookId, stepId, gestureKey: crypto.randomUUID(), key: nouvelleCle() }),
    claim: (step: OtherTodo) => start({ kind: 'claim', cookId: null, step, key: nouvelleCle() }),
    undo: () => {
      if (lastDone !== null) start({ kind: 'undo', done: lastDone, key: nouvelleCle() })
    },
    busy: mutation.isPending,
    lastDone,
    /** Le cuisinier sous la carte duquel « Annuler » est proposé, ces 10 secondes ; `undefined` après. */
    undoUnder: undoShown && lastDone !== null ? lastDone.cookId : undefined,
    notice: bubble.notice,
    focus,
  }
}

function noticeOf(answer: Answer, holder: () => OtherCook | null): KitchenNotice | null {
  switch (answer) {
    case 'written':
      return null
    case 'taken':
      return { kind: 'taken', holder: holder() }
    case 'stale':
    case 'too_late':
      return { kind: answer }
    case 'cancelled':
      return { kind: 'undone' }
  }
}
