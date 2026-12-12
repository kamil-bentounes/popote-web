import { createFileRoute } from '@tanstack/react-router'
import { cookingStateOptions } from '../api/ressources/cooking'
import { CookingScreen } from '../cooking/CookingScreen'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/cuisiner/')({
  // Sans attendre : Popote, sa bulle et « Nouvelle session » s'affichent avant la réponse.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(cookingStateOptions)
  },
  component: CookingScreen,
  head: () => ({ meta: [{ title: navigation.titreCuisiner }] }),
  errorComponent: ErreurRoute,
})
