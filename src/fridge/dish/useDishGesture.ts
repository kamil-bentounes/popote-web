import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { ErreurApi, ErreurReseau } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import type { MealOffer } from '../../api/ressources/catch-up'
import {
  cancelGesture,
  dishKey,
  GestureRefused,
  selectionsKey,
  writeGesture,
  type DishDetail,
  type GestureCancelled,
  type GestureDone,
  type GestureRequest,
  type GestureWrite,
} from '../../api/ressources/dish'
import type { MembreDuFoyer } from '../../api/ressources/foyer'
import { fridgeKey } from '../../api/ressources/fridge'
import { changeMeal, MealRefused, type MealChange } from '../../api/ressources/meals'
import { weekOptions } from '../../api/ressources/week'
import { reessaie } from '../../api/reprises'
import { useEnLigne } from '../../etats/reseau'
import type { Phrase } from '../../textes/budget'
import { fridge } from '../../textes/fridge'
import { formatDayMonth } from '../../week/days'
import { mealsLeft } from '../phrases'
import type { GestureButton } from './useGestureChoice'

const texts = fridge.gestures

/** « Annuler » reste offert six secondes après le geste (§ 10). */
export const UNDO_DELAY_MS = 6_000

/** Où va le focus quand la fiche change sous la personne : la part touchée, la phrase qui dit ce qui s'est passé, ou l'étape suivante. */
export type Landing = { on: 'token'; portionId: string } | { on: 'phrase' | 'heading' | 'question' } | { on: 'gesture'; button: GestureButton }

/**
 * Un geste, son annulation, ou le « Oui » qui pose une part sortie sur le repas proposé (avec ce que Popote en dira, et les offres qui
 * restent). Son identifiant et sa clé naissent au toucher et se gardent d'un essai à l'autre.
 */
type Sent =
  | { kind: 'gesture'; write: GestureWrite; key: CleIdempotence }
  | { kind: 'cancel'; gestureId: string; key: CleIdempotence }
  | { kind: 'place'; change: MealChange; said: Phrase; rest: readonly MealOffer[]; key: CleIdempotence }

type Outcome = { kind: 'done'; done: GestureDone } | { kind: 'undone'; cancelled: GestureCancelled } | { kind: 'placed' }

/** Une écriture pas encore notée : son issue est inconnue (à rejouer à l'identique), ou elle est refusée sans raison à dire. */
type Failure = { status: 'uncertain'; sent: Sent } | { status: 'refused' }

// Le serveur traite encore la même clé : l'issue n'est pas connue, et rejouer la même clé ne fera pas le geste deux fois.
const unknownOutcome = (error: Error) => error instanceof ErreurReseau || (error instanceof ErreurApi && error.code === 'requete_en_cours')

function refusalPhrase({ refusal, reasons }: GestureRefused): Phrase {
  if (refusal === 'repas_change') return texts.mealChanged
  if (refusal === 'repas_deja_note') return texts.mealNoted
  // Les parts n'ont pas changé : c'est le repas choisi qui précède la cuisson.
  if (refusal === 'part_non_eligible' && reasons.length > 0 && reasons.every((reason) => reason === 'cooked_after')) return texts.cookedAfter
  return texts.changed
}

/** Congelées, les parts se gardent jusqu'à la date que le serveur leur donne : la plus proche, lue sur la fiche relue. */
function frozenUntil(write: GestureWrite, dish: DishDetail | null): string | null {
  const ids = new Set(write.parts.map((part) => part.portion_id))
  const dates = (dish?.portions ?? []).filter((portion) => ids.has(portion.portion_id)).map((portion) => portion.due_on)
  return dates.length === 0 ? null : formatDayMonth(dates.sort()[0]!)
}

/**
 * Ce que Popote dit d'un geste fait. Une sortie dit aussi les repas trop lointains qu'elle a vidés (§ 4.6), une correction ceux où
 * sa part serait déjà à jeter (§ 4.2) : la sortie ne les connaît qu'à la réponse ; la correction les a dits avant par son aperçu, et
 * les redit tels que le serveur les a vidés (l'aperçu a pu manquer, ou la semaine changer entre-temps).
 */
