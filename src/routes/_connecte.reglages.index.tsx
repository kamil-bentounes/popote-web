import { createFileRoute } from '@tanstack/react-router'
import { householdOptions } from '../api/ressources/household-settings'
import { ErreurRoute } from '../etats/ErreurRoute'
import { SettingsHub } from '../settings/SettingsHub'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/reglages/')({
  // Sans foyer, le foyer n'est pas lu : l'API répondrait `403 aucun_foyer`, qui mène à « /sans-foyer ».
  loader: ({ context: { queryClient, inHousehold } }) => (inHousehold ? queryClient.ensureQueryData(householdOptions) : undefined),
  component: Hub,
  head: () => ({ meta: [{ title: navigation.titreReglages }] }),
  errorComponent: ErreurRoute,
})

function Hub() {
  const { inHousehold } = Route.useRouteContext()
  return <SettingsHub inHousehold={inHousehold} />
}
