import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi, ErreurReseau } from '../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { delaiDeReprise, reessaie } from '../api/reprises'
import { budgetOptions } from '../api/ressources/budget'
import { leftoverOptions } from '../api/ressources/budget-leftover'
import { postAnswer, reviewQueryKey } from '../api/ressources/budget-point'
import { useEnLigne } from '../etats/reseau'

/** Une réponse à une proposition : sa clé la suit d'un essai à l'autre. */
interface AnswerSend {
  proposalId: string
  answer: 'accept' | 'refuse'
  key: CleIdempotence
}

export interface AnswerFailure {
  status: 'checking' | 'uncertain' | 'unverified' | 'refused' | 'final'
  send: AnswerSend
}

// `409 proposition_close` : l'autre réponse est déjà donnée, ou le virement concerné est préparé, annoncé ou reçu.
const FINAL: ReadonlySet<number> = new Set([403, 404, 409, 422])

/**
 * « D'accord » et « Non » à une proposition de l'autre (spec du monde Budget, § 10 et § 12.1). Rien ne change à l'écran avant la
 * réponse de l'API : l'état du budget (et le point et le reste, s'ils sont ouverts) est relu, et c'est lui qui dit ce qui a changé.
 * Sans réponse, cette relecture dit si la réponse est passée : la proposition n'attend plus.
 */
export function useAnswer(onAnswered: () => void) {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const [failure, setFailure] = useState<AnswerFailure | null>(null)
  // Deux touches avant le rendu suivant : la seconde ne part pas (une autre clé ferait un autre envoi).
  const sending = useRef(false)
  // Une proposition que l'API a dite close ne reçoit plus de réponse : un appui avant que l'écran relu ne l'ait retirée ne repart pas.
  const closed = useRef(new Set<string>())

  const reread = async () => {
    const [state] = await Promise.all([
      queryClient.fetchQuery({ ...budgetOptions, staleTime: 0 }),
      queryClient.refetchQueries({ queryKey: reviewQueryKey }),
      queryClient.refetchQueries({ queryKey: leftoverOptions.queryKey, exact: true }),
    ])
    return state
  }

  const check = async (send: AnswerSend) => {
    setFailure({ status: 'checking', send })
    try {
      const state = await reread()
      if (state.pending_for_me.proposal?.id === send.proposalId) setFailure({ status: 'uncertain', send })
      else {
        setFailure(null)
        onAnswered()
      }
    } catch {
      setFailure({ status: 'unverified', send })
    }
  }

  const mutation = useMutation<unknown, Error, AnswerSend>({
    scope: { id: 'budget-proposal-answer' },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: (send) => postAnswer(send.proposalId, send.answer, send.key),
    onSettled: () => {
      sending.current = false
    },
    onSuccess: async () => {
      setFailure(null)
      await reread().catch(() => undefined)
      onAnswered()
    },
    onError: async (error, send) => {
      if (error instanceof ErreurReseau) return check(send)
      const final = error instanceof ErreurApi && FINAL.has(error.status)
      setFailure({ status: final ? 'final' : 'refused', send })
      if (!final) return
      closed.current.add(send.proposalId)
      await reread().catch(() => undefined)
    },
  })

  const start = (send: AnswerSend) => {
    if (sending.current || closed.current.has(send.proposalId)) return
    sending.current = true
    setFailure(null)
    mutation.mutate(send)
  }

  return {
    answer: (proposalId: string, answer: 'accept' | 'refuse') => start({ proposalId, answer, key: nouvelleCle() }),
    failure,
    busy: mutation.isPending || failure?.status === 'checking',
    pending: mutation.isPaused && !online,
    retry: () => failure && start(failure.send),
    verify: () => failure && void check(failure.send),
  }
}
