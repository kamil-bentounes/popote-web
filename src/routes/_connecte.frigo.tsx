import { createFileRoute, Outlet } from '@tanstack/react-router'
import { fridgeOptions } from '../api/ressources/fridge'
import { ErreurRoute } from '../etats/ErreurRoute'
import { arrivalOf, fridgeSearch } from '../fridge/arrival'
import { FridgeScreen } from '../fridge/FridgeScreen'
import { navigation } from '../textes/navigation'

/** Le frigo, et par-dessus lui la fiche d'un plat (`/frigo/plat/:id`) : il reste monté sous la fiche, sur son onglet, avec son arrivée. */
export const Route = createFileRoute('/_connecte/frigo')({
  validateSearch: fridgeSearch,
  loaderDeps: ({ search }) => ({ arrival: arrivalOf(search) }),
  // Sans attendre : l'écran pose ses formes vides avant la réponse. « Réessayer » (qui recharge la route) relance aussi la lecture.
  loader: ({ context, deps }) => {
    void context.queryClient.prefetchQuery(fridgeOptions(deps.arrival))
  },
  component: FridgeRoute,
  head: () => ({ meta: [{ title: navigation.titreFrigo }] }),
  errorComponent: ErreurRoute,
})

function FridgeRoute() {
  return (
    <>
      <FridgeScreen arrival={arrivalOf(Route.useSearch())} />
      <Outlet />
    </>
  )
}
