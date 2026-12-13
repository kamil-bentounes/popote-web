import { createFileRoute } from '@tanstack/react-router'
import { budgetOptions } from '../api/ressources/budget'
import { catalogOptions, setupOptions } from '../api/ressources/budget-setup'
import { MyAccountScreen } from '../budget/personal/MyAccountScreen'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/budget/perso')({
  // Sans attendre, comme l'écran Budget : l'en-tête et Popote se posent avant la réponse.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(budgetOptions)
    void context.queryClient.prefetchQuery(setupOptions)
    void context.queryClient.prefetchQuery(catalogOptions)
  },
  component: MyAccountScreen,
  head: () => ({ meta: [{ title: navigation.titreMonCompte }] }),
  errorComponent: ErreurRoute,
})
