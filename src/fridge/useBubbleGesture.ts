import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { ErreurApi, ErreurReseau } from '../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import type { MealOffer } from '../api/ressources/catch-up'
import { answerPortionFate, GestureRefused, type PortionFateAnswer } from '../api/ressources/dish'
import { fridgeKey } from '../api/ressources/fridge'
import { changeMeal, MealRefused, type MealChange } from '../api/ressources/meals'
import { ChoreConflict, postChoreCancellation, postChoreResolution, todayOptions } from '../api/ressources/today'
import { weekOptions } from '../api/ressources/week'
import { reessaie } from '../api/reprises'
import { useEnLigne } from '../etats/reseau'
import type { Phrase } from '../textes/budget'
import { fridge } from '../textes/fridge'
import { today } from '../textes/today'
import { UNDO_DELAY_MS } from './dish/useDishGesture'
import { ineligibleText } from './phrases'

const CONFIRMATION_MS = 2_300

/** Le plat dont parle la bulle : son identifiant pour l'écriture, son nom court pour la phrase. */
export type BubbleDish = { id: string; shortName: string }

/**
 * Une écriture de la bulle (§ 8), avec ce qu'il faut pour dire ce qu'elle a fait. `take_out` porte le repas pour lequel les parts
 * sortent (« demain midi ») ; `plan`, la phrase qui dit le repas prévu.
 */
export type BubbleWrite =
  | { kind: 'discard'; portionIds: readonly string[]; notEaten: boolean }
  | { kind: 'take_out'; portionIds: readonly string[]; when: string }
  | { kind: 'cancel'; resolutionId: string }
  | { kind: 'fate'; portionId: string; answer: PortionFateAnswer; dish: BubbleDish }
  | { kind: 'plan'; change: MealChange; said: Phrase }

/** Son identifiant (dans `write`) et sa clé naissent au toucher et se gardent d'un essai à l'autre. */
type Sent = { write: BubbleWrite; key: CleIdempotence }

/** L'« Annuler » d'un « Jeté » ou d'une sortie : le règlement à défaire, et ce que le bouton dit retirer. */
type Undo = { resolutionId: string; label: string }

/** « Je te la mets demain midi ? » : le repas vide où remettre la part reposée au frigo. */
export type BubbleOffer = { offer: MealOffer; dish: BubbleDish }

type Said = { phrase: Phrase; undo: Undo | null }
type Done = { said: Said | null; offer: BubbleOffer | null }

const saying = (phrase: Phrase): Done => ({ said: { phrase, undo: null }, offer: null })

function fatePhrase(fate: PortionFateAnswer['fate'], dish: BubbleDish): Phrase {
  switch (fate) {
    case 'fridge':
      return fridge.bubble.staysInFridge(dish.shortName)
    case 'freezer':
      return fridge.gestures.done.freeze(1, null)
    case 'trash':
      return fridge.gestures.done.discard()
  }
}

async function perform({ write, key }: Sent): Promise<Done> {
  switch (write.kind) {
    case 'discard':
    case 'take_out': {
      const discarding = write.kind === 'discard'
      const resolution = { kind: write.kind, portion_ids: [...write.portionIds], confirmed_not_eaten: discarding && write.notEaten }
      const { resolved, resolution_id, patch } = await postChoreResolution(resolution, key)
      // Déjà réglée, par l'autre membre par exemple : rien à dire, la bulle passe à la suite.
      if (resolved === 0) return { said: null, offer: null }
      const phrase = discarding ? today.chore.discarded(patch.worlds.fridge.to_discard) : today.chore.takenOut(resolved, write.when)
      const label = discarding ? today.chore.undoDiscard : today.chore.undoTakeOut
      return { said: { phrase, undo: resolution_id === null ? null : { resolutionId: resolution_id, label } }, offer: null }
    }
    case 'cancel':
      await postChoreCancellation(write.resolutionId, key)
      return saying(today.chore.undone)
    case 'fate': {
      const { offer } = await answerPortionFate(write.portionId, write.answer, key)
      return offer === null ? saying(fatePhrase(write.answer.fate, write.dish)) : { said: null, offer: { offer, dish: write.dish } }
    }
    case 'plan':
      await changeMeal(write.change, key)
      return saying(write.said)
  }
}

// Le serveur traite encore la même clé : l'issue n'est pas connue, et rejouer la même clé ne fera pas l'écriture deux fois.
const unknownOutcome = (error: Error) => error instanceof ErreurReseau || (error instanceof ErreurApi && error.code === 'requete_en_cours')

