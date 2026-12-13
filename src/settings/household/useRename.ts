import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { estRefus } from '../../api/erreurs'
import { nouvelleCle } from '../../api/idempotence'
import { foyerOptions } from '../../api/ressources/foyer'
import { householdOptions, patchHouseholdName, type Household, type RenameVariables } from '../../api/ressources/household-settings'
import { delaiDeReprise, optionsEcriture } from '../../api/reprises'
import { isUncertain } from '../../today/uncertain'

type Attempt = Omit<RenameVariables, 'signal'>

export interface RenameOutcome {
  /** Le nom écrit, nul s'il a été effacé. */
  onRenamed: (customName: string | null) => void
  /** L'autre a renommé le foyer entre-temps (`412`) : rien n'est écrit, le foyer relu est à l'écran. */
  onStale: () => void
}

/**
 * Le renommage du foyer, sur la version du nom lue. Un renommage est un nom, sa version et sa clé : après une réponse incertaine
 * (réseau, amont absent), « Enregistrer » le rejoue tel quel, et l'API le reconnaît s'il était passé. Un refus l'oublie.
 */
export function useRename(nameVersion: number) {
  const queryClient = useQueryClient()
  const mutation = useMutation({
    ...optionsEcriture(patchHouseholdName),
    retryDelay: delaiDeReprise,
    // Le préfixe `['foyer']` : l'en-tête des réglages relit aussi le nom.
    onSettled: () => queryClient.invalidateQueries({ queryKey: foyerOptions.queryKey }),
  })
  const attempt = useRef<Attempt>(undefined)
  const controller = useRef<AbortController>(undefined)
  // L'état de la mutation n'est vu qu'au rendu suivant : deux appuis dans la même image passeraient tous deux sans cette garde.
  const busy = useRef(false)
  const [failure, setFailure] = useState<Error>()

  const rename = (customName: string | null, { onRenamed, onStale }: RenameOutcome) => {
    if (busy.current) return
    const previous = attempt.current
    const sent = previous?.customName === customName && previous.nameVersion === nameVersion ? previous : { customName, nameVersion, cle: nouvelleCle() }
    attempt.current = sent
    const abort = new AbortController()
    controller.current = abort
    busy.current = true
    setFailure(undefined)
    mutation.mutate(
      { ...sent, signal: abort.signal },
      {
        onSuccess: ({ custom_name, name_version }) => {
          attempt.current = undefined
          busy.current = false
          queryClient.setQueryData(householdOptions.queryKey, (household?: Household) => household && { ...household, custom_name, name_version })
          onRenamed(custom_name)
        },
        onError: async (error) => {
          if (!isUncertain(error)) attempt.current = undefined
          if (estRefus(error, 412, 'precondition_echouee')) {
            await queryClient.refetchQueries({ queryKey: householdOptions.queryKey })
            onStale()
          } else setFailure(error)
          busy.current = false
        },
      },
    )
  }

  return {
    rename,
    /** Le renommage qui part, sans réponse encore. */
    pending: mutation.isPending ? mutation.variables : undefined,
    /** Hors ligne : le renommage attend le réseau. */
    paused: mutation.isPaused,
    failure,
    /** Oublie le dernier refus (le champ qui se rouvre repart à neuf). */
    dismiss: () => setFailure(undefined),
    /** Retire le renommage qui attend : il ne partira pas. Le foyer est relu, au cas où il serait passé avant. */
    withdraw: () => {
      controller.current?.abort()
      mutation.reset()
      busy.current = false
      setFailure(undefined)
      void queryClient.invalidateQueries({ queryKey: householdOptions.queryKey })
    },
  }
}
