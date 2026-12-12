import { createFileRoute } from '@tanstack/react-router'
import { foyerOptions } from '../api/ressources/foyer'
import { memberGoalsOptions } from '../api/ressources/goals'
import { ErreurRoute } from '../etats/ErreurRoute'
import { MemberGoalsScreen } from '../settings/goals/MemberGoalsScreen'
import { settings } from '../textes/settings'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/reglages/objectifs_/$memberId')({
  // Un membre parti, ou qui n'est pas du foyer : l'API répond 404 et l'écran d'erreur ne dit rien de lui.
  loader: async ({ context, params }) => {
    const [household] = await Promise.all([
      context.queryClient.ensureQueryData(foyerOptions),
      context.queryClient.ensureQueryData(memberGoalsOptions(params.memberId)),
    ])
    const member = household.members.find((candidate) => candidate.id === params.memberId)
    return { name: member?.first_name ?? settings.unnamed }
  },
  component: MemberGoals,
  head: ({ loaderData }) => ({ meta: [{ title: loaderData ? navigation.titreObjectifsDe(loaderData.name) : navigation.titreObjectifs }] }),
  errorComponent: ErreurRoute,
})

function MemberGoals() {
  const { memberId } = Route.useParams()
  const { name } = Route.useLoaderData()
  return <MemberGoalsScreen memberId={memberId} name={name} />
}
