import { useQueries, useQueryClient } from '@tanstack/react-query'
import type { Operation } from '../../api/ressources/budget-operations'
import { suggestionOptions } from '../../api/ressources/budget-personal'

/**
 * L'opération à qui Popote demande « Je l'ajoute à tes charges ? », une seule à la fois dans l'ordre de l'écran : neuf formulaires
 * empilés rendraient la liste illisible. Demander une suggestion l'ouvre en base : celle d'après ne se demande qu'une fois celle-ci
 * écartée, validée ou en échec.
 */
export function useSuggestionTurn(candidates: readonly Operation[]): string | undefined {
  const queryClient = useQueryClient()
  const current = candidates.find((operation) => {
    const known = queryClient.getQueryState(suggestionOptions(operation.id).queryKey)
    return known?.status !== 'error' && (known?.data === undefined || known.data.state === 'open')
  })
  // Suivre la suggestion en cours relit le tour quand elle se répond.
  useQueries({ queries: (current === undefined ? [] : [current]).map((operation) => suggestionOptions(operation.id)) })
  return current?.id
}
