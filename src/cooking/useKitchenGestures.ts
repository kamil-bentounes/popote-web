import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { rereadCooking, removeWaitingRecipes, sessionOptions } from '../api/ressources/cooking'
import { resumeSession } from '../api/ressources/cooking-end'
import {
  cancelDone,
  claimStep,
  isStepGesture,
  kitchenOptions,
  reportFailure,
  reportMissing,
  reportOutage,
  rereadKitchen,
  returnAppliance,
  sendArrival,
  sendDeparture,
  sendGesture,
  startTimer,
  timed,
  type CardAhead,
  type CurrentCard,
  type GestureAnswer,
  type IngredientFood,
  type IngredientMissing,
  type IngredientReplacement,
  type KitchenGesture,
  type KitchenRead,
  type MissingChoice,
  type MissingRefused,
  type NotSkippable,
  type OtherCook,
  type OtherTodo,
  type Outdated,
  type PendingGesture,
  type StepFailed,
  type StepGesture,
  type StepLeft,
  type TimerGesture,
} from '../api/ressources/cooking-kitchen'
import { moiOptions } from '../api/ressources/moi'
import { crewOptions } from '../api/ressources/plan'
import { delaiDeReprise, reessaie } from '../api/reprises'
import { useEnLigne } from '../etats/reseau'
import type { Phrase } from '../textes/budget'
import { IN_KITCHEN, keptKitchenOptions, ownerOf } from './kept-kitchen'
import { forgetKitchens, keepKitchen, sameOwner, type KeptKitchen, type LastDone, type Owner } from './kitchen-store'
import { shownTimers } from './shownTimers'
import { serverTime } from './useServerClock'

/** « Annuler » reste sous la nouvelle carte 10 secondes (§ 11.2), puis seulement dans « … ». */
const UNDO_SHOWN_MS = 10_000

/** La fin prévue ne se redit que si elle bouge de plus de 5 minutes (§ 11.4). */
const FINISH_MOVE_MS = 5 * 60_000

/** Sans réseau, la carte suivante vient sous le doigt : un second appui aussi rapproché est un double appui, pas son « Fait ». */
const DOUBLE_TAP_MS = 500

/**
 * Ce que dit la bulle : la suite d'un geste qu'on n'attendait pas, un envoi qui n'est pas parti, la fin prévue qui a bougé, le plan
 * refait après un geste, ou le minuteur à la demande lancé, qui arrive dans « Pendant ce temps » sans s'annoncer.
 */
export type KitchenNotice =
  | { kind: 'stale' | 'undone' | 'too_late' | 'nobody_left' | 'too_many_timers' | 'nobody_in' | 'crew_full' }
  /** Le geste d'un cuisinier noté parti : celui de qui tient le téléphone (`cookId` nul), ou d'un autre, qui ne se lit plus. */
  | { kind: 'away'; cookId: string | null }
  /** Un « Fait » ou un « Passer » posé sans réseau, que le plan refait entre-temps refuse au retour : la carte partie revient. */
  | { kind: 'lost'; gesture: StepGesture['kind'] }
  /**
   * « Il me manque un ingrédient » (§ 11.2) : le remplaçant noté, l'ingrédient laissé, le manque seulement noté quand rien n'est
   * possible, ou un choix qui ne tient plus.
   */
  | { kind: 'replaced'; replacement: string }
  | { kind: 'without'; food: string }
  | { kind: 'noted' | 'missing_refused' }
  /** « Je l'enlève » : une recette a commencé entre-temps, elle reste au menu. */
  | { kind: 'still_started' }
  /** « Je suis là ! » pendant la pause : l'arrivée ne la reprend pas, le plan ne se refait qu'à la reprise. */
  | { kind: 'back_in_pause'; arrival: Arrival }
  /** Le minuteur à la demande lancé, que la bulle dit tant qu'il tourne. */
  | { kind: 'timer'; timerId: string; minutes: number }
  | { kind: 'taken'; holder: OtherCook | null }
  | { kind: 'failed'; gesture: KitchenGesture['kind'] | Gesture['kind'] }
  | { kind: 'finish'; at: string }
  /** Ce que Popote répond à la voix (§ 11.5), déjà dit. */
  | { kind: 'voice'; phrase: Phrase }
  | NotSkippable
  | Recalculated

/**
 * « Je suis là ! » : `first`, qui tient le téléphone n'était pas de l'équipage (laissé hors de « Qui cuisine ? ») ; `again`, il était
 * parti.
 */
export type Arrival = 'first' | 'again'

