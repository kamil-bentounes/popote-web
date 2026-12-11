import { createFileRoute } from '@tanstack/react-router'
import { proposalOptions } from '../api/ressources/budget-proposals'
import { setupOptions } from '../api/ressources/budget-setup'
import { SettingsScreen } from '../budget/settings/SettingsScreen'
import { ErreurRoute } from '../etats/ErreurRoute'
import { budgetSettings } from '../textes/budget-settings'

export const Route = createFileRoute('/_connecte/budget/reglages')({
  // Sans attendre, comme l'écran Budget : l'en-tête et Popote se posent avant la réponse.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(setupOptions)
    void context.queryClient.prefetchQuery(proposalOptions)
  },
  component: SettingsScreen,
  head: () => ({ meta: [{ title: budgetSettings.pageTitle }] }),
  errorComponent: ErreurRoute,
})
