import { createFileRoute } from '@tanstack/react-router'
import { budgetOptions } from '../api/ressources/budget'
import { toSortOptions, validatedOptions } from '../api/ressources/budget-operations'
import { OperationsScreen } from '../budget/operations/OperationsScreen'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/budget/operations')({
  // Sans attendre : la bulle dit qu'elle lit avant la réponse. « Réessayer » (qui recharge la route) relance aussi les lectures. Les
  // validées se lisent dans le mois ouvert du budget, que son état donne.
  loader: ({ context: { queryClient } }) => {
    void queryClient.prefetchQuery(toSortOptions)
    void queryClient
      .fetchQuery(budgetOptions)
      .then(({ month }) => queryClient.prefetchQuery(validatedOptions(month)))
      .catch(() => undefined)
  },
  component: OperationsScreen,
  head: () => ({ meta: [{ title: navigation.titreARanger }] }),
  errorComponent: ErreurRoute,
})
