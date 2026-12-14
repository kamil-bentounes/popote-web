import { createFileRoute, useLocation, useNavigate, useRouter } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { AddSheet } from '../fridge/add/AddSheet'
import { arrivalOf } from '../fridge/arrival'
import { navigation } from '../textes/navigation'

/** Ajouter (§ 11), en feuille par-dessus le frigo : rien n'est lu avant qu'on choisisse comment ajouter. */
export const Route = createFileRoute('/_connecte/frigo/ajouter')({
  component: AddRoute,
  head: () => ({ meta: [{ title: navigation.titreFrigo }] }),
  errorComponent: ErreurRoute,
})

function AddRoute() {
  const search = Route.useSearch()
  const fromFridge = useLocation({ select: (location) => location.state.fromFridge === true })
  const router = useRouter()
  const navigate = useNavigate()
  // Ouverte depuis le « + », la feuille se ferme en revenant en arrière : « Précédent » ne la rouvre pas. Ouverte par son adresse,
  // elle cède sa place au frigo.
  const leave = () => (fromFridge ? router.history.back() : void navigate({ to: '/frigo', search, replace: true }))
  return <AddSheet arrival={arrivalOf(search)} onLeave={leave} />
}
