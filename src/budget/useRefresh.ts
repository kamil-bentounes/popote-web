import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { ErreurApi, TropDeDemandes } from '../api/erreurs'
import { budgetOptions, type BudgetState } from '../api/ressources/budget'
import { bankConnectionsOptions, fetchFreshBankConnections, startReading, type BankConnection } from '../api/ressources/budget-bank'
import { reviewQueryKey } from '../api/ressources/budget-point'
import { dureeLisible } from '../etats/duree-lisible'
import { budget as texts } from '../textes/budget'

/** Après une lecture réussie, « Actualiser » attend 10 minutes (§ 11.3) : l'API refuserait plus tôt. */
const PAUSE_AFTER_READ_S = 600

/** Ce qu'une demande a donné. `waiting` : l'API refuse pour l'instant (`429`) et dit combien de temps. */
export type RefreshOutcome = { kind: 'read' } | { kind: 'already' } | { kind: 'waiting'; seconds: number } | { kind: 'failed' }

/** Les états de l'accès où la banque se relit : arrêté, débranché ou en cours de branchement, « Actualiser » n'a rien à lire. */
const READABLE: ReadonlySet<BudgetState['bank']['state']> = new Set(['connected', 'expiring', 'unreachable'])

export const canRefresh = (bank: BudgetState['bank']) => READABLE.has(bank.state)

/** La ligne sous « Actualiser » : ce que la demande a donné. */
export function refreshLine(outcome: RefreshOutcome): string {
  switch (outcome.kind) {
    case 'read':
      return texts.top.refresh.read
    case 'already':
      return texts.top.refresh.already
    case 'waiting':
      return texts.top.refresh.waiting(dureeLisible(outcome.seconds))
    case 'failed':
      return texts.top.refresh.failed
  }
}

const isReadableJoint = (connection: BankConnection) => connection.account_use === 'joint' && (connection.state === 'connected' || connection.state === 'unreachable')

/**
 * Lit le compte joint maintenant. La connexion est relue d'abord : `/me/budget` ne donne pas son identifiant, et un renouvellement
 * en change. Une lecture est une demande neuve : son identifiant est tiré à chaque appui.
 */
async function readJointNow(queryClient: QueryClient): Promise<RefreshOutcome> {
  try {
    const joint = (await fetchFreshBankConnections(queryClient)).items.find(isReadableJoint)
    // Débranché ou arrêté entre-temps : le budget relu le dit.
    if (joint === undefined) return { kind: 'failed' }
    const reading = await startReading({ id: crypto.randomUUID(), connection_id: joint.id, account_id: null })
    switch (reading.outcome) {
      case 'ok':
      case 'partial':
        return { kind: 'read' }
      case 'running':
        return { kind: 'already' }
      default:
        return { kind: 'failed' }
    }
  } catch (error) {
    // Pause de 10 minutes, quota du jour ou blocage après une limite de la banque : l'attente est celle de l'API.
    if (error instanceof TropDeDemandes) return { kind: 'waiting', seconds: error.retryApresS }
    if (error instanceof ErreurApi && error.code === 'lecture_en_cours') return { kind: 'already' }
    throw error
  }
}

const pauseOf = (outcome: RefreshOutcome) => (outcome.kind === 'read' ? PAUSE_AFTER_READ_S : outcome.kind === 'waiting' ? outcome.seconds : null)

/**
 * « Actualiser » (spec du monde Budget, § 11.3). Une demande à la fois ; finie, le budget, le point ouvert et les connexions sont
 * relus avant que la flèche s'arrête, pour que « Lu à » change avec elle. La pause n'est qu'une politesse : l'API la tient, et une
 * pause perdue (écran quitté) revient par son `429`.
 */
export function useRefresh() {
  const queryClient = useQueryClient()
  const [pausedUntil, setPausedUntil] = useState<number | null>(null)
  const { mutate, reset, isPending, isError, data } = useMutation({
    mutationFn: () => readJointNow(queryClient),
    onSuccess: (outcome) => {
      const seconds = pauseOf(outcome)
      if (seconds !== null) setPausedUntil(Date.now() + seconds * 1000)
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: budgetOptions.queryKey, exact: true }),
        queryClient.invalidateQueries({ queryKey: reviewQueryKey }),
        queryClient.invalidateQueries({ queryKey: bankConnectionsOptions.queryKey }),
      ]),
  })

  useEffect(() => {
    if (pausedUntil === null) return
    // La pause finie, sa phrase (« C'est relu », « Je pourrai relire dans… ») ne dit plus rien de juste.
    const timer = setTimeout(() => {
      setPausedUntil(null)
      reset()
    }, pausedUntil - Date.now())
    return () => clearTimeout(timer)
  }, [pausedUntil, reset])

  const paused = pausedUntil !== null
  const outcome: RefreshOutcome | null = isError ? { kind: 'failed' } : (data ?? null)
  return {
    refresh: () => {
      if (!isPending && !paused) mutate()
    },
    busy: isPending,
    paused,
    outcome,
  }
}
