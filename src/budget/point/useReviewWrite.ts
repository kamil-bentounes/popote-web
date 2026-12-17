import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi, ErreurReseau } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import { delaiDeReprise, reessaie } from '../../api/reprises'
import { budgetOptions } from '../../api/ressources/budget'
import { fetchFreshLeftover, leftoverOptions, postLeftoverProposal, type CurrentLeftover, type LeftoverAnswer, type LeftoverQuestion } from '../../api/ressources/budget-leftover'
import { fetchFreshReview, postValidation, putDecision, reviewOptions, type MonthReview, type ShortfallChoice } from '../../api/ressources/budget-point'
import { useEnLigne } from '../../etats/reseau'
import { point as texts } from '../../textes/budget-point'
import { formatMonth } from '../calendar'
import { nameOf } from '../phrases'
import { isWaiting } from './phrases'

/**
 * Un envoi du bouton du bas, avec ses clés : elles le suivent d'un essai à l'autre. Valider porte la décision du manque, s'il y en
 * a une, avant la validation (deux écritures, deux clés) ; répondre au reste est une proposition à l'autre.
 */
type ReviewSend =
  | {
      kind: 'validate'
      review: Pick<MonthReview, 'month' | 'version'>
      choice: ShortfallChoice | null
      keys: { decision: CleIdempotence; validation: CleIdempotence }
    }
  | { kind: 'propose'; question: Pick<LeftoverQuestion, 'id' | 'version'>; answer: LeftoverAnswer; key: CleIdempotence }

export interface ReviewWriteFailure {
  status: 'checking' | 'uncertain' | 'unverified' | 'refused' | 'final' | 'taken'
  send: ReviewSend
  /** `taken` : qui a validé le point avant cet envoi. */
  said?: string
}

// `412` : le point ou la question a changé depuis sa lecture (l'autre a décidé, proposé, validé) ; ils sont relus, rien n'est noté.
const FINAL: ReadonlySet<number> = new Set([404, 409, 412, 422])

/** Le point validé ne laisse plus rien qui attende : ni « Verser plus » sans réponse, ni question du reste ouverte. */
const settled = (review: MonthReview, leftover: CurrentLeftover | undefined) =>
  review.state === 'done' && review.decision?.proposal_state !== 'open' && leftover !== undefined && !isWaiting(leftover.leftover)

/**
 * Le bouton du bas du point (spec du monde Budget, § 10). Rien n'est montré avant l'API : le point ou le reste qu'elle rend
 * remplace celui de l'écran, puis l'état du budget est relu (ses virements ne changent qu'avec l'accord de l'autre, et c'est l'API
 * qui le dit). `onDone` reçoit vrai quand le mois est rangé, sans rien qui attende ; faux aussi quand un autre geste l'a validé
 * avant cet envoi : rien n'est noté, il n'y a rien à fêter.
 */
export function useReviewWrite(onDone: (monthSettled: boolean) => void) {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const [failure, setFailure] = useState<ReviewWriteFailure | null>(null)
  // Deux touches avant le rendu suivant : la seconde ne part pas (une autre clé ferait un autre envoi).
  const sending = useRef(false)

  const rereadBudget = () => void queryClient.fetchQuery({ ...budgetOptions, staleTime: 0 }).catch(() => undefined)
  // Valider ouvre la question du reste, ou l'applique par la règle du foyer : c'est le reste relu qui le dit.
  const rereadLeftover = () => fetchFreshLeftover(queryClient).catch(() => undefined)

  const validated = async (review: MonthReview) => {
    queryClient.setQueryData(reviewOptions(review.month).queryKey, review)
    const leftover = await rereadLeftover()
    setFailure(null)
    rereadBudget()
    onDone(settled(review, leftover))
  }

  const proposed = (leftover: CurrentLeftover) => {
    queryClient.setQueryData(leftoverOptions.queryKey, leftover)
    setFailure(null)
    rereadBudget()
    onDone(false)
  }

  /** Un refus final peut venir d'un point validé entre-temps, par l'autre ou ailleurs : la ligne dit par qui, la bulle relue le montre. */
  const validatedMeanwhile = async (send: Extract<ReviewSend, { kind: 'validate' }>) => {
    const review = await fetchFreshReview(queryClient, send.review.month).catch(() => undefined)
    if (review?.state !== 'done' || review.validated_by === null) return false
    const month = formatMonth(review.month)
    setFailure({ status: 'taken', send, said: review.validated_by.is_me ? texts.settledByMe(month) : texts.settledBy(nameOf(review.validated_by), month) })
    rereadBudget()
    onDone(false)
    return true
  }

  /** Sans réponse de l'API : la relecture dit si l'envoi est passé. Une proposition de l'autre, entre-temps, ne compte pas. */
  const check = async (send: ReviewSend) => {
    setFailure({ status: 'checking', send })
    try {
      if (send.kind === 'validate') {
        const review = await fetchFreshReview(queryClient, send.review.month)
        if (review.state === 'done') return await validated(review)
      } else {
        const leftover = await fetchFreshLeftover(queryClient)
        const question = leftover.leftover
        if (question?.id === send.question.id && question.state === 'proposed' && question.proposer?.is_me) return proposed(leftover)
      }
      setFailure({ status: 'uncertain', send })
    } catch {
      setFailure({ status: 'unverified', send })
    }
  }

  const mutation = useMutation<{ review: MonthReview } | { leftover: CurrentLeftover }, Error, ReviewSend>({
    scope: { id: 'budget-point' },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: async (send) => {
      if (send.kind === 'propose') return { leftover: await postLeftoverProposal(send.question, send.answer, send.key) }
      // La décision rend le point à sa nouvelle version : la validation part sur celle-là.
      const decided = send.choice === null ? send.review : await putDecision(send.review, send.choice, send.keys.decision)
      return { review: await postValidation(decided, send.keys.validation) }
    },
    onSuccess: (result) => ('review' in result ? validated(result.review) : proposed(result.leftover)),
    onError: async (error, send) => {
      if (error instanceof ErreurReseau) return check(send)
      const final = error instanceof ErreurApi && FINAL.has(error.status)
      if (final && send.kind === 'validate' && (await validatedMeanwhile(send))) return
      setFailure({ status: final ? 'final' : 'refused', send })
      if (final) await queryClient.invalidateQueries({ queryKey: budgetOptions.queryKey })
    },
    onSettled: () => {
      sending.current = false
    },
  })

  const start = (send: ReviewSend) => {
    if (sending.current) return
    sending.current = true
    setFailure(null)
    mutation.mutate(send)
  }

  return {
    validate: (review: MonthReview, choice: ShortfallChoice | null) =>
      start({ kind: 'validate', review: { month: review.month, version: review.version }, choice, keys: { decision: nouvelleCle(), validation: nouvelleCle() } }),
    propose: (question: LeftoverQuestion, answer: LeftoverAnswer) =>
      start({ kind: 'propose', question: { id: question.id, version: question.version }, answer, key: nouvelleCle() }),
    failure,
    busy: mutation.isPending || failure?.status === 'checking',
    pending: mutation.isPaused && !online,
    retry: () => failure && start(failure.send),
    verify: () => failure && void check(failure.send),
  }
}
