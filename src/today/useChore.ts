import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { optionsEcriture } from '../api/reprises'
import {
  ChoreConflict,
  isResolvable,
  postChoreCancellation,
  postChoreResolution,
  todayOptions,
  withChorePatch,
  type Chore,
  type ChorePatch,
  type ChoreResolved,
  type DiscardCancelled,
  type ResolvableChore,
} from '../api/ressources/today'
import { isUncertain } from './uncertain'

/** Une écriture de la bulle : la chose que P1 montrait, réglée ; ou le « Jeté » qui vient d'être fait, annulé. */
type Attempt = { write: 'resolve'; chore: ResolvableChore; cle: CleIdempotence } | { write: 'undo'; chore: ResolvableChore; resolutionId: string; cle: CleIdempotence }

/**
 * Où en est l'écriture (spec, § 4.2) : `sending` (le bouton « … »), `pending` (hors ligne, l'écriture attend le réseau), `checking`
 * (sans réponse après les reprises, P1 relue), `uncertain` (P1 montre encore la chose), `unverified` (P1 ne répond pas non plus),
 * `refused` (le serveur a refusé ; pour une annulation, aussi quand P1 ne peut pas dire qu'elle a abouti), `resolved` (avec de quoi
 * l'annuler après un « Jeté »), `undone`, `too-late` (le « Jeté » ne s'annule plus).
 */
export type ChoreStep =
  | { name: 'sending' | 'pending' | 'checking' | 'uncertain' | 'unverified' | 'refused' | 'undone' | 'too-late' }
  | { name: 'resolved'; count: number; resolutionId: string | null }

/** `step` nul : l'écriture est finie, la bulle revient à P1 ; `since` dit encore quand on a touché la bulle pour la dernière fois. */
type Outcome = { attempt: Attempt; step: Exclude<ChoreStep, { name: 'pending' }> | null; since: number }

const PENDING: ChoreStep = { name: 'pending' }
const CONFIRMATION_MS = 2300
const UNDO_MS = 6000
const CHORE = ['chore']

/** Combien de temps la bulle garde ce qu'elle dit avant de revenir à P1 ; nul : jusqu'au prochain geste. */
function lifetime(step: Outcome['step']): number | null {
  switch (step?.name) {
    case 'resolved':
      return step.resolutionId === null ? CONFIRMATION_MS : UNDO_MS
    case 'undone':
    case 'too-late':
      return CONFIRMATION_MS
    default:
      return null
  }
}

/** La même chose : même sorte, et au moins une part en commun (l'autre membre a pu en régler une partie). */
const sameChore = (shown: Chore | null, chore: ResolvableChore) =>
  shown !== null && isResolvable(shown) && shown.kind === chore.kind && shown.portion_ids.some((id) => chore.portion_ids.includes(id))

function write(attempt: Attempt): Promise<ChoreResolved | DiscardCancelled> {
  return attempt.write === 'resolve'
    ? postChoreResolution({ kind: attempt.chore.kind, portion_ids: attempt.chore.portion_ids, confirmed_not_eaten: false }, attempt.cle)
    : postChoreCancellation(attempt.resolutionId, attempt.cle)
}

/**
 * Un délai de `ms` pour chaque `key`, qui ne court pas tant que `held` et reprend où il en était. La minuterie n'avance que pendant
 * que le délai court : le temps retenu est décompté à chaque arrêt.
 */
function usePausableDelay<Key>(key: Key | null, ms: number, held: boolean, onEnd: (key: Key) => void) {
  const delay = useRef<{ key: Key | null; left: number }>({ key: null, left: ms })
  useEffect(() => {
    if (key === null || held) return
    if (delay.current.key !== key) delay.current = { key, left: ms }
    const running = delay.current
    const started = Date.now()
    const timer = setTimeout(() => onEnd(key), running.left)
    return () => {
      clearTimeout(timer)
      running.left -= Date.now() - started
    }
  }, [key, ms, held, onEnd])
}

/**
 * La chose à faire de la bulle : son bouton (« Jeté », « Je les sors ») et l'« Annuler » d'un « Jeté ». Une écriture et sa clé
 * naissent à l'appui et restent en mémoire de l'écran, jamais dans le stockage du navigateur : « Réessayer » les rejoue telles quelles,
 * « Vérifier » ne relit que P1. La confirmation dure 2,3 s ; celle d'un « Jeté » dure 6 s, le temps de son « Annuler », qui ne court
 * pas tant que l'écran le retient (`hold`).
 */
