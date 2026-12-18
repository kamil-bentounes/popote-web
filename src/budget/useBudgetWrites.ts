import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ErreurApi, ErreurReseau, estRefus } from '../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { reessaie } from '../api/reprises'
import { budgetOptions, type BudgetState } from '../api/ressources/budget'
import { postAcknowledgement } from '../api/ressources/budget-proposals'
import { acceptPlan, answerProposal, attributeTransfer, declareTransfer, remindTransfer, retractTransfer } from '../api/ressources/budget-transfer'
import { useEnLigne } from '../etats/reseau'

/**
 * Une écriture de l'écran Budget. Sa clé naît au toucher et se garde d'un essai à l'autre : « Réessayer » ou un nouvel appui rejoue
 * la même, sauf après un refus pour version périmée.
 */
export type BudgetWrite =
  | { kind: 'declare' | 'retract'; transferId: string; transferVersion: number; key: CleIdempotence }
  | { kind: 'remind'; transferId: string; key: CleIdempotence }
  /** « C'est le tien ? » : le crédit `operationId`, que le virement `transferId` attend ; `seatId` nul pour « pas le mien ». */
  | { kind: 'claim'; transferId: string; operationId: string; seatId: string | null; key: CleIdempotence }
  | { kind: 'accept'; key: CleIdempotence }
  | { kind: 'answer'; proposalId: string; answer: 'accept' | 'refuse'; key: CleIdempotence }
  /** « Compris » : le refus de ma proposition `proposalId`, lu. */
  | { kind: 'acknowledge'; proposalId: string; key: CleIdempotence }

/** Ce que l'écriture veut, sans sa clé : la personne le touche, l'écran tire la clé. */
export type BudgetWish = BudgetWrite extends infer W ? (W extends BudgetWrite ? Omit<W, 'key'> : never) : never

/**
 * Une écriture pas encore notée (spec du monde Budget, § 18 ; spec « Aujourd'hui », § 5), les cas jamais confondus : `checking` relit
 * le budget après des reprises sans réponse, `uncertain` ne l'y a pas trouvée, `unverified` n'a pas pu relire, `refused` a reçu une
 * erreur de l'API, `stale` visait un virement ou un budget qui a changé depuis sa lecture (le budget relu montre la version à jour),
 * `closed` répondait à une proposition qui n'attend plus de réponse (retirée, ou déjà close) : rejouer n'y changerait rien.
 * `proposed` disait « D'accord » à sa part alors qu'un changement attend une réponse : la part ne se confirme qu'une fois la
 * proposition close, ou en l'acceptant (§ 12.1).
 */
export type Failure = { status: 'checking' | 'uncertain' | 'unverified' | 'refused' | 'stale' | 'closed' | 'proposed'; write: BudgetWrite }

/** Où va le focus une fois l'écriture notée : la ligne du virement de la personne, ou la bulle et son nouveau texte. */
export type FocusTarget = { kind: 'transfer'; id: string } | { kind: 'bubble' }

const SCOPE = 'budget-writes'
// Ce que la personne a lu n'est plus : rejouer la même demande serait refusé encore.
const STALE_CODES: ReadonlySet<string> = new Set(['virement_perime', 'plan_perime'])

const alreadyPaid = (error: Error) => estRefus(error, 409, 'virement_deja_annonce') || estRefus(error, 409, 'virement_recu')

const transferOf = (state: BudgetState, id: string) => [...state.transfers, ...state.next_transfers].find((transfer) => transfer.id === id)

/** Vrai si le budget relu porte déjà ce que l'écriture voulait. */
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
      if (transfer === undefined) return false
      if (transfer.state !== 'tied') return true
      const answer = transfer.tied_credits.find((credit) => credit.operation_id === write.operationId)?.my_answer
      return answer === (write.seatId === null ? 'not_mine' : 'mine')
    }
    case 'accept':
      return state.my_share?.state === 'accepted'
    case 'answer':
      return state.pending_for_me.proposal?.id !== write.proposalId
    case 'acknowledge':
      return state.bubble?.situation !== 'proposal_refused' || state.bubble.proposal_id !== write.proposalId
    case 'remind':
      return transferOf(state, write.transferId)?.reminded_today === true
  }
}

// La cible : un second appui vers elle, tant que le premier est en route, n'envoie rien.
const target = (write: BudgetWrite | BudgetWish): string => ('transferId' in write ? `${write.kind}:${write.transferId}` : write.kind)
// La même demande, clé mise à part : seule elle peut rejouer la clé d'un essai manqué (une autre réponse en voudrait une neuve).
const sameWish = (first: BudgetWrite | BudgetWish, second: BudgetWrite | BudgetWish) =>
  JSON.stringify({ ...first, key: undefined }) === JSON.stringify({ ...second, key: undefined })

