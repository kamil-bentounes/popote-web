import { createFileRoute, notFound, rootRouteId, useLocation, useNavigate, useRouter } from '@tanstack/react-router'
import { weekOptions } from '../api/ressources/week'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'
import { useWideScreen } from '../ui/useWideScreen'
import { DayPanel, DayScreen } from '../week/day/DayScreen'
import { isDay, offsetFrom } from '../week/days'

/** Tout jour passé se lit, aujourd'hui, et les 6 jours à venir (§ 3). */
const DAYS_AHEAD = 6

/**
 * Le détail d'un jour (§ 6) : une page au téléphone, un panneau par-dessus la semaine sur PC (§ 12). Une adresse qui ne nomme pas un jour
 * du calendrier est une page introuvable, sans appel ; un jour plus loin que la semaine aussi, une fois le jour de l'API connu. `person`
 * dit de qui il s'ouvre (le bilan d'où l'on vient) ; sans lui, de moi.
 */
export const Route = createFileRoute('/_connecte/semaine/jour/$date')({
  validateSearch: (search: Record<string, unknown>): { person?: string } => ({ person: typeof search.person === 'string' ? search.person : undefined }),
  beforeLoad: ({ params }) => {
    if (!isDay(params.date)) throw notFound({ routeId: rootRouteId })
  },
  loader: async ({ context: { queryClient }, params }) => {
    const { today } = await queryClient.ensureQueryData(weekOptions)
    if (offsetFrom(today, params.date) > DAYS_AHEAD) throw notFound({ routeId: rootRouteId })
  },
  component: DayRoute,
  head: () => ({ meta: [{ title: navigation.titreSemaine }] }),
  errorComponent: ErreurRoute,
})

function DayRoute() {
  const { date } = Route.useParams()
  const { person } = Route.useSearch()
  const wide = useWideScreen()
  const fromWeek = useLocation({ select: (location) => location.state.fromWeek === true })
  const router = useRouter()
  const navigate = useNavigate()
  // Ouvert depuis la semaine, le panneau se ferme en revenant en arrière : « Précédent » ne le rouvre pas. Ouvert par son adresse, il cède
  // sa place à la semaine.
  const leave = () => (fromWeek ? router.history.back() : void navigate({ to: '/semaine', replace: true }))
  // Une autre adresse rouvre le jour sur la personne qu'elle nomme.
  const key = `${date} ${person ?? ''}`
  return wide ? <DayPanel key={key} date={date} person={person} onLeave={leave} /> : <DayScreen key={key} date={date} person={person} />
}
