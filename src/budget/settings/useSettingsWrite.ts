import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi, ErreurReseau } from '../../api/erreurs'
import { reessaie } from '../../api/reprises'
import { StaleDraft } from '../../api/ressources/budget-setup'
import { useEnLigne } from '../../etats/reseau'

/**
 * `refused` : l'API n'a pas pu (une panne, trop de demandes) ; le même envoi peut repartir. `final` : elle a dit non pour de bon (le
 * plan a changé, une proposition attend, ce n'est pas à toi de la retirer, ce qu'on écrivait a changé), et l'écran a relu ce qu'elle garde. `uncertain` : sans
 * réponse, la relecture ne montre pas l'écriture. `unverified` : sans réponse, et la relecture a échoué aussi.
 */
export interface WriteFailure<Send> {
  status: 'checking' | 'uncertain' | 'unverified' | 'refused' | 'final'
  send: Send
}

// `409 proposition_en_cours` : l'autre a proposé entre-temps. `409 plan_perime` arrive en `StaleDraft`. `412` : ce qu'on écrivait a
// changé depuis sa lecture (un accès à la banque relu, renouvelé) ; la personne redécide sur l'écran relu.
const FINAL: ReadonlySet<number> = new Set([403, 404, 409, 412, 422])

interface SettingsWrite<Send> {
  /** Un seul envoi à la fois sous ce nom : TanStack Query met les autres en file. */
  scope: string
  write: (send: Send) => Promise<unknown>
  /** Sans réponse : relit l'API, et dit si l'écriture y est. */
  landed: (send: Send) => Promise<boolean>
  /** Seule une écriture à clé d'idempotence se rejoue d'elle-même : rejouer un `If-Match` déjà avancé serait refusé. */
  replayable: boolean
  /** La lecture qui montre l'écriture : relue, elle suffit pour la dire finie ; sans elle, `onFinished` attend tout le budget relu. */
  shownIn?: QueryKey
  /** L'écriture est finie : notée, ou refusée pour de bon. */
  onFinished?: () => void
}

/**
 * Une écriture des réglages (spec du monde Budget, § 12 et § 18). Rien ne change à l'écran avant la réponse de l'API : tout le
 * budget est relu ensuite (`['budget']` : l'état, le plan, la proposition), et c'est lui qui dit ce qui a changé. Sans réponse, la
 * relecture dit si l'écriture est passée.
 */
export function useSettingsWrite<Send>({ scope, write, landed, replayable, shownIn, onFinished }: SettingsWrite<Send>) {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const [failure, setFailure] = useState<WriteFailure<Send> | null>(null)
  // Deux touches avant le rendu suivant : la seconde ne part pas.
  const sending = useRef(false)

  const reread = () => queryClient.invalidateQueries({ queryKey: ['budget'] }).catch(() => undefined)

  // Une lecture lente ailleurs dans le budget ne retient pas la fin : la relecture de la ligne emporte déjà le bouton touché, et
  // `onFinished` dit où va le focus.
  const rereadThenFinish = async () => {
    const everything = reread()
    await (shownIn === undefined ? everything : queryClient.refetchQueries({ queryKey: shownIn }, { cancelRefetch: false }).catch(() => undefined))
    onFinished?.()
    await everything
  }

  const finish = async () => {
    setFailure(null)
    await rereadThenFinish()
  }

  const check = async (send: Send) => {
    setFailure({ status: 'checking', send })
    let written: boolean
    try {
      written = await landed(send)
    } catch {
      return setFailure({ status: 'unverified', send })
    }
    if (written) await finish()
    else setFailure({ status: 'uncertain', send })
  }

  const mutation = useMutation<unknown, Error, Send>({
    scope: { id: scope },
    retry: replayable ? reessaie : false,
    mutationFn: write,
    onSettled: () => {
      sending.current = false
    },
    onSuccess: finish,
    onError: async (error, send) => {
      if (error instanceof ErreurReseau) return check(send)
      const final = error instanceof StaleDraft || (error instanceof ErreurApi && FINAL.has(error.status))
      setFailure({ status: final ? 'final' : 'refused', send })
      if (!final) return
      await rereadThenFinish()
    },
  })

  const run = async (send: Send) => {
    if (sending.current) return
    sending.current = true
    setFailure(null)
    await mutation.mutateAsync(send).catch(() => undefined)
  }

  return {
    start: (send: Send) => void run(send),
    /** `start`, qui dit en plus quand l'écriture est finie : notée, refusée, ou vérifiée après une réponse perdue. */
    run,
    failure,
    busy: mutation.isPending || failure?.status === 'checking',
    // Une écriture en file derrière une autre est aussi « en pause » : seule l'absence de réseau fait dire « En attente. ».
    pending: mutation.isPaused && !online,
    verify: () => failure && void check(failure.send),
  }
}

export type SettingsWriteState<Send> = ReturnType<typeof useSettingsWrite<Send>>
