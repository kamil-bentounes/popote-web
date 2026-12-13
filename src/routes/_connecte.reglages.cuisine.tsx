import { createFileRoute } from '@tanstack/react-router'
import { foodsOptions } from '../api/ressources/foods'
import { kitchenOptions, placementOptions } from '../api/ressources/kitchen'
import { rememberedOptions } from '../api/ressources/remembered'
import { ErreurRoute } from '../etats/ErreurRoute'
import { KitchenScreen } from '../settings/kitchen/KitchenScreen'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/reglages/cuisine')({
  loader: ({ context }) => {
    // « Ce que j'ai retenu » se lit à part : son échec ne doit pas emporter la cuisine, il le dit dans sa carte.
    void context.queryClient.prefetchQuery(rememberedOptions)
    return Promise.all([
      context.queryClient.ensureQueryData(kitchenOptions),
      context.queryClient.ensureQueryData(placementOptions),
      context.queryClient.ensureQueryData(foodsOptions),
    ])
  },
  component: KitchenScreen,
  head: () => ({ meta: [{ title: navigation.titreCuisine }] }),
  errorComponent: ErreurRoute,
})
