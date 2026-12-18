import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { foyerOptions, type MembreDuFoyer } from '../api/ressources/foyer'
import { optionsEcriture } from '../api/reprises'
import {
  MealConflict,
  postCancellation,
  postMealEntry,
  todayOptions,
  withPatch,
  type MealEntryCancelled,
  type MealEntryNoted,
  type MealPatch,
  type MealRow,
  type NewMealEntry,
  type StockDishChoice,
  type Today,
} from '../api/ressources/today'
import { isUncertain } from './uncertain'

type ShownEntry = NonNullable<MealRow['last_entry']>

/**
 * Une écriture de la ligne : la note du plat prévu, d'un dessert ajouté au repas ou d'un autre plat du stock, ou l'annulation de la
 * saisie que la ligne montrait, au jour et au repas d'alors.
 */
type Attempt =
  | { write: 'note'; what: 'meal' | 'dessert' | 'other'; entry: NewMealEntry; cle: CleIdempotence }
  | { write: 'cancellation'; entry: ShownEntry; day: string; meal: Today['meal']; cle: CleIdempotence }

/**
 * Où en est l'écriture (spec, § 5 et § 5.2) : `sending` (le bouton « … »), `pending` (hors ligne, l'écriture attend le réseau),
 * `checking` (sans réponse après les reprises, P1 relue), `uncertain` (P1 ne montre pas la note), `unverified` (P1 ne répond pas
 * non plus), `refused` (le serveur a refusé la note), `noted`, `cancelled`, `not-cancelled` (l'annulation a échoué, ou P1 ne peut
 * pas dire qu'elle a abouti), `conflict` (le serveur a refusé sur un état qu'il rend à jour).
 */
export type EatenStep =
  | { name: 'sending' | 'checking' | 'uncertain' | 'unverified' | 'refused' | 'noted' | 'not-cancelled' }
  /**
   * `lostMeals` : les repas où les parts rendues étaient prévues et qu'elles ne retrouvent pas ; inconnus quand seule P1 relue a pu le
   * dire. `members` : le foyer, pour dire à qui étaient ceux pris entre-temps ; vide s'il n'y en a pas ou s'il n'a pas pu se lire.
   */
  | { name: 'cancelled'; lostMeals: MealEntryCancelled['lost_meals']; members: readonly MembreDuFoyer[] }
  | { name: 'pending'; write: Attempt['write'] }
  | { name: 'conflict'; code: string; taker: string | null }

/** `since` : l'instant de l'appui, pour savoir qui de la ligne ou de la chose à faire a parlé en dernier dans la bulle. */
type Outcome = { attempt: Attempt; step: Exclude<EatenStep, { name: 'pending' }>; since: number }

const targetOf = (attempt: Attempt) => (attempt.write === 'note' ? attempt.entry : attempt)

const MEAL_ENTRY = ['meal-entry']

function write(attempt: Attempt): Promise<MealEntryNoted | MealEntryCancelled> {
  return attempt.write === 'note'
    ? postMealEntry(attempt.entry, attempt.cle)
    : postCancellation(attempt.entry.id, { entry_version: attempt.entry.version }, attempt.cle)
}

export type Eaten = ReturnType<typeof useEaten>

/**
 * « Mangé » sur le plat prévu du repas affiché, et « Annuler » sur la saisie que la ligne montre. Une saisie et sa clé naissent à
 * l'appui et restent en mémoire de l'écran, jamais dans le stockage du navigateur : « Réessayer » les rejoue telles quelles,
 * « Vérifier » ne relit que P1. Hors conflit, un résultat ne se montre que tant que P1 affiche le jour et le repas qu'il visait.
 */
