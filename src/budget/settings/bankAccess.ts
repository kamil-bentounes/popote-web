import { useQueryClient } from '@tanstack/react-query'
import type { RefObject } from 'react'
import { disconnect, fetchFreshBankConnections, type BankConnection } from '../../api/ressources/budget-bank'
import { budgetSettings } from '../../textes/budget-settings'
import { formatInstantDay } from '../calendar'
import { useSettingsWrite } from './useSettingsWrite'

/** « Accès donné jusqu'au 12 mai 2027. », ou qu'il s'est arrêté ; rien sans date. */
export function validity(stopped: boolean, validUntil: string | null): string | null {
  if (stopped) return budgetSettings.stopped
  return validUntil === null ? null : budgetSettings.grantedUntil(formatInstantDay(validUntil))
}

/**
 * Débrancher un accès, à la version lue (spec du monde Budget, § 11.4 et § 11.6). Sans réponse, la relecture des accès dit s'il
 * est parti ; fini, le focus va à `summary`, la ligne relue, qui dit pourquoi ses boutons sont partis.
 */
export function useDisconnect(summary: RefObject<HTMLElement | null>) {
  const queryClient = useQueryClient()
  return useSettingsWrite<BankConnection>({
    scope: 'budget-settings-bank',
    write: disconnect,
    landed: async (connection) => !(await fetchFreshBankConnections(queryClient)).items.some((item) => item.id === connection.id),
    // Débrancher un accès déjà débranché rend `204` : l'envoi se rejoue sans risque.
    replayable: true,
    onFinished: () => summary.current?.focus(),
  })
}
