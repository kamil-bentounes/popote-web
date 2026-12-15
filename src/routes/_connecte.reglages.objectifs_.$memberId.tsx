import { createFileRoute, notFound, rootRouteId } from '@tanstack/react-router'
import { foyerOptions } from '../api/ressources/foyer'
import { memberGoalsOptions } from '../api/ressources/goals'
import { ErreurRoute } from '../etats/ErreurRoute'
import { MemberGoalsScreen } from '../settings/goals/MemberGoalsScreen'
import { navigation } from '../textes/navigation'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const Route = createFileRoute('/_connecte/reglages/objectifs_/$memberId')({
  // Une adresse qui ne nomme pas un membre est une page introuvable, sans appel.
  beforeLoad: ({ params }) => {
    if (!UUID.test(params.memberId)) throw notFound({ routeId: rootRouteId })
  },
  // Un membre parti, ou qui n'est pas du foyer : l'API répond 404 et l'écran d'erreur ne dit rien de lui.
  loader: ({ context: { queryClient }, params }) =>
    Promise.all([queryClient.ensureQueryData(foyerOptions), queryClient.ensureQueryData(memberGoalsOptions(params.memberId))]),
  component: MemberGoals,
  head: () => ({ meta: [{ title: navigation.titreObjectifsDuMembre }] }),
  errorComponent: ErreurRoute,
})

function MemberGoals() {
  const { memberId } = Route.useParams()
  return <MemberGoalsScreen memberId={memberId} />
}
