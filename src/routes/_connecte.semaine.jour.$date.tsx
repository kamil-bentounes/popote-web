import { createFileRoute, notFound, rootRouteId, useLocation, useNavigate, useRouter } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'
import { useWideScreen } from '../ui/useWideScreen'
import { DayPanel, DayScreen } from '../week/day/DayScreen'
import { isDay } from '../week/days'

/**
 * Le détail d'un jour (§ 6) : une page au téléphone, un panneau par-dessus la semaine sur PC (§ 12). Une adresse qui ne nomme pas un jour
 * du calendrier est une page introuvable, sans appel.
 */
export const Route = createFileRoute('/_connecte/semaine/jour/$date')({
  beforeLoad: ({ params }) => {
    if (!isDay(params.date)) throw notFound({ routeId: rootRouteId })
  },
  component: DayRoute,
  head: () => ({ meta: [{ title: navigation.titreSemaine }] }),
  errorComponent: ErreurRoute,
})

function DayRoute() {
  const { date } = Route.useParams()
  const wide = useWideScreen()
  const fromWeek = useLocation({ select: (location) => location.state.fromWeek === true })
  const router = useRouter()
  const navigate = useNavigate()
  // Ouvert depuis la semaine, le panneau se ferme en revenant en arrière : « Précédent » ne le rouvre pas. Ouvert par son adresse, il cède
  // sa place à la semaine.
  const leave = () => (fromWeek ? router.history.back() : void navigate({ to: '/semaine', replace: true }))
  return wide ? <DayPanel key={date} date={date} onLeave={leave} /> : <DayScreen key={date} date={date} />
}
