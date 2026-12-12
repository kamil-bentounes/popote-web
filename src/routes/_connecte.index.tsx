import { createFileRoute } from '@tanstack/react-router'
import { todayOptions } from '../api/ressources/today'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'
import { HomeScreen } from '../today/HomeScreen'

export const Route = createFileRoute('/_connecte/')({
  // Sans attendre : l'écran pose ses formes vides avant la réponse. « Réessayer » (qui recharge la route) relance aussi la lecture.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(todayOptions)
  },
  component: HomeScreen,
  head: () => ({ meta: [{ title: navigation.titreAujourdhui }] }),
  errorComponent: ErreurRoute,
})
