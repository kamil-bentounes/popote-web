import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi, ErreurReseau } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import { delaiDeReprise, reessaie } from '../../api/reprises'
import { budgetOptions } from '../../api/ressources/budget'
import { fetchFreshReview, postDecision, reviewOptions, type Decision, type MonthReview } from '../../api/ressources/budget-point'
import { useEnLigne } from '../../etats/reseau'

/** Un envoi du bouton du bas : la décision, la version du point lue. Sa clé le suit d'un essai à l'autre. */
interface DecisionSend {
  review: Pick<MonthReview, 'month' | 'version'>
  decision: Decision
  key: CleIdempotence
}

export interface DecisionFailure {
  status: 'checking' | 'uncertain' | 'unverified' | 'refused' | 'final'
  send: DecisionSend
}

// `412` : le point a changé depuis sa lecture (l'autre a validé, proposé, répondu) ; il est relu, rien n'est noté.
const FINAL: ReadonlySet<number> = new Set([404, 409, 412, 422])

/** Le point relu dit-il que l'envoi est passé ? Une proposition de l'autre, ou une autre réponse, ne compte pas. */
function passed(review: MonthReview, { decision }: DecisionSend): boolean {
  if (decision.leftover) {
    const leftover = review.leftover
    if (leftover?.state === 'decided') return true
    return leftover?.proposal?.author.is_me === true && leftover.proposal.choice === decision.leftover.choice
  }
  if (decision.shortfall === 'cover_from_cushion') return review.shortfall?.state === 'decided'
  if (decision.shortfall === 'pay_more') return review.shortfall?.proposal?.author.is_me === true || review.shortfall?.state === 'decided'
  return review.state === 'done'
}

/**
 * Le bouton du bas du point (spec du monde Budget, § 10) : il valide le point et, s'il y a un reste ou un manque, porte la réponse.
 * Rien n'est montré avant l'API : le point qu'elle rend remplace celui de l'écran, puis l'état du budget est relu (ses virements ne
 * changent qu'avec l'accord de l'autre, et c'est l'API qui le dit).
 */
export function useDecision(onDone: (review: MonthReview) => void) {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const [failure, setFailure] = useState<DecisionFailure | null>(null)
  const sending = useRef(false)

  const rereadBudget = () => queryClient.fetchQuery({ ...budgetOptions, staleTime: 0 }).catch(() => undefined)

  const check = async (send: DecisionSend) => {
    setFailure({ status: 'checking', send })
    try {
      const review = await fetchFreshReview(queryClient)
      if (passed(review, send)) {
        setFailure(null)
        void rereadBudget()
        onDone(review)
      } else setFailure({ status: 'uncertain', send })
    } catch {
      setFailure({ status: 'unverified', send })
    }
  }

  const mutation = useMutation<MonthReview, Error, DecisionSend>({
    scope: { id: 'budget-point-decision' },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: (send) => postDecision(send.review, send.decision, send.key),
    onSuccess: (review) => {
      setFailure(null)
      queryClient.setQueryData(reviewOptions.queryKey, review)
      void rereadBudget()
      onDone(review)
    },
    onError: async (error, send) => {
      if (error instanceof ErreurReseau) return check(send)
      const final = error instanceof ErreurApi && FINAL.has(error.status)
      setFailure({ status: final ? 'final' : 'refused', send })
      if (final) await fetchFreshReview(queryClient).catch(() => undefined)
    },
    onSettled: () => {
      sending.current = false
    },
  })

  const start = (send: DecisionSend) => {
    if (sending.current) return
    sending.current = true
    setFailure(null)
    mutation.mutate(send)
  }

  return {
    decide: (review: MonthReview, decision: Decision) => start({ review: { month: review.month, version: review.version }, decision, key: nouvelleCle() }),
    failure,
    busy: mutation.isPending || failure?.status === 'checking',
    pending: mutation.isPaused && !online,
    retry: () => failure && start(failure.send),
    verify: () => failure && void check(failure.send),
  }
}