function donePhrase(write: GestureWrite, { dish, releasedMeals }: GestureDone, today: string, members: readonly MembreDuFoyer[]): Phrase {
  const count = write.parts.length
  const leaving = (phrase: Phrase): Phrase =>
    releasedMeals.length === 0 ? phrase : { ...phrase, after: ` ${texts.leaves(releasedMeals.length, mealsLeft(releasedMeals, today, members))}` }
  switch (write.gesture) {
    case 'eat':
      return texts.done.eat
    case 'ate_expired':
      return texts.done.ate_expired
    case 'discard':
      return texts.done.discard()
    case 'take_out':
      return leaving(texts.done.take_out(count))
    case 'freeze':
      return texts.done.freeze(count, frozenUntil(write, dish))
    case 'correct':
      return leaving(texts.done.correct)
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
 * gestes qui s'annulent. Sorties sans repas, les parts se proposent une à une sur un repas vide de demain (§ 4.6). Refusé parce que les parts
 * ou le repas ont changé, rien n'est écrit et la fiche à jour se montre. Un seul envoi à la fois, même sous un double appui.
 */
export function useDishGesture(
  dishId: string,
  { today, members, land, closeChoice }: { today: string; members: readonly MembreDuFoyer[]; land: (landing: Landing) => void; closeChoice: () => void },
) {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const [said, setSaid] = useState<Phrase | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [offers, setOffers] = useState<readonly MealOffer[]>([])
  const [undoableGestureId, setUndoableGestureId] = useState<string | null>(null)

  useEffect(() => {
    if (undoableGestureId === null) return
    const timer = setTimeout(() => setUndoableGestureId(null), UNDO_DELAY_MS)
    return () => clearTimeout(timer)
  }, [undoableGestureId])

  /**
   * Les parts ont bougé : le « Combien ? » suivant relit ce que le serveur prendrait. Sa requête, éteinte mais toujours observée hors
   * du choix, garderait sinon la sélection d'avant, avec des parts déjà prises.
   */
  const forgetSelections = () => queryClient.removeQueries({ queryKey: selectionsKey(dishId) })

  const show = async (dish: DishDetail | null) => {
    // Une lecture partie avant l'écriture ne doit pas remettre l'ancienne fiche par-dessus celle que le serveur vient de rendre.
    await queryClient.cancelQueries({ queryKey: dishKey(dishId), exact: true })
    forgetSelections()
    // Sans fiche, le plat n'a plus de part : la feuille le montre vide plutôt que de se fermer sous le doigt (« Annuler » la remplit).
    queryClient.setQueryData<DishDetail>(dishKey(dishId), (current) => dish ?? (current && { ...current, portions: [] }))
    void queryClient.invalidateQueries({ queryKey: fridgeKey })
    void queryClient.invalidateQueries({ queryKey: weekOptions.queryKey })
  }

  /** Une part posée dans la semaine change sa fiche, le frigo et la semaine. */
  const reread = () => {
    forgetSelections()
    for (const queryKey of [dishKey(dishId), fridgeKey, weekOptions.queryKey]) void queryClient.invalidateQueries({ queryKey })
  }

  /** Les offres qui restent : la suivante se pose à la place de la question, ou Popote a fini de demander. */
  const settleOffers = (rest: readonly MealOffer[]) => {
    setOffers(rest)
    land({ on: rest.length > 0 ? 'question' : 'phrase' })
  }

  const mutation = useMutation<Outcome, Error, Sent>({
    retry: reessaie,
    mutationFn: async (sent): Promise<Outcome> => {
      switch (sent.kind) {
        case 'gesture':
          return { kind: 'done', done: await writeGesture(sent.write, sent.key) }
        case 'cancel':
          return { kind: 'undone', cancelled: await cancelGesture(sent.gestureId, sent.key) }
        case 'place':
          await changeMeal(sent.change, sent.key)
          return { kind: 'placed' }
      }
    },
    onSuccess: async (outcome, sent) => {
      setFailure(null)
      if (outcome.kind === 'done' && sent.kind === 'gesture') {
        await show(outcome.done.dish)
        setSaid(donePhrase(sent.write, outcome.done, today, members))
        const { gestureId, offers } = outcome.done
        setUndoableGestureId(gestureId)
        setOffers(offers)
        closeChoice()
        land(offers.length > 0 ? { on: 'question' } : firstToken(outcome.done.dish))
      } else if (outcome.kind === 'undone' && sent.kind === 'cancel') {
        const { dish, restored, not_restored, lost_meals } = outcome.cancelled
        await show(dish)
        setSaid(texts.undone(lost_meals.length, mealsLeft(lost_meals, today, members), not_restored.length))
        setUndoableGestureId(null)
        // Rendues au congélateur, les parts n'ont plus rien à poser.
        setOffers([])
        land(firstToken(dish, restored))
      } else if (sent.kind === 'place') {
        reread()
        setSaid(sent.said)
        // Posée sur un repas, la part ne se rend plus au congélateur d'ici.
        setUndoableGestureId(null)
        settleOffers(sent.rest)
      }
    },
    onError: async (error, sent) => {
      if (unknownOutcome(error)) setFailure({ status: 'uncertain', sent })
      else if (sent.kind === 'place') {
        if (error instanceof MealRefused || (error instanceof ErreurApi && error.status === 404)) {
          // Le repas proposé n'est plus vide, ou la part a bougé : rien n'est posé, et les offres d'avant ne valent plus.
          setFailure(null)
          reread()
          setSaid(fridge.bubble.changed)
          settleOffers([])
        } else setFailure({ status: 'refused' })
      } else if (error instanceof GestureRefused) {
        setFailure(null)
        await show(error.dish)
        if (error.refusal === 'annulation_trop_tard') {
          setSaid(texts.tooLate)
          setUndoableGestureId(null)
        } else {
          setSaid(refusalPhrase(error))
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
    undoable: undoableGestureId !== null && !mutation.isPending,
    /** « Je te la mets demain midi ? » : le repas vide proposé à la première part sortie sans repas ; caché tant qu'un « Oui » est incertain. */
    offer: failure?.status === 'uncertain' ? null : (offers[0] ?? null),
    /** Un nouveau « Combien ? » : la phrase, « Annuler » et les offres du geste d'avant s'effacent. */
    forget: () => {
      setSaid(null)
      setFailure(null)
      setUndoableGestureId(null)
      setOffers([])
    },
    send: (request: GestureRequest) => start({ kind: 'gesture', write: { ...request, id: crypto.randomUUID(), dishId }, key: nouvelleCle() }),
    cancel: () => {
      if (undoableGestureId !== null) start({ kind: 'cancel', gestureId: undoableGestureId, key: nouvelleCle() })
    },
    /** « Oui » : la part se pose sur le repas proposé, à la version lue ; `said` est ce que Popote en dira. */
    place: (said: Phrase) => {
      const [offer, ...rest] = offers
      if (offer === undefined) return
      const plan = { kind: 'portion' as const, dish_id: dishId, portion_id: offer.portion_id }
      const persons = [{ person_id: offer.person_id, slot_version: offer.slot_version, plan }]
      start({ kind: 'place', change: { id: crypto.randomUUID(), day: offer.day, meal: offer.meal, persons }, said, rest, key: nouvelleCle() })
    },
    /** « Non » : la part reste libre, rien n'est écrit ; pendant un « Oui » en route, il n'y a rien à refuser. */
    decline: () => {
      if (!sending.current) settleOffers(offers.slice(1))
    },
    /** Rejoue l'écriture à l'issue inconnue, même identifiant, même clé : le serveur ne la fera pas deux fois. */
    retry: () => {
      if (failure?.status === 'uncertain') start(failure.sent)
    },
  }
}

export type DishGestureState = ReturnType<typeof useDishGesture>
