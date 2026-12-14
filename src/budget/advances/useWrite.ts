import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi, ErreurReseau } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import { delaiDeReprise, reessaie } from '../../api/reprises'
import { useEnLigne } from '../../etats/reseau'

/**
 * Un refus que rejouer ne changerait pas : pas le droit, introuvable, déjà traité ou le point du mois validé, expiré, une version
 * périmée, une action hors de la liste.
 */
const FINAL: ReadonlySet<number> = new Set([403, 404, 409, 410, 412, 422])

/** `uncertain` : aucune réponse après les reprises ; `refused` : une erreur que rejouer peut guérir ; `final` : un refus qui restera. */
export type Failure = 'uncertain' | 'refused' | 'final'

interface Attempt<Input> {
  input: Input
  key: CleIdempotence
}

/**
 * Une écriture d'un geste (valider un bloc, confirmer, annuler, répondre) : un seul envoi à la fois, et plus aucun une fois faite :
 * un double appui n'agit qu'une fois. La clé est gardée d'un essai à l'autre : « Réessayer » après une réponse perdue rejoue la même
 * écriture, que l'API reconnaît, sans second effet. Rien ne s'écrit dans le cache : ce qui a changé se relit, et un refus définitif
 * (l'autre a déjà répondu, l'avance n'existe plus) fait relire le budget, que l'écran montrait périmé. `onDone` rend `'again'` quand
 * la réponse appelle un autre envoi (une charge du même nom déjà là) : le suivant part alors, avec une clé neuve.
 */
export function useWrite<Input, Output>(
  name: string,
  write: (input: Input, key: CleIdempotence) => Promise<Output>,
  onDone: (output: Output, input: Input) => 'again' | void,
) {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const [failure, setFailure] = useState<{ status: Failure; attempt: Attempt<Input> } | null>(null)
  // Posé au premier appui, avant tout rendu : un second appui aussitôt après ne part pas.
  const sending = useRef(false)

  const mutation = useMutation<Output, Error, Attempt<Input>>({
    mutationKey: ['budget-advances', name],
    scope: { id: `budget-advances-${name}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: ({ input, key }) => write(input, key),
    onSuccess: (output, { input }) => {
      if (onDone(output, input) === 'again') sending.current = false
    },
    onError: (error, attempt) => {
      sending.current = false
      const status: Failure = error instanceof ErreurReseau ? 'uncertain' : error instanceof ErreurApi && FINAL.has(error.status) ? 'final' : 'refused'
      setFailure({ status, attempt })
      if (status === 'final') void queryClient.invalidateQueries({ queryKey: ['budget'] })
    },
  })

  const send = (attempt: Attempt<Input>) => {
    if (sending.current) return
    sending.current = true
    setFailure(null)
    mutation.mutate(attempt)
  }

  return {
    failure: failure?.status,
    busy: mutation.isPending,
    pending: !online && mutation.isPaused,
    start: (input: Input) => send({ input, key: nouvelleCle() }),
    retry: () => {
      if (failure) send(failure.attempt)
    },
  }
}
