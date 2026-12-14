import { createFileRoute } from '@tanstack/react-router'
import { shoppingListOptions } from '../api/ressources/shopping'
import { ErreurRoute } from '../etats/ErreurRoute'
import { ReceiptScreen } from '../shopping/ReceiptScreen'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/courses_/ticket')({
  // La liste nomme les lignes reconnues ; le ticket s'affiche sans l'attendre.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(shoppingListOptions)
  },
  component: ReceiptScreen,
  head: () => ({ meta: [{ title: navigation.titreTicket }] }),
  errorComponent: ErreurRoute,
})
