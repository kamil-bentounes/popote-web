import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { ErreurApi } from '../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { createSession, rereadCooking, sessionOptions, type CookingSession } from '../api/ressources/cooking'
import { delaiDeReprise, reessaie } from '../api/reprises'

/**
 * Pourquoi la session ne s'est pas ouverte : le foyer a déjà un menu en cours (`409`, avec son identifiant), le jour demandé est passé
 * (`422`), ou une panne.
 */
export type CreationOutcome = { kind: 'menu_open'; id: string } | { kind: 'past_day' } | { kind: 'failed'; error: Error }

/**
 * Ouvrir une session au menu, pour `requestedDay` s'il y en a un, puis y aller sans garder l'écran des parts dans l'historique : au
 * menu que Popote propose (`propose`), ou à celui qu'on choisit. L'identifiant est tiré une fois pour l'écran : un appui renvoyé après
 * une réponse perdue retrouve la session déjà ouverte au lieu d'en ouvrir une seconde. La clé, elle, est tirée à chaque appui (le
 * corps peut changer : d'autres parts, `reuse` levé, le jour laissé) et garde sa valeur aux reprises. Un jour passé entre-temps est
 * laissé : l'appui suivant ouvre la session sans jour.
 */
export function useSessionCreation(requestedDay: string | null) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [id] = useState(() => crypto.randomUUID())
  const [outcome, setOutcome] = useState<CreationOutcome | null>(null)
  const [day, setDay] = useState(requestedDay)
  // Posé au premier appui, avant tout rendu : un second appui aussitôt après ne part pas. Un refus le lève ; une session ouverte
  // quitte l'écran.
  const sending = useRef(false)

  const mutation = useMutation<CookingSession, Error, { target: number; day: string | null; reuse: boolean; propose: boolean; key: CleIdempotence }>({
    scope: { id: `session-${id}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: ({ target, day, reuse, key }) => createSession(id, target, day, reuse, key),
    onSuccess: (session, { propose }) => {
      queryClient.setQueryData(sessionOptions(id).queryKey, session)
      void rereadCooking(queryClient, id)
      void navigate({ to: '/cuisiner/session/$id/menu', params: { id }, search: propose ? { propose } : {}, replace: true })
    },
    onError: (error) => {
      sending.current = false
      if (error instanceof ErreurApi && error.code === 'session_au_menu_existe' && error.existingId !== undefined)
        return setOutcome({ kind: 'menu_open', id: error.existingId })
      if (error instanceof ErreurApi && error.code === 'jour_passe') {
        setDay(null)
        return setOutcome({ kind: 'past_day' })
      }
      setOutcome({ kind: 'failed', error })
    },
  })

  return {
    create: (target: number, reuse: boolean, propose: boolean) => {
      if (sending.current) return
      sending.current = true
      setOutcome(null)
      mutation.mutate({ target, day, reuse, propose, key: nouvelleCle() })
    },
    busy: mutation.isPending,
    outcome,
  }
}
