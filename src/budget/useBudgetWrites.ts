import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ErreurApi, ErreurReseau } from '../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { reessaie } from '../api/reprises'
import { budgetOptions, type BudgetState } from '../api/ressources/budget'
import { acceptPlan, answerProposal, claimTransfer, declareTransfer, remindTransfer, retractTransfer, type ReadTransfer } from '../api/ressources/budget-transfer'
import { useEnLigne } from '../etats/reseau'

/**
 * Une écriture de l'écran Budget. Sa clé naît au toucher et se garde d'un essai à l'autre : « Réessayer » rejoue la même, sauf après
 * un refus pour version périmée.
 */
export type BudgetWrite =
  | { kind: 'declare' | 'retract'; transferId: string; transferVersion: number; key: CleIdempotence }
  | { kind: 'remind'; transferId: string; key: CleIdempotence }
  | { kind: 'claim'; transferId: string; mine: boolean; key: CleIdempotence }
  | { kind: 'accept'; key: CleIdempotence }
  | { kind: 'answer'; proposalId: string; answer: 'accept' | 'refuse'; key: CleIdempotence }

/** Ce que l'écriture veut, sans sa clé : la personne le touche, l'écran tire la clé. */
export type BudgetWish = BudgetWrite extends infer W ? (W extends BudgetWrite ? Omit<W, 'key'> : never) : never

/**
 * Une écriture pas encore notée (spec du monde Budget, § 18 ; spec « Aujourd'hui », § 5), les cas jamais confondus : `checking` relit
 * le budget, `uncertain` ne l'y a pas trouvée après des reprises sans réponse, `unverified` n'a pas pu relire, `refused` a reçu une
 * erreur de l'API, `outdated` un refus pour version périmée (`plan_perime`, `virement_perime`) : la rejouer serait encore refusé.
 */
export type Failure = { status: 'checking' | 'uncertain' | 'unverified' | 'refused' | 'outdated'; write: BudgetWrite }

/** Où va le focus une fois l'écriture notée : la ligne du virement de la personne, ou la bulle et son nouveau texte. */
export type FocusTarget = { kind: 'transfer'; id: string } | { kind: 'bubble' }

const SCOPE = 'budget-writes'
const OUTDATED_CODES: ReadonlySet<string> = new Set(['plan_perime', 'virement_perime'])

const transferOf = (state: BudgetState, id: string) => [...state.transfers, ...state.next_transfers].find((transfer) => transfer.id === id)

/** Vrai si le budget relu porte déjà ce que l'écriture voulait. Un rappel ne laisse aucune trace dans B1 : il ne se vérifie pas. */
export function holds(state: BudgetState, write: BudgetWrite): boolean {
  switch (write.kind) {
    case 'declare': {
      const transfer = transferOf(state, write.transferId)
      return transfer !== undefined && transfer.state !== 'to_pay' && transfer.state !== 'late'
    }
    case 'retract': {
      const transfer = transferOf(state, write.transferId)
      return transfer !== undefined && transfer.state !== 'announced'
    }
    case 'claim': {
      const transfer = transferOf(state, write.transferId)
      return transfer !== undefined && transfer.state !== 'tied'
    }
    case 'accept':
      return state.my_share?.state === 'accepted'
    case 'answer':
      return state.pending_for_me.proposal?.id !== write.proposalId
    case 'remind':
      return false
  }
}

/**
 * L'écriture refusée pour version périmée, refaite sur le budget relu : la version d'aujourd'hui et une clé neuve, tant que le montant
 * affiché n'a pas changé (spec du monde Budget, § 5 : on ne valide que ce qui est affiché). `null` : rien à renvoyer, l'écran relu
 * se montre d'abord. La version du plan n'est pas dans B1 : `acceptPlan` la relit pour la clé neuve.
 */
function renewed(shown: BudgetState | undefined, fresh: BudgetState, write: BudgetWrite): BudgetWrite | null {
  if (shown === undefined) return null
  switch (write.kind) {
    case 'declare':
    case 'retract': {
      const before = transferOf(shown, write.transferId)
      const now = transferOf(fresh, write.transferId)
      if (before === undefined || now === undefined || now.version === null || now.amount.amount_cents !== before.amount.amount_cents) return null
      return { ...write, transferVersion: now.version, key: nouvelleCle() }
    }
    case 'accept': {
      const before = shown.my_share?.amount
      const now = fresh.my_share?.amount
      if (before == null || now == null || now.amount_cents !== before.amount_cents) return null
      return { ...write, key: nouvelleCle() }
    }
    // Rien n'y porte de version : jamais refusées comme périmées.
    case 'remind':
    case 'claim':
    case 'answer':
      return null
  }
}

// La cible : un second appui vers elle, tant que le premier est en route, n'envoie rien.
const target = (write: BudgetWrite | BudgetWish): string => ('transferId' in write ? `${write.kind}:${write.transferId}` : write.kind)
// La même demande, clé mise à part : seule elle peut rejouer la clé d'un essai manqué (une autre réponse en voudrait une neuve).
const sameWish = (first: BudgetWrite | BudgetWish, second: BudgetWrite | BudgetWish) =>
  JSON.stringify({ ...first, key: undefined }) === JSON.stringify({ ...second, key: undefined })

const read = (write: { transferId: string; transferVersion: number }): ReadTransfer => ({ id: write.transferId, version: write.transferVersion })

