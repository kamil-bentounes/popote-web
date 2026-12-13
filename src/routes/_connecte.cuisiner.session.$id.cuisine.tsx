import { createFileRoute } from '@tanstack/react-router'
import { isMyGuest, kitchenOptions } from '../api/ressources/cooking-kitchen'
import { foyerOptions } from '../api/ressources/foyer'
import { KitchenScreen } from '../cooking/KitchenScreen'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/cuisiner/session/$id/cuisine')({
  // L'écran du cuisinier, les membres du foyer et les cartes des cuisiniers sans compte ajoutés ici sont lus avant l'écran : les cartes
  // se posent d'un coup. Celle d'un invité qui ne se lit pas n'empêche pas l'écran : sa carte vient alors de l'écran du cuisinier.
  loader: async ({ context: { queryClient }, params }) => {
    const [mine] = await Promise.all([queryClient.ensureQueryData(kitchenOptions(params.id, null)), queryClient.ensureQueryData(foyerOptions)])
    await Promise.all(mine.kitchen.others.filter(isMyGuest).map((cook) => queryClient.prefetchQuery(kitchenOptions(params.id, cook.cook_id))))
  },
  component: KitchenScreen,
  head: () => ({ meta: [{ title: navigation.titreEnCuisine }] }),
  errorComponent: ErreurRoute,
})