export function useEaten(state: Today | undefined) {
  const queryClient = useQueryClient()
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  // L'état React arrive au rendu suivant : deux appuis dans la même image passeraient tous deux sans cette garde.
  const busy = useRef(false)

  const merge = (patch: MealPatch) => {
    queryClient.setQueryData(todayOptions.queryKey, (current) => current && withPatch(current, patch))
    // Le morceau rendu est celui du repas courant du serveur, sans son jour ni son repas : P1 relue les remet d'accord à la bascule
    // de 15 h.
    void queryClient.invalidateQueries({ queryKey: todayOptions.queryKey })
  }
  const mutation = useMutation({
    ...optionsEcriture(write),
    mutationKey: MEAL_ENTRY,
    // Ici, et non au rappel de `mutate` : une réponse arrivée après le départ de l'écran met P1 à jour quand même.
    onSuccess: ({ patch }) => merge(patch),
    onError: (error) => {
      if (error instanceof MealConflict) merge(error.today)
    },
  })

  const start = (attempt: Attempt, step: Outcome['step']) => {
    busy.current = true
    setOutcome({ attempt, step, since: performance.now() })
  }
  const settle = (attempt: Attempt, step: Outcome['step']) => {
    if (step.name !== 'checking') busy.current = false
    setOutcome((current) => current && { ...current, attempt, step })
  }

  const check = (attempt: Attempt) => {
    settle(attempt, { name: 'checking' })
    const note = attempt.write === 'note'
    // Toujours une vraie relecture, quelle que soit la fraîcheur que P1 se donne ailleurs.
    queryClient.fetchQuery({ ...todayOptions, staleTime: 0 }).then(
      (fresh) => {
        const shown = fresh.meal_row.last_entry?.id === attempt.entry.id
        if (note) settle(attempt, { name: shown ? 'noted' : 'uncertain' })
        else settle(attempt, shown ? { name: 'not-cancelled' } : { name: 'cancelled', lostMeals: [], members: [] })
      },
      () => settle(attempt, { name: note ? 'unverified' : 'not-cancelled' }),
    )
  }

  const send = (attempt: Attempt) => {
    start(attempt, { name: 'sending' })
    const note = attempt.write === 'note'
    mutation.mutate(attempt, {
      onSuccess: (result) => {
        if (!('restored_planned' in result)) return settle(attempt, { name: 'noted' })
        const lostMeals = result.lost_meals
        if (!lostMeals.some(({ reason }) => reason === 'taken')) return settle(attempt, { name: 'cancelled', lostMeals, members: [] })
        // Sans le foyer, la bulle dit ces repas sans prénom : elle n'attend pas de reprise pour ça.
        queryClient.ensureQueryData({ ...foyerOptions, retry: false }).then(
          ({ members }) => settle(attempt, { name: 'cancelled', lostMeals, members }),
          () => settle(attempt, { name: 'cancelled', lostMeals, members: [] }),
        )
      },
      onError: (error) => {
        if (error instanceof MealConflict) {
          // La dernière part prise par l'autre membre ne se dit qu'à qui voulait manger le plat prévu.
          const taker = attempt.write === 'note' && attempt.what === 'meal' ? (error.today.meal_row.other_ate_planned?.first_name ?? null) : null
          settle(attempt, { name: 'conflict', code: error.code, taker })
        } else if (isUncertain(error)) check(attempt)
        else settle(attempt, { name: note ? 'refused' : 'not-cancelled' })
      },
    })
  }

  // Un conflit parle de l'état que le serveur vient de rendre, quitte à ce que le repas ait changé : il reste jusqu'à « Fermer » ou
  // au prochain appui.
  const target = outcome && targetOf(outcome.attempt)
  const aimed = target !== null && state !== undefined && target.day === state.day && target.meal === state.meal
  const current = outcome?.step.name === 'conflict' || aimed ? outcome : null
  const step: EatenStep | null =
    current?.step.name === 'sending' && mutation.isPaused ? { name: 'pending', write: current.attempt.write } : (current?.step ?? null)
  const shownNote = current?.attempt.write === 'note' ? current.attempt : null

  return {
    step,
    since: current?.since ?? null,
    /** L'écriture montrée note un dessert : ni tampon ni fête, et sa propre bulle. */
    dessert: shownNote?.what === 'dessert',
    /** L'écriture montrée note un autre plat que le prévu : sa propre bulle. */
    other: shownNote?.what === 'other',
    /** Une écriture est partie, ou attend le réseau : une autre attendra. */
    busy: step !== null && ['sending', 'pending', 'checking'].includes(step.name),
    eat() {
      const portion = state?.meal_row.dish?.portion_id
      if (busy.current || state === undefined || state.meal_row.state !== 'planned' || portion == null) return
      const entry: NewMealEntry = { id: crypto.randomUUID(), day: state.day, meal: state.meal, items: [{ type: 'planned_dish', portion_id: portion }] }
      send({ write: 'note', what: 'meal', entry, cle: nouvelleCle() })
    },
    /** « Ajouter au dîner » : les aliments d'une habitude, ajoutés au repas affiché. Faux si une écriture est déjà en cours. */
    addDessert(habitId: string, items: NewMealEntry['items']): boolean {
      if (busy.current || state === undefined) return false
      send({ write: 'note', what: 'dessert', entry: { id: crypto.randomUUID(), day: state.day, meal: state.meal, items, habit_id: habitId }, cle: nouvelleCle() })
      return true
    },
    /**
     * « Noter » dans « Qu'as-tu mangé ? » : un plat du stock à la place du plat prévu. Sans `part_fate`, la part prévue attend sa
     * réponse, que la chose à faire demande ensuite : Popote ne choisit jamais à la place de la personne. Faux si une écriture est
     * déjà en cours.
     */
    noteOther(dish: StockDishChoice): boolean {
      if (busy.current || state === undefined) return false
      const entry: NewMealEntry = { id: crypto.randomUUID(), day: state.day, meal: state.meal, items: [{ type: 'stock_dish', dish }] }
      send({ write: 'note', what: 'other', entry, cle: nouvelleCle() })
      return true
    },
    /**
     * « Annuler » sur la saisie que la ligne montre, à la version lue, jamais « la dernière » du serveur. Chaque appui est une
     * nouvelle annulation : le serveur rend la même réponse, sans effet, pour une saisie déjà annulée.
     */
    cancelEntry() {
      const shown = state?.meal_row.last_entry
      if (busy.current || state === undefined || shown == null) return
      send({ write: 'cancellation', entry: shown, day: state.day, meal: state.meal, cle: nouvelleCle() })
    },
    /** « Réessayer » : la même saisie, la même clé. */
    retry() {
      if (current && !busy.current) send(current.attempt)
    },
    /** « Vérifier » : relit P1, n'écrit rien. */
    verify() {
      if (current && !busy.current) {
        start(current.attempt, { name: 'checking' })
        check(current.attempt)
      }
    },
    /**
     * « Annuler » sur une écriture en attente : elle quitte la file, et rien ne part au retour du réseau. Déjà repartie (le réseau
     * est revenu pendant l'appui), elle n'est plus suspendue : elle suit son cours, et la saisie notée s'annule ensuite. Vrai si elle
     * est retirée.
     */
    withdraw(): boolean {
      const cache = queryClient.getMutationCache()
      const waiting = cache.findAll({ mutationKey: MEAL_ENTRY, predicate: (queued) => queued.state.isPaused && queued.state.variables === current?.attempt })
      if (waiting.length === 0) return false
      waiting.forEach((queued) => cache.remove(queued))
      mutation.reset()
      busy.current = false
      setOutcome(null)
      return true
    },
    dismiss() {
      setOutcome(null)
    },
  }
}