/** Le plan que l'API a refait après un geste : ce qu'il en dit, puis la nouvelle heure de fin (§ 11.2, § 11.4). */
export type Recalculated = { finishAt: string | null } & (
  /** `comesBack` : le cuisinier n'avait rien d'autre à faire, l'étape passée est de nouveau sa carte. */
  | { kind: 'skipped'; comesBack: boolean }
  | { kind: 'redo'; steps: readonly StepLeft[] }
  | { kind: 'dropped'; recipeIds: readonly string[] }
  | { kind: 'left'; cook: OtherCook; alone: boolean }
  /** Un autre cuisinier revenu, dit d'un autre téléphone. */
  | { kind: 'arrived'; cook: OtherCook }
  /** « Je m'en vais », dit de ce téléphone. */
  | { kind: 'gone' }
  /** « Je suis là ! », dit de ce téléphone. */
  | { kind: 'back'; arrival: Arrival }
  | { kind: 'outage'; appliance: string }
  /** « Le four est libre » ou « Je rallume le four ». */
  | { kind: 'returned'; appliance: string }
  /** « Je l'enlève » : les titres lus à l'appui, que la session relue ne donne plus. */
  | { kind: 'removed'; titles: readonly string[] }
)

/**
 * La place de ce cuisinier donne le focus à la carte qui arrive : tout de suite après une réponse de l'API (l'écran est déjà relu), ou
 * dès que la carte `leaving` a laissé la place à la suivante (un « Fait » sans réseau).
 */
export interface KitchenFocus {
  cookId: string | null
  leaving?: string
}

/**
 * Ce que les gestes de ce compte gardent sur l'appareil : la file pas encore envoyée, et le dernier « Fait » écrit, dont la clé
 * l'annule et dont le cuisinier dit sous quelle carte proposer « Annuler ».
 */
type KeptGestures = Pick<KeptKitchen, 'pending'> & { lastDone: LastDone | null }
const NO_GESTURES: KeptGestures = { pending: [], lastDone: null }

/** Un choix de « Il me manque un ingrédient » : l'aliment, et pour `replace` le remplaçant proposé ; leurs noms disent la bulle. */
export type MissingChosen = { food: IngredientFood } & (
  | { choice: 'replace'; replacement: IngredientReplacement }
  | { choice: Exclude<MissingChoice, 'replace'> }
)

/**
 * « Aider », « Annuler », « C'est raté », « Il me manque un ingrédient », un cuisinier qui s'en va ou qui revient, un appareil pris et
 * « Reprendre » : ils demandent le réseau, et partent l'un après l'autre, après les gestes en attente.
 */
type Gesture =
  | { kind: 'claim'; cookId: string | null; step: OtherTodo; key: CleIdempotence }
  | { kind: 'undo'; done: LastDone; key: CleIdempotence }
  | { kind: 'failed'; cookId: string | null; stepId: string; choice: StepFailed['choice']; gestureKey: string; key: CleIdempotence }
  | { kind: 'missing'; cookId: string | null; stepId: string; chosen: MissingChosen; gestureKey: string; key: CleIdempotence }
  /** `cook` nul : qui tient le téléphone s'en va (« Je m'en vais »). */
  | { kind: 'leave'; cookId: string; cook: OtherCook | null; key: CleIdempotence }
  /** « Je suis là ! » : qui tient le téléphone revient en cuisine, ou y entre. */
  | { kind: 'arrive'; key: CleIdempotence }
  | { kind: 'outage'; appliance: string; key: CleIdempotence }
  | { kind: 'return'; appliance: string; key: CleIdempotence }
  | { kind: 'remove'; recipeIds: readonly string[]; titles: readonly string[] }
  | { kind: 'timer'; timerId: string; minutes: number; key: CleIdempotence }
  | { kind: 'resume'; key: CleIdempotence }

/**
 * La place qui prend le focus après la réponse : celle du cuisinier dont la carte change ; aucune pour un geste de « … ». « Reprendre »,
 * qui avait le focus, part avec la pause : la carte donnée le prend ; refusé, la pause reste, et lui aussi.
 */
function focusedBy(gesture: Gesture, notice: KitchenNotice | null): string | null | undefined {
  switch (gesture.kind) {
    case 'claim':
    case 'failed':
    case 'missing':
      return gesture.cookId
    case 'undo':
      return gesture.done.cookId
    case 'arrive':
      return null
    case 'resume':
      return notice === null ? null : undefined
    case 'leave':
    case 'outage':
    case 'return':
    case 'remove':
    case 'timer':
      return undefined
  }
}

const sameCooks = (before: readonly OtherCook[], after: readonly OtherCook[]) =>
  before.length === after.length && before.every((cook, rank) => cook.cook_id === after[rank]?.cook_id)

