import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import {
  cancelDone,
  claimStep,
  kitchenOptions,
  rereadKitchen,
  sendGesture,
  timed,
  type CardAhead,
  type CurrentCard,
  type GestureAnswer,
  type KitchenRead,
  type OtherCook,
  type OtherTodo,
  type PendingGesture,
} from '../api/ressources/cooking-kitchen'
import { moiOptions } from '../api/ressources/moi'
import { delaiDeReprise, reessaie } from '../api/reprises'
import { useEnLigne } from '../etats/reseau'
import { IN_KITCHEN, keptKitchenOptions, ownerOf } from './kept-kitchen'
import { forgetKitchens, keepKitchen, sameOwner, type KeptKitchen, type Owner } from './kitchen-store'

/** « Annuler » reste sous la nouvelle carte 10 secondes (§ 11.2), puis seulement dans « … ». */
const UNDO_SHOWN_MS = 10_000

/** La fin prévue ne se redit que si elle bouge de plus de 5 minutes (§ 11.4). */
const FINISH_MOVE_MS = 5 * 60_000

/** Sans réseau, la carte suivante vient sous le doigt : un second appui aussi rapproché est un double appui, pas son « Fait ». */
const DOUBLE_TAP_MS = 500

/** Ce que dit la bulle : la suite d'un geste qu'on n'attendait pas, un envoi qui n'est pas parti, ou la fin prévue qui a bougé. */
export type KitchenNotice =
  | { kind: 'stale' | 'undone' | 'too_late' }
  | { kind: 'taken'; holder: OtherCook | null }
  | { kind: 'failed'; gesture: 'done' | Gesture['kind'] }
  | { kind: 'finish'; at: string }

/**
 * La place de ce cuisinier donne le focus à la carte qui arrive : tout de suite après une réponse de l'API (l'écran est déjà relu), ou
 * dès que la carte `leaving` a laissé la place à la suivante (un « Fait » sans réseau).
 */
export interface KitchenFocus {
  cookId: string | null
  leaving?: string
}

/** Le dernier « Fait » de ce téléphone : sa clé l'annule, et son cuisinier dit sous quelle carte proposer « Annuler ». */
interface LastDone {
  gestureKey: string
  cookId: string | null
}

/** « Aider » et « Annuler » : ils demandent le réseau, et partent l'un après l'autre, après les « Fait » en attente. */
type Gesture =
  { kind: 'claim'; cookId: string | null; step: OtherTodo; key: CleIdempotence } | { kind: 'undo'; done: LastDone; key: CleIdempotence }

type Answer = GestureAnswer | 'cancelled' | 'too_late'

function send(id: string, gesture: Gesture): Promise<Answer> {
  switch (gesture.kind) {
    case 'claim':
      return claimStep(id, gesture.cookId, gesture.step, gesture.key)
    case 'undo':
      return cancelDone(id, gesture.done.gestureKey, gesture.key)
  }
}

/** Un « Fait » en attente, de ce cuisinier, sur cette étape. */
const isDoneOf =
  (cookId: string | null, stepId: string) =>
  ({ gesture }: PendingGesture) =>
    gesture.kind === 'done' && gesture.cook_id === cookId && gesture.target_id === stepId

/**
 * « Fait », « Annuler » et « Aider » (§ 11.2), et la cuisine sans réseau (§ 19 ; K-C14).
 *
 * Un « Fait » va en file avec ses clés, gardée sur l'appareil avec la dernière lecture de l'écran (`kitchen-store.ts`) : la file part
 * dans l'ordre, un geste à la fois, au retour du réseau ou tout de suite, et seulement sous le compte qui l'a posée (`owner`). En ligne,
 * le geste dure jusqu'à l'écran relu, si bien qu'un second appui ne vise jamais la carte qui vient d'être faite ; la carte suivante vient
 * de l'API, sans attendre de recalcul (§ 11.4). Sans réseau, elle vient des cartes que l'API a données d'avance, jamais d'un calcul de
 * l'écran ; un geste fait sans réseau porte le jeton de la dernière lecture et le temps écoulé depuis, pour partir à l'heure de l'appui.
 * Dans les deux cas, la carte qui arrive prend le focus. Un geste refusé n'écrit rien : l'écran relu montre la cuisine à jour, et la
 * bulle dit pourquoi ; un geste qui n'a pas pu partir (réseau, API indisponible) reste en tête de file, et repart au retour du réseau
 * ou à un nouvel appui. La bulle redit la fin prévue quand elle bouge de plus de 5 minutes.
 */
