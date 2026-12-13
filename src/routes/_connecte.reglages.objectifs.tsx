import { createFileRoute } from '@tanstack/react-router'
import { foyerOptions } from '../api/ressources/foyer'
import { myGoalsOptions } from '../api/ressources/goals'
import { ErreurRoute } from '../etats/ErreurRoute'
import { GoalsScreen } from '../settings/goals/GoalsScreen'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/reglages/objectifs')({
  loader: ({ context: { queryClient, inHousehold } }) =>
    Promise.all([queryClient.ensureQueryData(myGoalsOptions), inHousehold ? queryClient.ensureQueryData(foyerOptions) : undefined]),
  component: Goals,
  head: () => ({ meta: [{ title: navigation.titreObjectifs }] }),
  errorComponent: ErreurRoute,
})

function Goals() {
  const { inHousehold } = Route.useRouteContext()
  return <GoalsScreen inHousehold={inHousehold} />
}
