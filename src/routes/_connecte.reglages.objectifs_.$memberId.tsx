import { createFileRoute, notFound, redirect, rootRouteId } from '@tanstack/react-router'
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
  // Ses propres objectifs (un lien reçu de l'autre) se règlent sur leur page ; l'API ne les rend pas comme ceux d'un membre. Un membre
  // parti, ou qui n'est pas du foyer : l'API répond 404 et l'écran d'erreur ne dit rien de lui.
  loader: async ({ context: { queryClient }, params }) => {
    const household = await queryClient.ensureQueryData(foyerOptions)
    if (household.members.some((member) => member.is_me && member.id === params.memberId)) throw redirect({ to: '/reglages/objectifs', replace: true })
    await queryClient.ensureQueryData(memberGoalsOptions(params.memberId))
  },
  component: MemberGoals,
  head: () => ({ meta: [{ title: navigation.titreObjectifsDuMembre }] }),
  errorComponent: ErreurRoute,
})

function MemberGoals() {
  const { memberId } = Route.useParams()
  return <MemberGoalsScreen memberId={memberId} />
}
