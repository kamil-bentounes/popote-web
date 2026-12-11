import { createFileRoute } from '@tanstack/react-router'
import { budgetOptions } from '../api/ressources/budget'
import { BudgetScreen } from '../budget/BudgetScreen'
import { ErreurRoute } from '../etats/ErreurRoute'
import { budgetTitles } from '../textes/budget-titles'

export const Route = createFileRoute('/_connecte/budget/')({
  // Sans attendre : l'écran pose ses formes vides avant la réponse. « Réessayer » (qui recharge la route) relance aussi la lecture.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(budgetOptions)
  },
  component: BudgetScreen,
  head: () => ({ meta: [{ title: budgetTitles.budget }] }),
  errorComponent: ErreurRoute,
})
