import { createFileRoute } from '@tanstack/react-router'
import { householdOptions } from '../api/ressources/household-settings'
import { ErreurRoute } from '../etats/ErreurRoute'
import { HouseholdScreen } from '../settings/household/HouseholdScreen'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/reglages/foyer')({
  loader: ({ context: { queryClient } }) => queryClient.ensureQueryData(householdOptions),
  component: HouseholdScreen,
  head: () => ({ meta: [{ title: navigation.titreReglagesFoyer }] }),
  errorComponent: ErreurRoute,
})
