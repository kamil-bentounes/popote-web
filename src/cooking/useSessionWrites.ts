import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi } from '../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { cancelSession, patchSessionDay, rereadCooking, sessionOptions, type CookingSession } from '../api/ressources/cooking'
import { delaiDeReprise, reessaie } from '../api/reprises'

const codeOf = (error: Error) => (error instanceof ErreurApi ? error.code : undefined)
const statusOf = (error: Error) => (error instanceof ErreurApi ? error.status : undefined)

/** Pourquoi la session ne s'est pas annulée : la cuisine a commencé entre-temps (`409`), ou une panne (on peut redemander). */
export type CancellationOutcome = { kind: 'too_late' } | { kind: 'failed'; error: Error }

/**
 * Annuler une session, avant la cuisine. Rien ne change à l'écran avant la réponse ; un second appui pendant l'envoi ne part pas. La
 * clé d'opération est tirée à l'appui et garde sa valeur aux reprises : rejouer une annulation dont la réponse s'est perdue la rend
 * telle quelle. Un `404` dit qu'elle n'est plus du foyer : comme annulée, elle quitte l'écran à la relecture.
 */
export function useCancellation(id: string, onCancelled: () => void) {
  const queryClient = useQueryClient()
  const [outcome, setOutcome] = useState<CancellationOutcome | null>(null)
  // Posé au premier appui, avant tout rendu : un second appui aussitôt après ne part pas. Seul un refus, qui laisse la feuille
  // ouverte, le lève ; une fois l'envoi abouti, rien ne repart avant la fermeture.
  const sending = useRef(false)

  const mutation = useMutation<unknown, Error, CleIdempotence>({
    scope: { id: `session-${id}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: (key) => cancelSession(id, key),
    onSuccess: () => {
      void rereadCooking(queryClient, id)
      onCancelled()
    },
    onError: (error) => {
      if (statusOf(error) === 404) {
        void rereadCooking(queryClient, id)
        return onCancelled()
      }
      sending.current = false
      if (codeOf(error) === 'session_etat_incompatible') {
        void rereadCooking(queryClient, id)
        return setOutcome({ kind: 'too_late' })
      }
      setOutcome({ kind: 'failed', error })
    },
  })

  return {
    cancel: () => {
      if (sending.current) return
      sending.current = true
      setOutcome(null)
      mutation.mutate(nouvelleCle())
    },
    busy: mutation.isPending,
    outcome,
  }
}

/**
 * Pourquoi le jour n'a pas changé : il est passé (`422`), la session a changé depuis sa lecture (`412`, elle se relit et l'écran
 * montre ce qui est posé), la cuisine a commencé (`409`), ou une panne.
 */
export type DayOutcome = { kind: 'past' | 'stale' | 'too_late' } | { kind: 'failed'; error: Error }

/** « C'est pour quand ? » : le jour prévu, ou aucun, à la version lue. Comme l'annulation : un envoi à la fois, rien avant la réponse. */
export function useDayChange(id: string, onChanged: () => void) {
  const queryClient = useQueryClient()
  const [outcome, setOutcome] = useState<DayOutcome | null>(null)
  const sending = useRef(false)

  const mutation = useMutation<CookingSession, Error, { day: string | null; version: number; key: CleIdempotence }>({
    scope: { id: `session-${id}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: ({ day, version, key }) => patchSessionDay(id, day, version, key),
    onSuccess: (session) => {
      queryClient.setQueryData(sessionOptions(id).queryKey, session)
      void rereadCooking(queryClient, id)
      onChanged()
    },
    onError: (error) => {
      sending.current = false
      if (statusOf(error) === 412) {
        void rereadCooking(queryClient, id)
        return setOutcome({ kind: 'stale' })
      }
      if (codeOf(error) === 'session_etat_incompatible') {
        void rereadCooking(queryClient, id)
        return setOutcome({ kind: 'too_late' })
      }
      if (codeOf(error) === 'jour_passe') return setOutcome({ kind: 'past' })
      setOutcome({ kind: 'failed', error })
    },
  })

  return {
    change: (day: string | null, version: number) => {
      if (sending.current) return
      sending.current = true
      setOutcome(null)
      mutation.mutate({ day, version, key: nouvelleCle() })
    },
    busy: mutation.isPending,
    outcome,
  }
}
