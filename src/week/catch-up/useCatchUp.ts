import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi, ErreurReseau } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import {
  answerCatchUp,
  catchUpOptions,
  CatchUpRefused,
  skipDay,
  unskipDay,
  type CatchUpAnswer,
  type CatchUpCard,
  type IneligibleReason,
  type MealOffer,
  type PartFate,
} from '../../api/ressources/catch-up'
import { daysKey } from '../../api/ressources/day'
import { fridgeKey } from '../../api/ressources/fridge'
import { reviewsKey } from '../../api/ressources/review'
import { changeMeal, MealRefused, type MealChange } from '../../api/ressources/meals'
import { todayOptions } from '../../api/ressources/today'
import { weekOptions, type Week } from '../../api/ressources/week'
import { reessaie } from '../../api/reprises'
import { useEnLigne } from '../../etats/reseau'
import type { Phrase } from '../../textes/budget'
import { week as texts } from '../../textes/week'
import { formatWeekdayIn } from '../days'
import { momentIn, refusalPhrase, touchedByChange } from '../meal/phrases'

type Dish = NonNullable<CatchUpCard['dish']>

/** Le repas que rattrape « Noter ce repas » du détail d'un jour : ses cartes seules se montrent. */
export type CatchUpMeal = Pick<CatchUpCard, 'day' | 'meal'>

/**
 * Où en est la carte montrée : sa question ; le récapitulatif de « Rien », avec le devenir choisi pour la part et celui que le serveur
 * vient de refuser ; « Autre chose », dit à Popote (`saying`) ; ou, la réponse notée, la part reposée que Popote propose de remettre.
 */
export type CatchUpStep =
  | { kind: 'question' }
  | { kind: 'nothing'; fate: PartFate | null; refused: { fate: PartFate; reason: IneligibleReason } | null }
  | { kind: 'saying' }
  | { kind: 'offer'; offer: MealOffer; dish: Dish }

/** Une écriture du rattrapage. Son identifiant et sa clé naissent au toucher et se gardent d'un essai à l'autre. */
type CatchUpWrite =
  | { kind: 'answer'; card: CatchUpCard; answer: CatchUpAnswer; key: CleIdempotence }
  | { kind: 'offer'; change: MealChange; dish: Dish; key: CleIdempotence }
  | { kind: 'skip'; day: string; key: CleIdempotence }
  | { kind: 'unskip'; day: string }

/** Une écriture pas encore notée : son issue est inconnue (à rejouer à l'identique), ou elle est refusée sans raison à dire. */
export type CatchUpFailure = { status: 'uncertain' | 'refused'; write: CatchUpWrite }

// Le serveur traite encore la même clé : l'issue n'est pas connue, et rejouer la même clé ne fera pas la réponse deux fois.
const unknownOutcome = (error: Error) => error instanceof ErreurReseau || (error instanceof ErreurApi && error.code === 'requete_en_cours')

/** Pourquoi ce devenir est éteint : une part à jeter ne se garde pas ; sinon, le serveur vient de le refuser. */
export function fateRefusal(card: CatchUpCard, step: Extract<CatchUpStep, { kind: 'nothing' }>, fate: PartFate): IneligibleReason | null {
  if (fate !== 'trash' && card.portion?.to_discard === true) return 'to_discard'
  return step.refused?.fate === fate ? step.refused.reason : null
}

/** Le prénom du membre dont on rattrape les repas ; `null` pour moi. */
export const catchUpName = (week: Week, personId: string) =>
  personId === week.me ? null : (week.people.find((person) => person.person_id === personId)?.first_name ?? texts.bubble.someone)

/**
 * Celui qui a changé ce repas avant ma réponse, d'après la semaine relue : l'autre membre. De ma main (un autre appareil), ou passé
 * au rattrapage (« Je ne sais plus » ne change pas l'auteur de la case) : personne à nommer.
 */
function changedBy(week: Week, personId: string, { day, meal }: CatchUpMeal): string | null {
  const slot = week.days
    .find((candidate) => candidate.day === day)
    ?.meals.find((candidate) => candidate.meal === meal)
    ?.slots.find((candidate) => candidate.person_id === personId)
  if (slot === undefined || slot.skipped || slot.set_by === null || slot.set_by === week.me) return null
  return week.people.find((person) => person.person_id === slot.set_by)?.first_name ?? null
}

/**
 * Rattraper les repas pas notés d'un membre du foyer (§ 5.3), une carte à la fois, de la plus ancienne à la plus récente. Chaque
 * réponse s'écrit à la version lue de la case ; notée, la carte part et la suivante vient. « Rien » sur une part prévue encore là passe
 * par son récapitulatif, qui demande ce qu'elle devient ; sans réponse, elle reste où elle est. Un seul envoi à la fois, même sous un
 * double appui. Les jours rattrapés sont avant aujourd'hui, hors de la semaine que rend l'API après l'écriture : la semaine et les
 * journées se relisent. Avec `only`, seule la carte de ce repas se montre.
 */
