import { createFileRoute } from '@tanstack/react-router'
import { shoppingListOptions } from '../api/ressources/shopping'
import { ErreurRoute } from '../etats/ErreurRoute'
import { ShoppingScreen } from '../shopping/ShoppingScreen'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/courses')({
  // Sans attendre : Popote, sa bulle et le titre s'affichent avant la réponse.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(shoppingListOptions)
  },
  component: ShoppingScreen,
  head: () => ({ meta: [{ title: navigation.titreCourses }] }),
  errorComponent: ErreurRoute,
})