async function send(write: BudgetWrite): Promise<void> {
  switch (write.kind) {
    case 'declare':
      await declareTransfer(write.transferId, write.transferVersion, write.key)
      return
    case 'retract':
      await retractTransfer(write.transferId, write.transferVersion, write.key)
      return
    case 'remind':
      await remindTransfer(write.transferId, write.key)
      return
    case 'claim':
      await attributeTransfer(write.operationId, write.seatId, write.key)
      return
    case 'accept':
      return acceptPlan(write.key)
    case 'answer':
      return answerProposal(write.proposalId, write.answer, write.key).then(() => undefined)
    case 'acknowledge':
      return postAcknowledgement(write.proposalId, write.key).then(() => undefined)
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
    case 'acknowledge':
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
  // Les rappels partis de cet écran : la bulle dit « Rappel parti. » ; B1 ne dit que le rappel du jour (`reminded_today`), d'où qu'il parte.
  const [reminded, setReminded] = useState<ReadonlySet<string>>(new Set())
  const [focus, setFocus] = useState<FocusTarget | null>(null)

  const written = async (write: BudgetWrite) => {
    if (write.kind === 'remind') setReminded((ids) => new Set(ids).add(write.transferId))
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

  // Rejouer la même version serait refusé encore : le budget relu montre ce qui a changé, que la personne relit avant de retoucher (le
  // montant a pu changer). Son nouvel appui part avec la version à jour, celle du bouton ou celle que relit `acceptPlan`.
  const stale = async (write: BudgetWrite) => {
    setFailure({ status: 'stale', write })
    await queryClient.invalidateQueries({ queryKey: budgetOptions.queryKey })
  }

  // `closed` : la proposition a été retirée (ou close) pendant que la personne la lisait. `proposed` : un changement a été proposé
  // depuis la lecture. Les boutons lus ont disparu de la bulle relue, qui montre ce qui les a remplacés : le focus y va.
  const reread = async (write: BudgetWrite, status: 'closed' | 'proposed') => {
    setFailure({ status, write })
    await queryClient.invalidateQueries({ queryKey: budgetOptions.queryKey })
    setFocus(focusAfter(write))
  }

  // Un rappel est parti d'ailleurs depuis la lecture (une autre page, un autre appareil), ou l'autre a annoncé ou versé le sien :
  // celui-ci n'est pas parti, et le rejouer serait refusé encore. Le budget relu porte le rappel du jour, ou l'annonce, que la bulle dit.
  const reminderNotNeeded = async (write: BudgetWrite) => {
    await queryClient.invalidateQueries({ queryKey: budgetOptions.queryKey })
    setFocus(focusAfter(write))
  }

  const mutation = useMutation<void, Error, BudgetWrite>({
    scope: { id: SCOPE },
    retry: reessaie,
    mutationFn: send,
    onSuccess: (_data, write) => written(write),
    onError: (error, write) => {
      if (error instanceof ErreurReseau) return check(write)
      if (error instanceof ErreurApi && STALE_CODES.has(error.code ?? '')) return stale(write)
      if (write.kind === 'answer' && estRefus(error, 409, 'proposition_close')) return reread(write, 'closed')
      if (write.kind === 'accept' && estRefus(error, 409, 'proposition_en_cours')) return reread(write, 'proposed')
      if (write.kind === 'remind' && (estRefus(error, 429, 'rappel_deja_envoye') || alreadyPaid(error))) return reminderNotNeeded(write)
      setFailure({ status: 'refused', write })
      // Un autre conflit dit aussi que l'écran a lu un budget périmé : le relire donne au prochain appui l'état d'aujourd'hui.
      // « Réessayer » rejoue, lui, la demande refusée.
      if (error instanceof ErreurApi && error.status === 409) void queryClient.invalidateQueries({ queryKey: budgetOptions.queryKey })
    },
  })

  const onItsWay = (write: BudgetWrite | BudgetWish) =>
    queryClient
      .getMutationCache()
      .findAll({ status: 'pending', predicate: (other) => other.options.scope?.id === SCOPE })
      .some((other) => other.state.variables !== undefined && target(other.state.variables as BudgetWrite) === target(write))

  function start(write: BudgetWrite) {
    if (onItsWay(write) || (failure?.status === 'checking' && target(failure.write) === target(write))) return
    setFailure(null)
    setFocus(null)
    mutation.mutate(write)
  }

  return {
    /**
     * La personne touche : la clé naît ici, une fois. Après un échec, retoucher le même bouton rejoue la clé de l'essai manqué, sauf
     * après un refus pour version périmée : une clé neuve fait relire à `acceptPlan` la version du budget, que la demande ne porte pas.
     */
    write: (wish: BudgetWish) => {
      const replays = failure !== null && failure.status !== 'stale' && sameWish(failure.write, wish)
      start({ ...wish, key: replays ? failure.write.key : nouvelleCle() } as BudgetWrite)
    },
    /** Une cible en cours d'envoi (le bouton tourne). */
    busy: (wish: BudgetWish) => mutation.isPending && mutation.variables !== undefined && target(mutation.variables) === target(wish),
    // Une écriture en file derrière une autre est aussi « en pause » : seule l'absence de réseau fait dire « En attente. ».
    pending: mutation.isPaused && !online,
    failure,
    retry: (failed: Failure) => start(failed.write),
    verify: (failed: Failure) => void check(failed.write),
    reminded: (transferId: string) => reminded.has(transferId),
    focus,
    focused: () => setFocus(null),
  }
}

export type BudgetWrites = ReturnType<typeof useBudgetWrites>