export function useCatchUp({ week, personId, only }: { week: Week; personId: string; only?: CatchUpMeal }) {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const options = catchUpOptions(personId, only)
  const cards = useQuery(options)
  const [step, setStep] = useState<CatchUpStep>({ kind: 'question' })
  const [said, setSaid] = useState<Phrase | null>(null)
  const [skippedDay, setSkippedDay] = useState<string | null>(null)
  const [failure, setFailure] = useState<CatchUpFailure | null>(null)
  const name = catchUpName(week, personId)
  const card = cards.data?.meals.find((candidate) => only === undefined || (candidate.day === only.day && candidate.meal === only.meal)) ?? null

  const keepCards = (keep: (card: CatchUpCard) => boolean) =>
    queryClient.setQueryData(options.queryKey, (read) => read && { meals: read.meals.filter(keep) })
  const rereadCards = () => queryClient.invalidateQueries({ queryKey: options.queryKey })
  const rereadWeek = async () => {
    await queryClient.invalidateQueries({ queryKey: weekOptions.queryKey })
    await queryClient.invalidateQueries({ queryKey: todayOptions.queryKey })
    await queryClient.invalidateQueries({ queryKey: daysKey })
    await queryClient.invalidateQueries({ queryKey: reviewsKey })
    // Une part mangée, jetée ou remise quitte le frigo, ou y change de coin.
    await queryClient.invalidateQueries({ queryKey: fridgeKey })
  }

  const settle = (phrase: Phrase | null, next: CatchUpStep = { kind: 'question' }) => {
    setFailure(null)
    setSaid(phrase)
    setStep(next)
  }

  const answered = (write: Extract<CatchUpWrite, { kind: 'answer' }>, dayComplete: boolean, offer: MealOffer | null) => {
    const { card: noted } = write
    setSkippedDay(null)
    keepCards((other) => other.day !== noted.day || other.meal !== noted.meal)
    const complete = dayComplete ? texts.catchUp.complete(formatWeekdayIn(week.today, noted.day)) : null
    settle(complete, offer === null || noted.dish === null ? undefined : { kind: 'offer', offer, dish: noted.dish })
  }

  const skipped = async (write: Extract<CatchUpWrite, { kind: 'skip' | 'unskip' }>) => {
    if (write.kind === 'skip') {
      setSkippedDay(write.day)
      keepCards((other) => other.day !== write.day)
    } else {
      setSkippedDay(null)
      await rereadCards()
    }
    settle(null)
  }

  const refused = async (write: CatchUpWrite, error: Error) => {
    if (write.kind === 'offer' && error instanceof MealRefused) {
      const context = { today: week.today, me: week.me, people: week.people, dishNames: new Map([[write.dish.dish_id, write.dish.short_name]]) }
      settle(refusalPhrase(error, touchedByChange(write.change), context))
    } else if (write.kind === 'answer' && error instanceof CatchUpRefused) {
      const fate = write.answer.part_fate
      if (error.refusal === 'part_non_eligible' && fate != null) {
        settle(null, { kind: 'nothing', fate: null, refused: { fate, reason: error.reasons[0] ?? 'still_notable' } })
      } else if (error.refusal === 'plus_de_part' && write.card.dish !== null) {
        settle(texts.catchUp.noneLeft(write.card.dish.short_name))
      } else if (error.refusal === 'cible_impossible') {
        settle(texts.meal.impossible)
        await rereadCards()
      } else {
        // La case a changé ou le repas est déjà noté. La semaine que rend le refus s'arrête à aujourd'hui, avant le repas rattrapé :
        // la semaine et les cartes relues disent qui l'a changé, et s'il reste à noter.
        const { day, meal } = write.card
        await rereadCards()
        await rereadWeek()
        const stillToNote = queryClient.getQueryData(options.queryKey)?.meals.some((other) => other.day === day && other.meal === meal) ?? false
        const author = changedBy(queryClient.getQueryData(weekOptions.queryKey) ?? week, personId, write.card)
        settle(texts.catchUp.changed(momentIn(week.today, day, meal), author, stillToNote))
        return
      }
    } else {
      setFailure({ status: 'refused', write })
      return
    }
    await rereadWeek()
  }

  const mutation = useMutation({
    retry: reessaie,
    mutationFn: async (write: CatchUpWrite) => {
      if (write.kind === 'answer') {
        const { day_complete, release_offer } = await answerCatchUp(write.answer, write.key)
        return { dayComplete: day_complete, offer: release_offer }
      }
      if (write.kind === 'offer') await changeMeal(write.change, write.key)
      else if (write.kind === 'skip') await skipDay(write.day, write.key)
      else await unskipDay(write.day)
      return null
    },
    onSuccess: async (result, write) => {
      if (write.kind === 'answer' && result !== null) answered(write, result.dayComplete, result.offer)
      else if (write.kind === 'skip' || write.kind === 'unskip') await skipped(write)
      else if (write.kind === 'offer') settle(texts.meal.moved(write.dish.short_name, momentIn(week.today, write.change.day, write.change.meal), null))
      await rereadWeek()
    },
    onError: async (error, write) => {
      if (unknownOutcome(error)) setFailure({ status: 'uncertain', write })
      else await refused(write, error)
    },
  })

  // L'état de la mutation ne se rend qu'après coup : deux appuis dans la même tâche (un double appui) le verraient libre tous les deux.
  const sending = useRef(false)
  const start = (write: CatchUpWrite) => {
    if (sending.current) return
    sending.current = true
    setFailure(null)
    mutation.mutate(write, { onSettled: () => void (sending.current = false) })
  }

  const answer = (kind: CatchUpAnswer['answer'], partFate?: PartFate | null) => {
    if (card === null) return
    const body = { id: crypto.randomUUID(), person_id: personId, day: card.day, meal: card.meal, slot_version: card.slot_version, answer: kind }
    start({ kind: 'answer', card, answer: partFate === undefined ? body : { ...body, part_fate: partFate }, key: nouvelleCle() })
  }

  return {
    cards,
    card,
    step,
    /** Ce que Popote dit de la dernière écriture : `null`, rien. */
    said,
    /** Le jour que je viens de ne pas noter, tant qu'on peut revenir dessus. */
    skippedDay,
    failure,
    /** Les repas d'un autre membre se disent avec son prénom ; `null` pour moi. */
    name,
    /** « Je ne note pas ce jour » se dit pour soi seulement. */
    me: personId === week.me,
    /** Hors ligne, l'écriture attend le réseau : seule l'absence de réseau fait dire « En attente. ». */
    pending: mutation.isPaused && !online,
    busy: mutation.isPending,
    eaten: () => answer('eaten_planned'),
    forgot: () => answer('skip'),
    /** « Rien » : une part prévue encore là passe par le récapitulatif, qui demande ce qu'elle devient ; sinon, c'est noté. */
    nothing: () => {
      if (card?.portion?.still_there === true) settle(null, { kind: 'nothing', fate: null, refused: null })
      else answer('nothing')
    },
    /** Choisir un devenir, ou le reprendre : sans devenir, la part reste où elle est. */
    chooseFate: (fate: PartFate) => {
      if (step.kind === 'nothing') setStep({ ...step, fate: step.fate === fate ? null : fate })
    },
    /** « Noter » le récapitulatif de « Rien ». */
    noteNothing: () => {
      if (step.kind === 'nothing') answer('nothing', step.fate)
    },
    /**
     * « Autre chose », « Je le dis » : la saisie d'« Aujourd'hui », visée sur ce repas et ce membre du foyer ; son récapitulatif note
     * le repas, et la part prévue attend sa réponse.
     */
    otherThing: () => settle(null, { kind: 'saying' }),
    /** La saisie fermée : ce qu'elle a pu noter sort des cartes, de la semaine et des journées. */
    saidIt: async () => {
      settle(null)
      await rereadCards()
      await rereadWeek()
    },
    back: () => settle(null),
    /** « Oui » : la part reposée va au repas vide que le serveur a trouvé, à la version lue de sa case. */
    acceptOffer: () => {
      if (step.kind !== 'offer') return
      const { offer, dish } = step
      const plan = { kind: 'portion' as const, dish_id: dish.dish_id, portion_id: offer.portion_id }
      const change = { id: crypto.randomUUID(), day: offer.day, meal: offer.meal, persons: [{ person_id: offer.person_id, slot_version: offer.slot_version, plan }] }
      start({ kind: 'offer', change, dish, key: nouvelleCle() })
    },
    declineOffer: () => settle(null),
    skipDay: () => {
      if (card !== null) start({ kind: 'skip', day: card.day, key: nouvelleCle() })
    },
    unskipDay: () => {
      if (skippedDay !== null) start({ kind: 'unskip', day: skippedDay })
    },
    /** Rejoue l'écriture à l'issue inconnue, même identifiant, même clé : le serveur ne la fera pas deux fois. */
    retry: (failed: CatchUpFailure) => start(failed.write),
  }
}

export type CatchUpState = ReturnType<typeof useCatchUp>
