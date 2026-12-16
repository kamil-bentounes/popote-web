import { createFileRoute } from '@tanstack/react-router'
import { isMyGuest, kitchenOptions } from '../api/ressources/cooking-kitchen'
import { foyerOptions } from '../api/ressources/foyer'
import { keptKitchenOptions, readOf } from '../cooking/kept-kitchen'
import { KitchenScreen } from '../cooking/KitchenScreen'
import { SessionRouteError } from '../cooking/SessionRouteError'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/cuisiner/session/$id/cuisine')({
  // L'écran du cuisinier, les membres du foyer, les cartes des cuisiniers sans compte ajoutés ici et ce que l'appareil garde (la file des
  // gestes) sont lus avant l'écran : les cartes se posent d'un coup. Celle d'un invité qui ne se lit pas n'empêche pas l'écran : sa carte
  // vient alors de l'écran du cuisinier. Rouverte sans réseau, la cuisine est celle que l'appareil a gardée, sans les prénoms (§ 19).
  loader: async ({ context: { queryClient, reopenedKitchen }, params }) => {
    if (reopenedKitchen?.session === params.id) {
      // Une cuisine déjà lue (une navigation dans l'appli, toujours sans réseau) est plus fraîche que celle gardée.
      const { queryKey } = kitchenOptions(params.id, null)
      if (queryClient.getQueryData(queryKey) === undefined) queryClient.setQueryData(queryKey, readOf(reopenedKitchen), { updatedAt: reopenedKitchen.readOn })
      return
    }
    const [mine] = await Promise.all([
      queryClient.ensureQueryData(kitchenOptions(params.id, null)),
      queryClient.ensureQueryData(foyerOptions),
      queryClient.ensureQueryData(keptKitchenOptions(params.id)),
    ])
    await Promise.all(mine.kitchen.others.filter(isMyGuest).map((cook) => queryClient.prefetchQuery(kitchenOptions(params.id, cook.cook_id))))
  },
  component: KitchenScreen,
  head: () => ({ meta: [{ title: navigation.titreEnCuisine }] }),
  errorComponent: SessionRouteError,
})