/** Qui est parti, ou revenu, entre deux lectures ; un départ d'abord, si plusieurs ont changé à la fois. */
function presenceChange(before: readonly OtherCook[], after: readonly OtherCook[]) {
  const absentFrom = (cooks: readonly OtherCook[]) => (cook: OtherCook) => !cooks.some((each) => each.cook_id === cook.cook_id)
  const left = before.find(absentFrom(after))
  if (left !== undefined) return { kind: 'left', cook: left, alone: after.length === 0 } as const
  const arrived = after.find(absentFrom(before))
  return arrived === undefined ? null : ({ kind: 'arrived', cook: arrived } as const)
}

/** La bulle dit déjà ce départ ou cette arrivée : dit de ce téléphone, ou par le refus d'un geste de ce cuisinier, parti entre-temps. */
function alreadySaid(notice: KitchenNotice | null, change: NonNullable<ReturnType<typeof presenceChange>>) {
  if (notice?.kind === 'away') return change.kind === 'left' && notice.cookId === change.cook.cook_id
  return notice?.kind === change.kind && notice.cook.cook_id === change.cook.cook_id
}

/** Un appareil pris, ou rendu, entre deux lectures ; un appareil pris d'abord, si plusieurs ont changé à la fois. */
function applianceChange(before: readonly string[], after: readonly string[]) {
  const taken = after.find((appliance) => !before.includes(appliance))
  if (taken !== undefined) return { kind: 'outage', appliance: taken } as const
  const returned = before.find((appliance) => !after.includes(appliance))
  return returned === undefined ? null : ({ kind: 'returned', appliance: returned } as const)
}

/** La bulle dit déjà ce geste d'appareil : dit de ce téléphone. */
const applianceSaid = (notice: KitchenNotice | null, change: NonNullable<ReturnType<typeof applianceChange>>) =>
  (notice?.kind === 'outage' || notice?.kind === 'returned') && notice.kind === change.kind && notice.appliance === change.appliance

/** Un « Fait » ou un « Passer » en attente, de ce cuisinier, sur cette étape. */
const isStepOf =
  (cookId: string | null, stepId: string) =>
  ({ gesture }: PendingGesture) =>
    isStepGesture(gesture) && gesture.cook_id === cookId && gesture.target_id === stepId

/**
 * Les étapes faites, avec les « Fait » posés sans réseau : l'anneau avance avec la carte (§ 19). En ligne, il attend l'écran relu, comme
 * la carte.
 */
function progressOf({ done, total }: KitchenRead['kitchen']['progress'], pending: readonly PendingGesture[]) {
  const doneOffline = pending.filter(({ gesture, offline }) => offline && gesture.kind === 'done').length
  return { done: Math.min(total, done + doneOffline), total }
}

/**
 * Sans réseau, une carte d'avance qui attend ce qui se fait seul après le « Fait » de la carte en cours (le chili qui mijote) ne vient
 * pas avant ce « Fait » plus `after_done_min`. L'heure de l'appui est celle que l'API en tirera : la lecture qui a signé son jeton, plus
 * le temps écoulé depuis ; sans jeton de cette lecture, elle ne se sait pas, et la carte garde l'heure de l'API.
 */
function afterTheDone(card: CardAhead, currentGesture: KitchenGesture, kitchen: KitchenRead['kitchen']): CardAhead {
  if (card.after_done_min === null || currentGesture.kind !== 'done' || currentGesture.sync_token !== kitchen.sync_token) return card
  const elapsed = currentGesture.elapsed_ms
  if (elapsed == null) return card
  const comesAt = Date.parse(kitchen.server_now) + elapsed + card.after_done_min * 60_000
  if (card.not_before !== null && Date.parse(card.not_before) >= comesAt) return card
  return { ...card, not_before: new Date(comesAt).toISOString() }
}

/**
 * « Fait », « Annuler », « Passer », « Aider », « C'est raté » et « Il me manque un ingrédient » (§ 11.2), « Sorti » et « + 5 min »
 * d'un minuteur et un minuteur à la demande (§ 11.3), un cuisinier qui s'en va ou qui revient et un appareil pris (§ 11.4), « Pause » et
 * « Reprendre » (§ 11.6), et la cuisine sans réseau (§ 19 ; K-C14).
 *
 * Un « Fait », un « Passer », un « Sorti », un « + 5 min » ou « Pause » va en file avec ses clés, gardée sur l'appareil avec la
 * dernière lecture de l'écran (`kitchen-store.ts`) : la file part dans l'ordre, un geste à la fois, au retour du réseau ou tout de
 * suite, et seulement sous le compte qui l'a posée (`owner`).
 * En ligne, le geste dure jusqu'à l'écran relu, si bien qu'un second appui ne vise jamais la carte qui vient d'être faite ; la carte
 * suivante vient de l'API, sans attendre de recalcul (§ 11.4). Sans réseau, elle vient des cartes que l'API a données d'avance, jamais d'un
 * calcul de l'écran ; un geste fait sans réseau porte le jeton de la dernière lecture et le temps écoulé depuis, pour partir à l'heure de
 * l'appui. Dans les deux cas, la carte qui arrive prend le focus. Un geste refusé n'écrit rien : l'écran relu montre la cuisine à jour, et
 * la bulle dit pourquoi ; un geste qui n'a pas pu partir (réseau, API indisponible) reste en tête de file, et repart au retour du réseau ou
 * à un nouvel appui. Sans réseau, une carte qu'une autre étape attend ne se passe pas. Un geste qui fait refaire le plan le dit dans la
 * bulle, avec la nouvelle fin une fois le plan refait ; sinon, la bulle redit la fin prévue quand elle bouge de plus de 5 minutes.
 */
