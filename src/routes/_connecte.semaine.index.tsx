import { createFileRoute } from '@tanstack/react-router'
import { weekOptions } from '../api/ressources/week'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'
import { WeekScreen } from '../week/WeekScreen'

export const Route = createFileRoute('/_connecte/semaine/')({
  // Sans attendre : l'écran pose ses formes vides avant la réponse. « Réessayer » (qui recharge la route) relance aussi la lecture.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(weekOptions)
  },
  component: WeekScreen,
  head: () => ({ meta: [{ title: navigation.titreSemaine }] }),
  errorComponent: ErreurRoute,
})
