import { useMutation, useMutationState, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ErreurApi, ErreurReseau } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import { delaiDeReprise, reessaie } from '../../api/reprises'
import { budgetOptions } from '../../api/ressources/budget'
import {
  patchLabel,
  StaleOperation,
  toSortOptions,
  validatedOptions,
  type ChosenLabel,
  type LabelChange,
  type Operation,
  type OperationList,
} from '../../api/ressources/budget-operations'
import { useEnLigne } from '../../etats/reseau'
import { sameLabel } from './labels'

/** La liste d'où vient l'opération : à ranger, ou déjà validée (corriger après coup, B14). */
export type ListName = 'to_sort' | 'validated'

/** Une étiquette choisie. La clé est gardée d'un essai à l'autre : « Réessayer » rejoue la même écriture. */
export interface LabelWrite {
  operationId: string
  list: ListName
  label: ChosenLabel
  key: CleIdempotence
}

/**
 * Une écriture pas encore notée (spec du monde Budget, § 18), les cas jamais confondus : `checking` relit la liste après des reprises
 * sans réponse, `uncertain` n'y a pas trouvé l'étiquette, `unverified` n'a pas pu relire, `refused` a reçu une erreur que rejouer
 * peut guérir, `final` un refus que rejouer ne changerait pas (le mois validé ou clos, l'opération d'un autre, une étiquette hors de la
 * liste).
 */
export interface WriteFailure {
  status: 'checking' | 'uncertain' | 'unverified' | 'refused' | 'final'
  write: LabelWrite
}

const KEY = ['budget-operations', 'label'] as const
const FINAL: ReadonlySet<number> = new Set([403, 404, 409, 422])
const findIn = (list: OperationList | undefined, id: string) => [...(list?.household ?? []), ...(list?.personal ?? [])].find((one) => one.id === id)

function replace(list: OperationList, operation: Operation): OperationList {
  // Une opération ne remonte jamais le temps : une relecture plus récente porte déjà l'écriture.
  const swap = (one: Operation) => (one.id === operation.id && one.version <= operation.version ? operation : one)
  return { ...list, household: list.household.map(swap), personal: list.personal.map(swap) }
}

/**
 * Les étiquettes choisies, une écriture à la fois (`scope`) : chacune part avec la version que la précédente a laissée, lue au moment
 * de partir. Le résultat se pose dans la liste lue, sans relecture. `month` est le mois ouvert du budget, celui des opérations
 * validées qu'on corrige ; inconnu, elles ne sont pas montrées. `onWritten` reçoit l'opération d'avant et ce que l'API a rendu.
 */
export function useLabelWrites(month: string | undefined, onWritten: (before: Operation | undefined, change: LabelChange, write: LabelWrite) => void) {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const [failures, setFailures] = useState<readonly WriteFailure[]>([])
  const paused = useMutationState({
    filters: { mutationKey: KEY, status: 'pending' },
    select: (mutation) => (mutation.state.isPaused ? (mutation.state.variables as LabelWrite).operationId : null),
  })

  const optionsOf = (list: ListName) => {
    if (list === 'to_sort') return toSortOptions
    if (month === undefined) throw new Error('les opérations validées se lisent dans le mois du budget')
    return validatedOptions(month)
  }
  const versionOf = (write: LabelWrite): Pick<Operation, 'id' | 'version'> => {
    const operation = findIn(queryClient.getQueryData(optionsOf(write.list).queryKey), write.operationId)
    if (operation === undefined) throw new Error('une étiquette se choisit sur une opération lue')
    return operation
  }

  const fail = (failure: WriteFailure) => setFailures((current) => [...current.filter((other) => other.write.operationId !== failure.write.operationId), failure])
  const clear = (id: string) => setFailures((current) => current.filter((other) => other.write.operationId !== id))

  // Une lecture en cours, annulée, remettrait son état d'avant APRÈS l'écriture : l'annulation s'attend d'abord.
  const store = async (list: ListName, operation: Operation) => {
    await queryClient.cancelQueries({ queryKey: optionsOf(list).queryKey })
    queryClient.setQueryData(optionsOf(list).queryKey, (current) => current && replace(current, operation))
  }

  const written = (before: Operation | undefined, change: LabelChange, write: LabelWrite) => {
    clear(write.operationId)
    // Une opération validée corrigée change les postes du mois : l'état du budget se relira.
    if (write.list === 'validated') void queryClient.invalidateQueries({ queryKey: budgetOptions.queryKey, exact: true })
    onWritten(before, change, write)
  }

  const check = async (write: LabelWrite, before: Operation | undefined) => {
    fail({ status: 'checking', write })
    try {
      // Sans se fier au cache : après des reprises sans réponse, c'est la liste relue qui dit ce qui est noté.
      const list = await queryClient.fetchQuery({ ...optionsOf(write.list), staleTime: 0 })
      const operation = findIn(list, write.operationId)
      if (operation?.label && sameLabel(operation.label, write.label)) written(before, { operation, retained_rule: null }, write)
      else fail({ status: 'uncertain', write })
    } catch {
      fail({ status: 'unverified', write })
    }
  }

  const mutation = useMutation<LabelChange, Error, LabelWrite, Operation | undefined>({
    mutationKey: KEY,
    scope: { id: KEY.join('-') },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    onMutate: (write) => findIn(queryClient.getQueryData(optionsOf(write.list).queryKey), write.operationId),
    mutationFn: (write) => patchLabel(versionOf(write), write.label, true, write.key),
    onSuccess: async (change, write, before) => {
      await store(write.list, change.operation)
      written(before, change, write)
    },
    onError: async (error, write, before) => {
      if (error instanceof StaleOperation) {
        await store(write.list, error.current)
        // Refusée sans effet : la reprise est un nouvel envoi, avec la version à jour et une clé neuve.
        fail({ status: 'refused', write: { ...write, key: nouvelleCle() } })
      } else if (error instanceof ErreurReseau) {
        await check(write, before)
      } else {
        fail({ status: error instanceof ErreurApi && FINAL.has(error.status) ? 'final' : 'refused', write })
      }
    },
  })

  const start = (write: LabelWrite) => {
    clear(write.operationId)
    mutation.mutate(write)
  }

  return {
    choose: (operation: Operation, list: ListName, label: ChosenLabel) => start({ operationId: operation.id, list, label, key: nouvelleCle() }),
    failureOf: (id: string) => failures.find((failure) => failure.write.operationId === id),
    // Une écriture en file derrière une autre est aussi « en pause » : seule l'absence de réseau fait dire « En attente. ».
    pendingFor: (id: string) => !online && paused.includes(id),
    retry: (failure: WriteFailure) => start(failure.write),
    verify: (failure: WriteFailure) => void check(failure.write, undefined),
  }
}

export type LabelWrites = ReturnType<typeof useLabelWrites>