export function useKitchenGestures(id: string, owner: Owner | null, read: KitchenRead) {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  // Ce qu'un autre compte avait gardé ici n'est ni montré ni rejoué : la purge l'efface (`watchKeptKitchens`).
  const gesturesOf = (kept: KeptKitchen | null | undefined): KeptGestures =>
    kept != null && owner !== null && sameOwner(kept, owner) ? { pending: kept.pending, lastDone: kept.lastDone ?? null } : NO_GESTURES
  const keptGestures = () => gesturesOf(queryClient.getQueryData(keptKitchenOptions(id).queryKey))
  const { pending, lastDone } = gesturesOf(useQuery(keptKitchenOptions(id)).data)
  // La cuisine lue dit si l'API annulerait encore ce « Fait » : une étape qui l'attendait, donnée depuis, l'en empêche (§ 11.2).
  const undoable = lastDone !== null && read.kitchen.undoable_dones.includes(lastDone.gestureKey)
  const finishAt = read.kitchen.finish_at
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

  // Sans écart de plus de 5 minutes, l'heure annoncée reste la référence : de petits glissements finissent par se dire. La bulle d'un
  // plan refait dit déjà la fin de l'écran (`NoticeSaid`), qui suit le recalcul parti après le geste : elle ne se redit pas à part.
  const replanSaid = bubble.notice !== null && 'finishAt' in bubble.notice
  if (finishAt !== bubble.finish) {
    if (replanSaid || finishAt === null || bubble.finish === null) setBubble({ ...bubble, finish: finishAt })
    else if (Math.abs(Date.parse(finishAt) - Date.parse(bubble.finish)) > FINISH_MOVE_MS)
      setBubble({ notice: { kind: 'finish', at: finishAt }, finish: finishAt })
  }

  // Un départ ou une arrivée dit d'un autre téléphone se lit à la relecture : la bulle le dit comme un geste d'ici (§ 11.4). Le départ
  // dit d'ici, ou le geste refusé de qui est parti, la bulle l'a déjà, quel que soit l'ordre de la relecture et de la réponse. En
  // pause, c'est la pause qui parle.
  const others = read.kitchen.others
  const [seenOthers, setSeenOthers] = useState(others)
  if (!sameCooks(seenOthers, others)) {
    setSeenOthers(others)
    const change = presenceChange(seenOthers, others)
    if (change !== null && read.kitchen.session_state === 'cooking')
      setBubble((current) => (alreadySaid(current.notice, change) ? current : { notice: { ...change, finishAt }, finish: finishAt }))
  }

  // De même, un appareil pris ou rendu d'un autre téléphone : sans quoi la bulle d'ici dirait encore le plan « sans le four » rendu.
  const appliancesOut = read.kitchen.appliances_out.map(({ appliance }) => appliance)
  const [seenOut, setSeenOut] = useState(appliancesOut)
  const applianceMoved = applianceChange(seenOut, appliancesOut)
  if (applianceMoved !== null) {
    setSeenOut(appliancesOut)
    if (read.kitchen.session_state === 'cooking')
      setBubble((current) =>
        applianceSaid(current.notice, applianceMoved) ? current : { notice: { ...applianceMoved, finishAt }, finish: finishAt },
      )
  }

  // « C'est parti » ne se dit que tant que le minuteur tourne : à zéro, l'alarme a la parole ; sorti d'un autre téléphone, il quitte la
  // relecture. Un minuteur que la relecture n'a jamais montré ne fait pas taire la bulle.
  const timerIds = read.kitchen.timers.map((timer) => timer.id)
  const [seenTimerIds, setSeenTimerIds] = useState(timerIds)
  const saidTimerId = bubble.notice?.kind === 'timer' ? bubble.notice.timerId : null
  if (timerIds.join() !== seenTimerIds.join()) {
    setSeenTimerIds(timerIds)
    if (saidTimerId !== null && seenTimerIds.includes(saidTimerId) && !timerIds.includes(saidTimerId)) setNotice(null)
  }
  const saidTimerEnd = read.kitchen.timers.find((timer) => timer.id === saidTimerId)?.ends_at ?? null
  const serverNow = read.kitchen.server_now
  const readAt = read.readAt
  useEffect(() => {
    if (saidTimerId === null || saidTimerEnd === null) return
    const quiet = () =>
      setBubble((current) => {
        const stillSaid = current.notice?.kind === 'timer' && current.notice.timerId === saidTimerId
        return stillSaid ? { ...current, notice: null } : current
      })
    const rings = setTimeout(quiet, Math.max(0, Date.parse(saidTimerEnd) - serverTime(serverNow, readAt)))
    return () => clearTimeout(rings)
  }, [saidTimerId, saidTimerEnd, serverNow, readAt])

  /**
   * La file ou le dernier « Fait » change, ou l'écran a été relu : la mémoire de la page d'abord, l'appareil ensuite, tant que la session
   * est en cuisine. Un appareil qui refuse d'écrire (navigation privée, disque plein) ne gêne pas l'écran : seul un rechargement les
   * perdrait.
   */
  const keep = (change: (kept: KeptGestures) => Partial<KeptGestures>) => {
    const mine = queryClient.getQueryData(kitchenOptions(id, null).queryKey)
    if (owner === null || mine === undefined) return
    const now = Date.now()
    const before = queryClient.getQueryData(keptKitchenOptions(id).queryKey)
    const gestures = gesturesOf(before)
    const session = queryClient.getQueryData(sessionOptions(id).queryKey)
    const kept: KeptKitchen = {
      ...owner,
      session: id,
      kitchen: mine.kitchen,
      readOn: now - (performance.now() - mine.readAt),
      ...gestures,
      ...change(gestures),
      // Rouverte sans réseau, la session ne se lit pas : ses noms restent ceux de la dernière fois.
      labels: session ?? (before != null && sameOwner(before, owner) ? (before.labels ?? null) : null),
      savedOn: now,
    }
    queryClient.setQueryData(keptKitchenOptions(id).queryKey, kept)
    if (IN_KITCHEN.has(mine.kitchen.session_state)) keepKitchen(kept).catch(() => undefined)
  }

  const keepRead = useEffectEvent(() => keep(() => ({})))
  useEffect(() => keepRead(), [read])

  // L'écran relu de qui tient le téléphone : la fin prévue, et les autres cuisiniers.
  const reread = () => queryClient.getQueryData(kitchenOptions(id, null).queryKey)?.kitchen
  const finishNow = () => reread()?.finish_at ?? null

  // Ce que dit la bulle d'un geste refusé ; prise, l'étape est chez qui l'écran relu la voit (`null` : chez personne).
  const refusal = (answer: Exclude<GestureAnswer, 'written'>, stepId: string, cookId: string | null): KitchenNotice => {
    if (answer === 'taken') return { kind: 'taken', holder: reread()?.others.find((cook) => cook.current?.step_id === stepId) ?? null }
    if (answer === 'away') return { kind: 'away', cookId }
    return typeof answer === 'string' ? { kind: answer } : answer
  }

  // « Il me manque un ingrédient » refusé : un écran qui n'était plus à jour, ou un choix que la question proposait et qui ne tient plus.
  const missingRefusal = (answer: Outdated | MissingRefused, stepId: string): KitchenNotice =>
    answer === 'refused' ? { kind: 'missing_refused' } : refusal(answer, stepId, null)

  // Le plan refait dit sa nouvelle fin : la bulle la garde comme annoncée, sans la redire une seconde fois. Écrit sans rien changer
  // au plan (`null`), la bulle n'a rien à dire : la fin prévue que l'écran relu vient peut-être d'annoncer reste. « Le plan a changé »
  // montre le plan relu : sa fin va avec, sans se dire par-dessus la phrase que le § 11.4 donne à ce refus, quel que soit l'ordre des rendus.
  const say = (notice: KitchenNotice | null) => {
    if (notice === null) return
    const finish = 'finishAt' in notice ? notice.finishAt : notice.kind === 'stale' || notice.kind === 'lost' ? finishNow() : undefined
    setBubble((current) => ({ notice, finish: finish === undefined ? current.finish : finish }))
  }

  /** Envoyer, puis relire l'écran de chaque cuisinier de ce téléphone : la suite vient de l'API, jamais de l'écran. */
  const thenReread = async <T>(write: Promise<T>) => {
    const answer = await write
    await rereadKitchen(queryClient, id)
    return answer
  }

  const run = async (gesture: Gesture): Promise<KitchenNotice | null> => {
    switch (gesture.kind) {
      case 'claim': {
        const answer = await thenReread(claimStep(id, gesture.cookId, gesture.step, gesture.key))
        return answer === 'written' ? null : refusal(answer, gesture.step.step_id, gesture.cookId)
      }
      case 'undo': {
        const answer = await thenReread(cancelDone(id, gesture.done.gestureKey, gesture.key))
        return { kind: answer === 'cancelled' ? 'undone' : 'too_late' }
      }
      case 'failed': {
        const answer = await thenReread(reportFailure(id, gesture.stepId, gesture.choice, gesture.gestureKey, gesture.key))
        if (answer === 'stale' || answer === 'taken') return refusal(answer, gesture.stepId, gesture.cookId)
        return answer.choice === 'redo'
          ? { kind: 'redo', steps: answer.redo, finishAt: finishNow() }
          : { kind: 'dropped', recipeIds: answer.dropped_recipe_ids, finishAt: finishNow() }
      }
      case 'missing': {
        const { stepId, chosen } = gesture
        const replacementFoodId = chosen.choice === 'replace' ? chosen.replacement.food_id : undefined
        const missing = { stepId, foodId: chosen.food.id, choice: chosen.choice, replacementFoodId }
        const answer = await thenReread(reportMissing(id, missing, gesture.gestureKey, gesture.key))
        if (typeof answer === 'string') return missingRefusal(answer, stepId)
        // La ressource rend la réponse du choix fait, ou refuse.
        switch (chosen.choice) {
          case 'replace':
            return { kind: 'replaced', replacement: chosen.replacement.name }
          case 'without':
            return { kind: 'without', food: chosen.food.name }
          case 'drop_recipe':
            return { kind: 'dropped', recipeIds: answer.recipe_ids, finishAt: finishNow() }
        }
      }
      case 'leave': {
        const { state } = await thenReread(sendDeparture(id, gesture.cookId, gesture.key))
        if (state === 'paused') return { kind: 'nobody_left' }
        if (gesture.cook === null) return { kind: 'gone', finishAt: finishNow() }
        return { kind: 'left', cook: gesture.cook, alone: reread()?.others.length === 0, finishAt: finishNow() }
      }
      case 'arrive': {
        // Lu avant l'arrivée, qui fait de qui entre un cuisinier comme un autre.
        const arrival: Arrival = reread()?.my_absent_cook_id == null ? 'first' : 'again'
        const answer = await thenReread(sendArrival(id, gesture.key))
        if (answer === 'crew_full') return { kind: 'crew_full' }
        if (reread()?.session_state === 'paused') return { kind: 'back_in_pause', arrival }
        return { kind: 'back', arrival, finishAt: finishNow() }
      }
      case 'outage': {
        await thenReread(reportOutage(id, gesture.appliance, gesture.key))
        // L'équipage ne se lit que « … » ouvert : oublié, il se relit à la prochaine ouverture, sans montrer l'appareil pris entre-temps.
        queryClient.removeQueries({ queryKey: crewOptions(id).queryKey })
        return { kind: 'outage', appliance: gesture.appliance, finishAt: finishNow() }
      }
      case 'return': {
        await thenReread(returnAppliance(id, gesture.appliance, gesture.key))
        queryClient.removeQueries({ queryKey: crewOptions(id).queryKey })
        return { kind: 'returned', appliance: gesture.appliance, finishAt: finishNow() }
      }
      case 'remove': {
        const answer = await thenReread(removeWaitingRecipes(queryClient, id, gesture.recipeIds))
        void rereadCooking(queryClient, id)
        return answer === 'started' ? { kind: 'still_started' } : { kind: 'removed', titles: gesture.titles, finishAt: finishNow() }
      }
      case 'timer': {
        const answer = await thenReread(startTimer(id, gesture.timerId, gesture.minutes, gesture.key))
        return answer === 'started' ? { kind: 'timer', timerId: gesture.timerId, minutes: gesture.minutes } : { kind: 'too_many_timers' }
      }
      case 'resume': {
        const answer = await thenReread(resumeSession(id, gesture.key))
        return answer === 'resumed' ? null : { kind: 'nobody_in' }
      }
    }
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
    onSuccess: (answer, { gesture, offline }) => {
      flushing.current = false
      if (answer === 'not_mine') {
        forgetKitchens((kept) => kept.session === id).catch(() => undefined)
        queryClient.setQueryData(keptKitchenOptions(id).queryKey, null)
        return
      }
      const written = answer === 'written' && gesture.kind === 'done'
      keep(({ pending: queued, lastDone: last }) => ({
        pending: queued.filter((each) => each.gesture.key !== gesture.key),
        lastDone: written ? { gestureKey: gesture.key, cookId: gesture.cook_id ?? null } : last,
      }))
      if (!isStepGesture(gesture)) return
      if (written) setUndoShown(true)
      if (answer === 'stale' && offline) say({ kind: 'lost', gesture: gesture.kind })
      else if (answer !== 'written') say(refusal(answer, gesture.target_id, gesture.cook_id ?? null))
      else if (gesture.kind === 'skip') {
        const card = queryClient.getQueryData(kitchenOptions(id, gesture.cook_id ?? null).queryKey)?.kitchen.current
        say({ kind: 'skipped', comesBack: card?.step_id === gesture.target_id, finishAt: finishNow() })
      }
      setFocus({ cookId: gesture.cook_id ?? null })
    },
    onError: (error, { gesture }) => {
      flushing.current = false
      setNotice({ kind: 'failed', gesture: gesture.kind })
      if (!reessaie(0, error)) keep(({ pending: queued }) => ({ pending: queued.filter((each) => each.gesture.key !== gesture.key) }))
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

  const mutation = useMutation<KitchenNotice | null, Error, Gesture>({
    scope: { id: `cuisine-${id}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: run,
    onSuccess: (notice, gesture) => {
      if (gesture.kind === 'undo') keep(() => ({ lastDone: null }))
      say(notice)
      const cookId = focusedBy(gesture, notice)
      if (cookId !== undefined) setFocus({ cookId })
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

  /** La bulle se tait dès l'appui ; pour un minuteur ou « Pause », l'écran relu dit ce que l'API en a fait. */
  const queue = (gesture: KitchenGesture) => {
    setNotice(null)
    const queued: PendingGesture = online
      ? { gesture, idempotencyKey: nouvelleCle() }
      : { gesture: timed(gesture, read), idempotencyKey: nouvelleCle(), offline: true }
    keep(({ pending: kept }) => ({ pending: [...kept, queued] }))
  }

  const queueStep = (kind: StepGesture['kind'], cookId: string | null, stepId: string) => {
    const now = performance.now()
    if (!online && now - (lastTap.current.get(cookId) ?? -Infinity) < DOUBLE_TAP_MS) return
    lastTap.current.set(cookId, now)
    // La file de la page, pas celle du dernier rendu : deux appuis dans le même instant la voient changer.
    if (keptGestures().pending.some(isStepOf(cookId, stepId))) {
      if (!flushing.current) setResend((count) => count + 1)
      return
    }
    queue({ key: crypto.randomUUID(), kind, target_id: stepId, cook_id: cookId })
    if (!online) setFocus({ cookId, leaving: stepId })
  }

  const queueTimer = (kind: TimerGesture['kind'], timerId: string) => queue({ key: crypto.randomUUID(), kind, target_id: timerId })

  /**
   * La question de « Il me manque un ingrédient » : ce qu'on peut faire, ou `null` quand la bulle a déjà répondu (le manque noté faute
   * de choix, un refus, un échec). Elle n'écrit rien d'autre que ce manque noté : elle part sans attendre les gestes en cours.
   */
  const askMissing = async (stepId: string, foodId: string): Promise<IngredientMissing | null> => {
    setNotice(null)
    try {
      const answer = await reportMissing(id, { stepId, foodId }, crypto.randomUUID(), nouvelleCle())
      if (typeof answer !== 'string' && answer.outcome === 'options') return answer
      await rereadKitchen(queryClient, id)
      // Sans choix, la ressource ne rend que `options` ou `noted`.
      say(typeof answer === 'string' ? missingRefusal(answer, stepId) : { kind: 'noted' })
    } catch {
      setNotice({ kind: 'failed', gesture: 'missing' })
      void rereadKitchen(queryClient, id)
    }
    return null
  }

  /** En ligne, l'API dit si la carte se passe, et ce qui l'attend ; sans réseau, la carte le dit d'avance. */
  const skip = (cookId: string | null, card: CurrentCard | CardAhead) => {
    if (!online && !card.passable) setNotice({ kind: 'not_skippable', recipeIds: [] })
    else queueStep('skip', cookId, card.step_id)
  }

  /**
   * La carte qu'un cuisinier voit. En ligne, celle de l'écran lu, jusqu'à sa relecture. Sans réseau, la première des cartes données
   * d'avance dont le « Fait » n'attend pas, à son heure (`afterTheDone`) ; `null` quand il n'en reste aucune (« Pas d'autre carte sans
   * réseau. »).
   */
  const shownCard = (cookId: string | null, cookRead: KitchenRead): CurrentCard | CardAhead | null => {
    const { current, ahead } = cookRead.kitchen
    if (online || current === null) return current
    const currentPending = pending.find(isStepOf(cookId, current.step_id))
    if (currentPending === undefined) return current
    const card = ahead.find((each) => !pending.some(isStepOf(cookId, each.step_id)))
    // Le geste est daté sur la lecture de l'écran (`queue`), même pour la carte d'un cuisinier aidé.
    return card === undefined ? null : afterTheDone(card, currentPending.gesture, read.kitchen)
  }

  return {
    done: (cookId: string | null, stepId: string) => queueStep('done', cookId, stepId),
    skip,
    out: (timerId: string) => queueTimer('out', timerId),
    plus5: (timerId: string) => queueTimer('plus5', timerId),
    /** Sans réseau, elle se garde en file comme un « Fait » : l'écran est en pause dès l'appui. */
    pause: () => queue({ key: crypto.randomUUID(), kind: 'pause' }),
    resume: () => start({ kind: 'resume', key: nouvelleCle() }),
    claim: (step: OtherTodo) => start({ kind: 'claim', cookId: null, step, key: nouvelleCle() }),
    fail: (cookId: string | null, stepId: string, choice: StepFailed['choice']) =>
      start({ kind: 'failed', cookId, stepId, choice, gestureKey: crypto.randomUUID(), key: nouvelleCle() }),
    askMissing,
    /** Le choix fait après la question : un autre geste, sous une autre clé. */
    missing: (cookId: string | null, stepId: string, chosen: MissingChosen) =>
      start({ kind: 'missing', cookId, stepId, chosen, gestureKey: crypto.randomUUID(), key: nouvelleCle() }),
    leave: (cook: OtherCook) => start({ kind: 'leave', cookId: cook.cook_id, cook, key: nouvelleCle() }),
    /** « Je m'en vais » : `myCookId`, le cuisinier de ce téléphone que l'écran lu nomme. */
    leaveMyself: (myCookId: string) => start({ kind: 'leave', cookId: myCookId, cook: null, key: nouvelleCle() }),
    arriveMyself: () => start({ kind: 'arrive', key: nouvelleCle() }),
    outage: (appliance: string) => start({ kind: 'outage', appliance, key: nouvelleCle() }),
    returnAppliance: (appliance: string) => start({ kind: 'return', appliance, key: nouvelleCle() }),
    /** « Je l'enlève » : `titles`, ceux de l'écran, que la bulle redira une fois les recettes parties. */
    remove: (recipeIds: readonly string[], titles: readonly string[]) => start({ kind: 'remove', recipeIds, titles }),
    /** Un minuteur à la demande : il ne part qu'en ligne (rien ne le garde en file). */
    startTimer: (minutes: number) => start({ kind: 'timer', timerId: crypto.randomUUID(), minutes, key: nouvelleCle() }),
    undo: () => {
      if (undoable) start({ kind: 'undo', done: lastDone, key: nouvelleCle() })
    },
    busy: (flush.isPending && !flush.isPaused) || (mutation.isPending && !mutation.isPaused),
    shownCard,
    /** Ce cuisinier a des gestes qui attendent le réseau (« En attente. »). */
    waits: (cookId: string | null) => pending.some(({ gesture }) => isStepGesture(gesture) && gesture.cook_id === cookId),
    /** En pause pour tout le monde, ou une pause d'ici attend le réseau. */
    paused: read.kitchen.session_state === 'paused' || pending.some(({ gesture }) => gesture.kind === 'pause'),
    /** Les minuteurs de l'écran, avec ce qu'en font les gestes en file. */
    timers: shownTimers(read.kitchen, pending),
    progress: progressOf(read.kitchen.progress, pending),
    lastDone,
    /** Le dernier « Fait » s'annule encore : « Annuler » n'est proposé que si l'API l'accepterait. */
    undoable,
    /** Le cuisinier sous la carte duquel « Annuler » est proposé, ces 10 secondes ; `undefined` après. */
    undoUnder: undoShown && undoable ? lastDone.cookId : undefined,
    notice: bubble.notice,
    /** Ce que dit la bulle, d'ailleurs que d'un geste : une réponse à la voix. */
    tell: say,
    /** Retire ce que `tell` a dit, si la bulle le dit encore : une phrase dite depuis reste. */
    withdraw: (notice: KitchenNotice) => setBubble((current) => (current.notice === notice ? { ...current, notice: null } : current)),
    focus,
    /** Donne le focus à la carte de ce cuisinier, d'ailleurs que d'un geste : après une feuille qui l'a laissé tomber. */
    focusCard: (cookId: string | null) => setFocus({ cookId }),
  }
}
