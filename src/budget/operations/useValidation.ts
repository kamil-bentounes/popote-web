import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ErreurApi, ErreurReseau } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import { delaiDeReprise, reessaie } from '../../api/reprises'
import { fetchFreshToSort, postValidations, type Operation, type OperationList } from '../../api/ressources/budget-operations'
import { useEnLigne } from '../../etats/reseau'

/** Un envoi de « Tout valider » : les opérations montrées, chacune avec la version lue. Sa clé le suit d'un essai à l'autre. */
interface ValidationSend {
  operations: Pick<Operation, 'id' | 'version'>[]
  key: CleIdempotence
}

export interface ValidationFailure {
  status: 'checking' | 'uncertain' | 'unverified' | 'refused' | 'final'
  send: ValidationSend
}

const FINAL: ReadonlySet<number> = new Set([404, 409, 422])

/**
 * « Tout valider » (spec du monde Budget, § 8). Tout rangé (ou déjà rangé par l'autre) : `onDone`, la fête et le retour. Sinon la liste
 * a changé pendant qu'elle était ouverte (une étiquette posée ailleurs, une opération arrivée) : elle est relue, et l'écran montre ce
 * qui reste. Sans réponse, la liste relue dit si l'envoi est passé : plus aucune des opérations envoyées n'y est à ranger.
 */
export function useValidation(onDone: () => void) {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const [failure, setFailure] = useState<ValidationFailure | null>(null)

  const passed = (list: OperationList, send: ValidationSend) =>
    !send.operations.some(({ id }) => [...list.household, ...list.personal].some((one) => one.id === id))

  const check = async (send: ValidationSend) => {
    setFailure({ status: 'checking', send })
    try {
      const list = await fetchFreshToSort(queryClient)
      if (passed(list, send)) {
        setFailure(null)
        onDone()
      } else setFailure({ status: 'uncertain', send })
    } catch {
      setFailure({ status: 'unverified', send })
    }
  }

  const mutation = useMutation<Awaited<ReturnType<typeof postValidations>>, Error, ValidationSend>({
    scope: { id: 'budget-operations-validation' },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: (send) => postValidations(send.operations, send.key),
    onSuccess: async ({ results }) => {
      setFailure(null)
      if (results.every(({ result }) => result === 'validated' || result === 'already_validated')) return onDone()
      // Une relecture ratée laisse la liste lue : la prochaine validation dira de nouveau ce qui reste.
      await fetchFreshToSort(queryClient).catch(() => undefined)
    },
    onError: async (error, send) => {
      if (error instanceof ErreurReseau) await check(send)
      else setFailure({ status: error instanceof ErreurApi && FINAL.has(error.status) ? 'final' : 'refused', send })
    },
  })

  const start = (send: ValidationSend) => {
    setFailure(null)
    mutation.mutate(send)
  }

  return {
    validate: (operations: readonly Operation[]) => start({ operations: operations.map(({ id, version }) => ({ id, version })), key: nouvelleCle() }),
    failure,
    busy: mutation.isPending || failure?.status === 'checking',
    pending: mutation.isPaused && !online,
    retry: () => failure && start(failure.send),
    verify: () => failure && void check(failure.send),
  }
}
