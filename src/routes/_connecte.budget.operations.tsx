import { createFileRoute } from '@tanstack/react-router'
import { choicesOptions, toSortOptions, validatedOptions } from '../api/ressources/budget-operations'
import { OperationsScreen } from '../budget/operations/OperationsScreen'
import { ErreurRoute } from '../etats/ErreurRoute'
import { operations } from '../textes/budget-operations'

export const Route = createFileRoute('/_connecte/budget/operations')({
  // Sans attendre : la bulle dit qu'elle lit avant la réponse. « Réessayer » (qui recharge la route) relance aussi les lectures.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(toSortOptions)
    void context.queryClient.prefetchQuery(validatedOptions)
    void context.queryClient.prefetchQuery(choicesOptions)
  },
  component: OperationsScreen,
  head: () => ({ meta: [{ title: operations.pageTitle }] }),
  errorComponent: ErreurRoute,
})
