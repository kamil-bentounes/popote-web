import { createFileRoute } from '@tanstack/react-router'
import { foyerOptions } from '../api/ressources/foyer'
import { memberGoalsOptions } from '../api/ressources/goals'
import { ErreurRoute } from '../etats/ErreurRoute'
import { MemberGoalsScreen } from '../settings/goals/MemberGoalsScreen'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/reglages/objectifs_/$memberId')({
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