export function useKitchenGestures(id: string, owner: Owner | null, read: KitchenRead) {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  // Ce qu'un autre compte avait gardé ici n'est ni montré ni rejoué : la purge l'efface (`watchKeptKitchens`).
  const queueOf = (kept: KeptKitchen | null | undefined) => (kept != null && owner !== null && sameOwner(kept, owner) ? kept.pending : [])
  const pending = queueOf(useQuery(keptKitchenOptions(id)).data)
  const finishAt = read.kitchen.finish_at
  const [lastDone, setLastDone] = useState<LastDone | null>(null)
  const [undoShown, setUndoShown] = useState(false)
  // La bulle et la fin qu'elle a annoncée vont ensemble : une fin qui bouge se dit dans la même mise à jour.
  const [bubble, setBubble] = useState<{ notice: KitchenNotice | null; finish: string | null }>({ notice: null, finish: finishAt })
  const setNotice = (notice: KitchenNotice | null) => setBubble((current) => ({ ...current, notice }))
  // Un objet neuf par carte qui arrive : la place de ce cuisinier donne le focus à sa nouvelle carte, une fois.
  const [focus, setFocus] = useState<KitchenFocus | null>(null)
  // Un nouvel appui sur un « Fait » resté en file le renvoie.
  const [resend, setResend] = useState(0)
  const sending = useRef(false)
  const flushing = useRef(false)
  const lastTap = useRef(new Map<string | null, number>())

  // Sans écart de plus de 5 minutes, l'heure annoncée reste la référence : de petits glissements finissent par se dire.
  if (finishAt !== bubble.finish) {
    if (finishAt === null || bubble.finish === null) setBubble({ ...bubble, finish: finishAt })
    else if (Math.abs(Date.parse(finishAt) - Date.parse(bubble.finish)) > FINISH_MOVE_MS)
      setBubble({ notice: { kind: 'finish', at: finishAt }, finish: finishAt })
  }

  /**
   * La file change, ou l'écran a été relu : la mémoire de la page d'abord, l'appareil ensuite, tant que la session est en cuisine. Un
   * appareil qui refuse d'écrire (navigation privée, disque plein) ne gêne pas l'écran : seul un rechargement perdrait la file.
   */
  const keep = (change: (pending: readonly PendingGesture[]) => PendingGesture[]) => {
    const mine = queryClient.getQueryData(kitchenOptions(id, null).queryKey)
    if (owner === null || mine === undefined) return
    const now = Date.now()
    const kept = {
      ...owner,
      session: id,
      kitchen: mine.kitchen,
      readOn: now - (performance.now() - mine.readAt),
      pending: change(queueOf(queryClient.getQueryData(keptKitchenOptions(id).queryKey))),
      savedOn: now,
    }
    queryClient.setQueryData(keptKitchenOptions(id).queryKey, kept)
    if (IN_KITCHEN.has(mine.kitchen.session_state)) keepKitchen(kept).catch(() => undefined)
  }

  const keepRead = useEffectEvent(() => keep((queued) => [...queued]))
  useEffect(() => keepRead(), [read])

  // Qui a l'étape refusée, dans l'écran relu : `null` si l'écran ne la voit chez personne.
  const holderOf = (stepId: string | null) =>
    queryClient.getQueryData(kitchenOptions(id, null).queryKey)?.kitchen.others.find((cook) => cook.current?.step_id === stepId) ?? null

  const answered = (answer: Answer, stepId: string | null, cookId: string | null) => {
    // Écrit, la bulle n'a rien à dire : la fin prévue que l'écran relu vient peut-être d'annoncer reste.
    const said = noticeOf(answer, () => holderOf(stepId))
    if (said !== null) setNotice(said)
    setFocus({ cookId })
  }

  const flush = useMutation<GestureAnswer | 'not_mine', Error, PendingGesture>({
    scope: { id: `cuisine-${id}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: async (queued) => {
      const signedIn = ownerOf(await queryClient.ensureQueryData(moiOptions))
      if (owner === null || signedIn === null || !sameOwner(owner, signedIn)) return 'not_mine'
      const answer = await sendGesture(id, queued)
      await rereadKitchen(queryClient, id)
      return answer
    },
    onSuccess: (answer, { gesture }) => {
      flushing.current = false
      if (answer === 'not_mine') {
        forgetKitchens((kept) => kept.session === id).catch(() => undefined)
        queryClient.setQueryData(keptKitchenOptions(id).queryKey, null)
        return
      }
      keep((queued) => queued.filter((each) => each.gesture.key !== gesture.key))
      if (gesture.kind !== 'done') return
      if (answer === 'written') {
        setLastDone({ gestureKey: gesture.key, cookId: gesture.cook_id ?? null })
        setUndoShown(true)
      }
      answered(answer, gesture.target_id, gesture.cook_id ?? null)
    },
    onError: (error, { gesture }) => {
      flushing.current = false
      setNotice({ kind: 'failed', gesture: 'done' })
      if (!reessaie(0, error)) keep((queued) => queued.filter((each) => each.gesture.key !== gesture.key))
      void rereadKitchen(queryClient, id)
    },
  })

  const next = pending[0]
  const { mutate: sendNext } = flush
  useEffect(() => {
    if (!online || next === undefined || flushing.current) return
    flushing.current = true
    sendNext(next)
  }, [online, next, resend, sendNext])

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
      if (answer === 'cancelled' || answer === 'too_late') setLastDone(null)
      if (gesture.kind === 'undo') answered(answer, null, gesture.done.cookId)
      else answered(answer, gesture.step.step_id, gesture.cookId)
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

  const done = (cookId: string | null, stepId: string) => {
    const now = performance.now()
    if (!online && now - (lastTap.current.get(cookId) ?? -Infinity) < DOUBLE_TAP_MS) return
    lastTap.current.set(cookId, now)
    // La file de la page, pas celle du dernier rendu : deux appuis dans le même instant la voient changer.
    if (queueOf(queryClient.getQueryData(keptKitchenOptions(id).queryKey)).some(isDoneOf(cookId, stepId))) {
      if (!flushing.current) setResend((count) => count + 1)
      return
    }
    setNotice(null)
    const gesture = { key: crypto.randomUUID(), kind: 'done', target_id: stepId, cook_id: cookId } as const
    keep((queued) => [...queued, { gesture: online ? gesture : timed(gesture, read), idempotencyKey: nouvelleCle() }])
    if (!online) setFocus({ cookId, leaving: stepId })
  }

  /**
   * La carte qu'un cuisinier voit. En ligne, celle de l'écran lu, jusqu'à sa relecture. Sans réseau, la première des cartes données
   * d'avance dont le « Fait » n'attend pas ; `null` quand il n'en reste aucune (« Pas d'autre carte sans réseau. »).
   */
  const shownCard = (cookId: string | null, cookRead: KitchenRead): CurrentCard | CardAhead | null => {
    const { current, ahead } = cookRead.kitchen
    if (online || current === null) return current
    return [current, ...ahead].find((card) => !pending.some(isDoneOf(cookId, card.step_id))) ?? null
  }

  return {
    done,
    claim: (step: OtherTodo) => start({ kind: 'claim', cookId: null, step, key: nouvelleCle() }),
    undo: () => {
      if (lastDone !== null) start({ kind: 'undo', done: lastDone, key: nouvelleCle() })
    },
    busy: (flush.isPending && !flush.isPaused) || (mutation.isPending && !mutation.isPaused),
    shownCard,
    /** Ce cuisinier a des gestes qui attendent le réseau (« En attente. »). */
    waits: (cookId: string | null) => pending.some(({ gesture }) => gesture.kind === 'done' && gesture.cook_id === cookId),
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
