import { createFileRoute } from '@tanstack/react-router'
import { foodPreferencesOptions } from '../api/ressources/food-preferences'
import { ErreurRoute } from '../etats/ErreurRoute'
import { FoodScreen } from '../settings/food/FoodScreen'
import { navigation } from '../textes/navigation'

// `objectifs_` : la page s'ouvre depuis « Mes objectifs » et la remplace.
export const Route = createFileRoute('/_connecte/reglages/objectifs_/ce-que-je-mange')({
  loader: ({ context: { queryClient } }) => queryClient.ensureQueryData(foodPreferencesOptions),
  component: FoodScreen,
  head: () => ({ meta: [{ title: navigation.titreCeQueJeMange }] }),
  errorComponent: ErreurRoute,
})
