import { createFileRoute, notFound, rootRouteId, useLocation, useNavigate, useRouter } from '@tanstack/react-router'
import { dishOptions } from '../api/ressources/dish'
import { foyerOptions } from '../api/ressources/foyer'
import { ErreurRoute } from '../etats/ErreurRoute'
import { arrivalOf } from '../fridge/arrival'
import { DishSheet } from '../fridge/dish/DishSheet'
import { navigation } from '../textes/navigation'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** La fiche d'un plat (§ 9), en feuille par-dessus le frigo. Une adresse qui ne nomme pas un plat est une page introuvable, sans appel. */
export const Route = createFileRoute('/_connecte/frigo/plat/$dishId')({
  beforeLoad: ({ params }) => {
    if (!UUID.test(params.dishId)) throw notFound({ routeId: rootRouteId })
  },
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(dishOptions(params.dishId))
    void context.queryClient.prefetchQuery(foyerOptions)
  },
  component: DishRoute,
  head: () => ({ meta: [{ title: navigation.titreFrigo }] }),
  errorComponent: ErreurRoute,
})

function DishRoute() {
  const { dishId } = Route.useParams()
  const search = Route.useSearch()
  const fromFridge = useLocation({ select: (location) => location.state.fromFridge === true })
  // Une entrée d'historique écrite avant que la semaine dise quoi congeler garde `true` : sans ce choix, la fiche s'ouvre sur ses gestes.
  const freezeFree = useLocation({ select: (location) => (typeof location.state.freezeFree === 'object' ? location.state.freezeFree : null) })
  const router = useRouter()
  const navigate = useNavigate()
  // Ouverte depuis sa carte, la fiche se ferme en revenant en arrière : « Précédent » ne la rouvre pas. Ouverte par son adresse,
  // elle cède sa place au frigo.
  const leave = () => (fromFridge ? router.history.back() : void navigate({ to: '/frigo', search, replace: true }))
  return <DishSheet key={dishId} dishId={dishId} arrival={arrivalOf(search)} freezeFree={freezeFree} onLeave={leave} />
}
