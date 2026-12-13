import { createFileRoute, notFound, rootRouteId } from '@tanstack/react-router'
import { weekOptions } from '../api/ressources/week'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'
import { DayScreen } from '../week/day/DayScreen'
import { isDay } from '../week/days'

/** Le détail d'un jour (§ 6). Une adresse qui ne nomme pas un jour du calendrier est une page introuvable, sans appel. */
export const Route = createFileRoute('/_connecte/semaine/jour/$date')({
  beforeLoad: ({ params }) => {
    if (!isDay(params.date)) throw notFound({ routeId: rootRouteId })
  },
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(weekOptions)
  },
  component: DayRoute,
  head: () => ({ meta: [{ title: navigation.titreSemaine }] }),
  errorComponent: ErreurRoute,
})

function DayRoute() {
  const { date } = Route.useParams()
  return <DayScreen key={date} date={date} />
}