export function useChore() {
  const queryClient = useQueryClient()
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [held, hold] = useState(false)
  // L'état React arrive au rendu suivant : deux appuis dans la même image passeraient tous deux sans cette garde.
  const busy = useRef(false)

  const merge = (patch: ChorePatch) => {
    queryClient.setQueryData(todayOptions.queryKey, (current) => current && withChorePatch(current, patch))
    // Une relecture de P1 partie avant la réponse rendrait la chose d'avant : elle est relancée.
    void queryClient.invalidateQueries({ queryKey: todayOptions.queryKey })
  }
  const mutation = useMutation({
    ...optionsEcriture(write),
    mutationKey: CHORE,
    // Ici, et non au rappel de `mutate` : une réponse arrivée après le départ de l'écran met P1 à jour quand même.
    onSuccess: ({ patch }) => merge(patch),
    onError: (error) => {
      if (error instanceof ChoreConflict) merge(error.today)
    },
  })

  const start = (attempt: Attempt, step: Exclude<Outcome['step'], null>) => {
    busy.current = true
    setOutcome({ attempt, step, since: performance.now() })
  }
  const settle = (attempt: Attempt, step: Outcome['step']) => {
    if (step?.name !== 'checking') busy.current = false
    setOutcome((current) => (current?.attempt === attempt ? { ...current, step } : current))
  }

  /** Relit P1 pour savoir si l'écriture sans réponse a abouti ; l'écran dit « Je vérifie… » pendant ce temps. */
  const reread = (attempt: Attempt) => {
    const resolving = attempt.write === 'resolve'
    // Toujours une vraie relecture, quelle que soit la fraîcheur que P1 se donne ailleurs.
    queryClient.fetchQuery({ ...todayOptions, staleTime: 0 }).then(
      (fresh) => {
        const shown = sameChore(fresh.chore, attempt.chore)
        // Réglée sans réponse, la chose n'a pas d'identifiant de règlement : rien à annuler.
        if (resolving) settle(attempt, shown ? { name: 'uncertain' } : { name: 'resolved', count: attempt.chore.portion_ids.length, resolutionId: null })
        else settle(attempt, { name: shown ? 'undone' : 'refused' })
      },
      () => settle(attempt, { name: resolving ? 'unverified' : 'refused' }),
    )
  }

  const send = (attempt: Attempt) => {
    start(attempt, { name: 'sending' })
    mutation.mutate(attempt, {
      onSuccess: (result) => {
        if (!('resolved' in result)) settle(attempt, { name: 'undone' })
        // Déjà réglée, par l'autre membre par exemple : rien à confirmer, la bulle passe à la suivante.
        else if (result.resolved === 0) settle(attempt, null)
        else {
          // P2 rend de quoi annuler une sortie aussi, mais l'accueil n'offre l'« Annuler » qu'à un « Jeté » (§ 4.2).
          const resolutionId = attempt.chore.kind === 'discard' ? result.resolution_id : null
          settle(attempt, { name: 'resolved', count: result.resolved, resolutionId })
        }
      },
      onError: (error) => {
        if (error instanceof ChoreConflict) settle(attempt, { name: 'too-late' })
        else if (isUncertain(error)) {
          settle(attempt, { name: 'checking' })
          reread(attempt)
        } else settle(attempt, { name: 'refused' })
      },
    })
  }

  const end = useCallback((ended: Outcome) => setOutcome((current) => (current === ended ? { ...ended, step: null } : current)), [])
  const duration = lifetime(outcome?.step ?? null)
  const undoable = outcome?.step?.name === 'resolved' && outcome.step.resolutionId !== null
  usePausableDelay(duration === null ? null : outcome, duration ?? 0, held && undoable, end)

  const step: ChoreStep | null = outcome?.step?.name === 'sending' && mutation.isPaused ? PENDING : (outcome?.step ?? null)
  return {
    step,
    /** La chose dont parle l'écriture, telle que P1 la montrait à l'appui. */
    chore: outcome?.attempt.chore ?? null,
    write: outcome?.attempt.write ?? null,
    since: outcome?.since ?? null,
    hold,
    resolve(chore: ResolvableChore) {
      if (!busy.current) send({ write: 'resolve', chore, cle: nouvelleCle() })
    },
    /** « Annuler » pendant les 6 s d'un « Jeté » : une nouvelle écriture, avec sa clé. */
    undo() {
      const shown = outcome?.step
      if (busy.current || outcome === null || shown?.name !== 'resolved' || shown.resolutionId === null) return
      send({ write: 'undo', chore: outcome.attempt.chore, resolutionId: shown.resolutionId, cle: nouvelleCle() })
    },
    /** « Réessayer », et « Annuler » après une annulation refusée : la même écriture, la même clé. */
    retry() {
      if (outcome !== null && !busy.current) send(outcome.attempt)
    },
    /** « Vérifier » : relit P1, n'écrit rien. */
    verify() {
      if (outcome !== null && !busy.current) {
        start(outcome.attempt, { name: 'checking' })
        reread(outcome.attempt)
      }
    },
    /**
     * « Annuler » sur une écriture en attente : elle quitte la file, et rien ne part au retour du réseau. Déjà repartie (le réseau est
     * revenu pendant l'appui), elle n'est plus suspendue : elle suit son cours.
     */
    withdraw() {
      const cache = queryClient.getMutationCache()
      const waiting = cache.findAll({ mutationKey: CHORE, predicate: (queued) => queued.state.isPaused && queued.state.variables === outcome?.attempt })
      if (outcome === null || waiting.length === 0) return
      waiting.forEach((queued) => cache.remove(queued))
      mutation.reset()
      busy.current = false
      setOutcome({ ...outcome, step: null })
    },
  }
}