async function send(write: BudgetWrite): Promise<void> {
  switch (write.kind) {
    case 'declare':
      return declareTransfer(read(write), write.key).then(() => undefined)
    case 'retract':
      return retractTransfer(read(write), write.key).then(() => undefined)
    case 'remind':
      try {
        await remindTransfer(write.transferId, write.key)
        return
      } catch (error) {
        // Un rappel est déjà parti aujourd'hui : il n'y en a qu'un par jour, celui-là suffit.
        if (error instanceof ErreurApi && error.code === 'rappel_deja_envoye') return
        throw error
      }
    case 'claim':
      return claimTransfer(write.transferId, write.mine, write.key)
    case 'accept':
      return acceptPlan(write.key)
    case 'answer':
      return answerProposal(write.proposalId, write.answer, write.key).then(() => undefined)
  }
}

function focusAfter(write: BudgetWrite): FocusTarget {
  switch (write.kind) {
    case 'declare':
    case 'retract':
    case 'remind':
    case 'claim':
      return { kind: 'transfer', id: write.transferId }
    case 'accept':
    case 'answer':
      return { kind: 'bubble' }
  }
}

/**
 * Les écritures de l'écran Budget, une à la fois (`scope`). Notée, une écriture fait relire le budget : c'est l'API qui dit ce qui
 * a changé (la ligne « Annoncé », la bulle « Merci ! »). Un double appui n'envoie rien de plus : la même cible déjà en route est ignorée.
 */
export function useBudgetWrites() {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const [failure, setFailure] = useState<Failure | null>(null)
  // Ce que B1 ne dit pas : le rappel parti aujourd'hui, la réponse à « C'est le tien ? ».
  const [reminded, setReminded] = useState<ReadonlySet<string>>(new Set())
  const [claimed, setClaimed] = useState<ReadonlySet<string>>(new Set())
  const [focus, setFocus] = useState<FocusTarget | null>(null)

  const written = async (write: BudgetWrite) => {
    if (write.kind === 'remind') setReminded((ids) => new Set(ids).add(write.transferId))
    if (write.kind === 'claim') setClaimed((ids) => new Set(ids).add(write.transferId))
    await queryClient.invalidateQueries({ queryKey: budgetOptions.queryKey })
    setFailure((current) => (current !== null && target(current.write) === target(write) ? null : current))
    setFocus(focusAfter(write))
  }

  const check = async (write: BudgetWrite) => {
    setFailure({ status: 'checking', write })
    try {
      const state = await queryClient.fetchQuery({ ...budgetOptions, staleTime: 0 })
      if (holds(state, write)) await written(write)
      else setFailure({ status: 'uncertain', write })
    } catch {
      setFailure({ status: 'unverified', write })
    }
  }

  const mutation = useMutation<void, Error, BudgetWrite>({
    scope: { id: SCOPE },
    retry: reessaie,
    mutationFn: send,
    onSuccess: (_data, write) => written(write),
    onError: (error, write) => {
      if (error instanceof ErreurReseau) return check(write)
      const outdated = error instanceof ErreurApi && OUTDATED_CODES.has(error.code ?? '')
      setFailure({ status: outdated ? 'outdated' : 'refused', write })
      // Un conflit dit que l'écran a lu un budget périmé : le relire montre ce qui a changé, et le prochain appui en part.
      if (error instanceof ErreurApi && error.status === 409) void queryClient.invalidateQueries({ queryKey: budgetOptions.queryKey })
    },
  })

  const renew = async (write: BudgetWrite) => {
    // Lu avant la relecture : ce que la personne a sous les yeux quand elle touche « Réessayer ».
    const shown = queryClient.getQueryData(budgetOptions.queryKey)
    setFailure({ status: 'checking', write })
    let fresh: BudgetState
    try {
      fresh = await queryClient.fetchQuery({ ...budgetOptions, staleTime: 0 })
    } catch {
      setFailure({ status: 'outdated', write })
      return
    }
    if (holds(fresh, write)) return written(write)
    const next = renewed(shown, fresh, write)
    if (next !== null) return launch(next)
    setFailure(null)
    setFocus(focusAfter(write))
  }

  const onItsWay = (write: BudgetWrite | BudgetWish) =>
    queryClient
      .getMutationCache()
      .findAll({ status: 'pending', predicate: (other) => other.options.scope?.id === SCOPE })
      .some((other) => other.state.variables !== undefined && target(other.state.variables as BudgetWrite) === target(write))

  function launch(write: BudgetWrite) {
    setFailure(null)
    setFocus(null)
    mutation.mutate(write)
  }

  function start(write: BudgetWrite) {
    if (onItsWay(write) || (failure?.status === 'checking' && target(failure.write) === target(write))) return
    launch(write)
  }

  return {
    /**
     * La personne touche : la clé naît ici, une fois. Après un échec, retoucher le même bouton rejoue la clé de l'essai manqué, sauf
     * s'il a été refusé pour version périmée : `acceptPlan` relit alors la version du plan pour la clé neuve.
     */
    write: (wish: BudgetWish) => {
      const replays = failure !== null && failure.status !== 'outdated' && sameWish(failure.write, wish)
      start({ ...wish, key: replays ? failure.write.key : nouvelleCle() } as BudgetWrite)
    },
    /** Une cible en cours d'envoi (le bouton tourne). */
    busy: (wish: BudgetWish) => mutation.isPending && mutation.variables !== undefined && target(mutation.variables) === target(wish),
    // Une écriture en file derrière une autre est aussi « en pause » : seule l'absence de réseau fait dire « En attente. ».
    pending: mutation.isPaused && !online,
    failure,
    retry: (failed: Failure) => (failed.status === 'outdated' ? void renew(failed.write) : start(failed.write)),
    verify: (failed: Failure) => void check(failed.write),
    reminded: (transferId: string) => reminded.has(transferId),
    claimed: (transferId: string) => claimed.has(transferId),
    focus,
    focused: () => setFocus(null),
  }
}

export type BudgetWrites = ReturnType<typeof useBudgetWrites>
