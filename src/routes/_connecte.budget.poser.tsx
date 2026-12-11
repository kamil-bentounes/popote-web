import { createFileRoute } from '@tanstack/react-router'
import { setupOptions } from '../api/ressources/budget-setup'
import { SetupScreen } from '../budget/setup/SetupScreen'
import { ErreurRoute } from '../etats/ErreurRoute'
import { budgetTitles } from '../textes/budget-titles'

export const Route = createFileRoute('/_connecte/budget/poser')({
  // Sans attendre, comme l'écran Budget : les étapes et Popote se posent avant la réponse.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(setupOptions)
  },
  component: SetupScreen,
  head: () => ({ meta: [{ title: budgetTitles.setup }] }),
  errorComponent: ErreurRoute,
})
