import { createFileRoute } from '@tanstack/react-router'
import { foodsOptions, kitchenOptions, placementOptions } from '../api/ressources/kitchen'
import { ErreurRoute } from '../etats/ErreurRoute'
import { KitchenScreen } from '../settings/kitchen/KitchenScreen'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/reglages/cuisine')({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(kitchenOptions),
      context.queryClient.ensureQueryData(placementOptions),
      context.queryClient.ensureQueryData(foodsOptions),
    ]),
  component: KitchenScreen,
  head: () => ({ meta: [{ title: navigation.titreCuisine }] }),
  errorComponent: ErreurRoute,
})
