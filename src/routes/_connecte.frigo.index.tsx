import { createFileRoute } from '@tanstack/react-router'
import { fridgeOptions, type Arrival } from '../api/ressources/fridge'
import { ErreurRoute } from '../etats/ErreurRoute'
import { FridgeScreen } from '../fridge/FridgeScreen'
import { navigation } from '../textes/navigation'

/** Le rappel « À sortir » (§ 13) ouvre `/frigo?depuis=rappel-a-sortir` : tout autre `depuis` est une arrivée ordinaire. */
const arrivalOf = (from: 'rappel-a-sortir' | undefined): Arrival => (from === 'rappel-a-sortir' ? 'take_out_reminder' : null)

export const Route = createFileRoute('/_connecte/frigo/')({
  validateSearch: (search: Record<string, unknown>): { depuis?: 'rappel-a-sortir' } => ({
    depuis: search.depuis === 'rappel-a-sortir' ? 'rappel-a-sortir' : undefined,
  }),
  loaderDeps: ({ search }) => ({ arrival: arrivalOf(search.depuis) }),
  // Sans attendre : l'écran pose ses formes vides avant la réponse. « Réessayer » (qui recharge la route) relance aussi la lecture.
  loader: ({ context, deps }) => {
    void context.queryClient.prefetchQuery(fridgeOptions(deps.arrival))
  },
  component: FridgeRoute,
  head: () => ({ meta: [{ title: navigation.titreFrigo }] }),
  errorComponent: ErreurRoute,
})

function FridgeRoute() {
  return <FridgeScreen arrival={arrivalOf(Route.useSearch().depuis)} />
}
