import { useQueryClient } from '@tanstack/react-query'
import { useRef } from 'react'
import { nouvelleCle } from '../../api/idempotence'
import { kitchenOptions, useKitchenWrite, type Kitchen, type KitchenChange } from '../../api/ressources/kitchen'

export interface KitchenWriter {
  /** Ce qui part, sans réponse encore : rien d'autre ne part de la cuisine tant qu'il attend. */
  pending: KitchenChange | undefined
  /** La dernière écriture refusée, et pourquoi ; l'écran la montre là où elle est partie. */
  failure: { change: KitchenChange; error: Error } | undefined
  /** Écrit `change` sur la version lue ; `onWritten` reçoit la cuisine écrite. Ne fait rien si une écriture attend déjà. */
  send: (change: KitchenChange, onWritten: (kitchen: Kitchen) => void) => void
  /** Abandonne l'écriture qui attend et relit la cuisine : l'API a pu l'écrire avant l'abandon. */
  cancel: () => void
  /** Oublie le dernier refus (une feuille qui s'ouvre repart à neuf). */
  dismiss: () => void
}

/**
 * Une écriture de la cuisine à la fois, pour tout l'écran : les appareils et le complément partagent la version de la cuisine, et deux
 * écritures parties sur la même version se refuseraient l'une l'autre (`412`).
 */
export function useKitchenWriter(version: number): KitchenWriter {
  const queryClient = useQueryClient()
  const write = useKitchenWrite()
  const attempt = useRef<AbortController>(undefined)
  // L'état de la mutation n'est vu qu'au rendu suivant : deux appuis dans le même instant liraient tous deux « rien ne part ».
  const writing = useRef(false)

  const send: KitchenWriter['send'] = (change, onWritten) => {
    if (writing.current) return
    writing.current = true
    const controller = new AbortController()
    attempt.current = controller
    write.mutate(
      { change, version, cle: nouvelleCle(), signal: controller.signal },
      {
        onSuccess: onWritten,
        onSettled: () => {
          if (attempt.current === controller) writing.current = false
        },
      },
    )
  }

  const cancel = () => {
    attempt.current?.abort()
    attempt.current = undefined
    writing.current = false
    write.reset()
    void queryClient.invalidateQueries({ queryKey: kitchenOptions.queryKey })
  }

  return {
    pending: write.isPending ? write.variables.change : undefined,
    failure: write.isError ? { change: write.variables.change, error: write.error } : undefined,
    send,
    cancel,
    dismiss: write.reset,
  }
}