/** Ce que Popote dit d'un refus, et s'il faut relire ce qui a changé. */
function refusal(error: Error): { phrase: Phrase; changed: boolean } {
  if (error instanceof ChoreConflict) return { phrase: today.chore.tooLate, changed: true }
  if (error instanceof GestureRefused && error.refusal === 'part_non_eligible') {
    return { phrase: { strong: ineligibleText(error.reasons[0]) }, changed: true }
  }
  // Un `404` : la part est partie entre la lecture et l'appui, ou n'est pas de ce foyer.
  if (error instanceof GestureRefused || error instanceof MealRefused || (error instanceof ErreurApi && error.status === 404)) {
    return { phrase: fridge.bubble.changed, changed: true }
  }
  return { phrase: { strong: fridge.gestures.write.refused }, changed: false }
}

/**
 * Les boutons de la bulle du frigo (§ 8) : jeter, sortir, répondre « Non » à « Tu l'as mangée ? » et à « Et ta part ? », prévoir la
 * part du jour. Fait, le frigo, l'accueil, la semaine et le rattrapage sont à relire, et Popote dit ce qui est fait 2,3 s, ou 6 s quand
 * « Annuler » s'offre, puis la bulle revient à ce que dit le frigo. Refusé, rien n'est écrit et Popote le dit. Sans réponse, « Réessayer »
 * rejoue la même écriture. Un seul envoi à la fois, même sous un double appui. `land` porte le focus sur la bulle, qui dit la suite.
 */
export function useBubbleGesture(land: () => void) {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const [said, setSaid] = useState<Said | null>(null)
  const [offer, setOffer] = useState<BubbleOffer | null>(null)
  const [uncertain, setUncertain] = useState<Sent | null>(null)
  // L'instant du dernier appui : l'accueil donne la parole à ce qu'on a touché en dernier (§ 4.2).
  const [since, setSince] = useState<number | null>(null)

  useEffect(() => {
    if (said === null) return
    const timer = setTimeout(() => setSaid(null), said.undo === null ? CONFIRMATION_MS : UNDO_DELAY_MS)
    return () => clearTimeout(timer)
  }, [said])

  const reread = () => {
    for (const queryKey of [fridgeKey, todayOptions.queryKey, weekOptions.queryKey, ['catch-up'], ['dish']]) void queryClient.invalidateQueries({ queryKey })
  }

  const mutation = useMutation<Done, Error, Sent>({
    retry: reessaie,
    mutationFn: perform,
    onSuccess: (done) => {
      setUncertain(null)
      setSaid(done.said)
      setOffer(done.offer)
      reread()
      land()
    },
    onError: (error, sent) => {
      if (unknownOutcome(error)) setUncertain(sent)
      else {
        const { phrase, changed } = refusal(error)
        setUncertain(null)
        setOffer(null)
        setSaid({ phrase, undo: null })
        if (changed) reread()
      }
      land()
    },
  })

  // L'état de la mutation ne se rend qu'après coup : deux appuis dans la même tâche (un double appui) le verraient libre tous les deux.
  const sending = useRef(false)
  const start = (sent: Sent) => {
    if (sending.current) return
    sending.current = true
    setSince(performance.now())
    mutation.mutate(sent, { onSettled: () => void (sending.current = false) })
  }

  const busy = mutation.isPending
  return {
    /** Ce que Popote dit à la place de la bulle du frigo ; nul : la bulle dit ce que montre le frigo. */
    said: said?.phrase ?? null,
    /** « Annuler » s'offre tant que le délai court et qu'aucun envoi n'est en route. */
    undo: busy ? null : (said?.undo ?? null),
    offer,
    uncertain: uncertain !== null,
    /** Hors ligne, l'écriture attend le réseau : seule l'absence de réseau fait dire « En attente. ». */
    pending: mutation.isPaused && !online,
    busy,
    since,
    send: (write: BubbleWrite) => start({ write, key: nouvelleCle() }),
    cancel: () => {
      const undo = said?.undo
      if (undo !== undefined && undo !== null) start({ write: { kind: 'cancel', resolutionId: undo.resolutionId }, key: nouvelleCle() })
    },
    /** Rejoue l'écriture à l'issue inconnue, même identifiant, même clé : le serveur ne la fera pas deux fois. */
    retry: () => {
      if (uncertain !== null) start(uncertain)
    },
    /** « Non » à « Je te la mets demain midi ? » : la part reste libre, rien n'est écrit. */
    decline: () => {
      setSince(performance.now())
      setOffer(null)
      land()
    },
  }
}

export type BubbleGesture = ReturnType<typeof useBubbleGesture>
