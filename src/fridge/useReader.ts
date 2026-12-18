import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { foyerOptions } from '../api/ressources/foyer'
import type { FridgeBubble } from '../api/ressources/fridge'
import { moiOptions } from '../api/ressources/moi'
import type { Chore } from '../api/ressources/today'
import type { Reader } from './phrases'

/**
 * Qui lit la bulle (`Reader`). L'API sert la même chose à faire aux deux membres : les membres du foyer ne se lisent que quand une
 * question porte sur un repas de l'autre, le seul cas où il faut son prénom.
 */
export function useReader(...said: readonly (Chore | FridgeBubble | null | undefined)[]): Reader {
  // Qui lit ne change pas de la session : la garde tient `moi` à jour, la bulle ne la relit pas (`useMoi` la relirait périmée).
  const { data: moi } = useSuspenseQuery({ ...moiOptions, staleTime: Infinity })
  const aboutTheOther = said.some((chore) => (chore?.kind === 'ask_eaten' || chore?.kind === 'ask_fate') && chore.person_id !== moi.id)
  const members = useQuery({ ...foyerOptions, enabled: aboutTheOther }).data?.members
  return { me: moi.id, members }
}
