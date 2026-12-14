import { createFileRoute } from '@tanstack/react-router'
import { budgetOptions } from '../api/ressources/budget'
import { leftoverOptions } from '../api/ressources/budget-leftover'
import { PointScreen } from '../budget/point/PointScreen'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/budget/point')({
  // Sans attendre : la bulle dit qu'elle lit avant la réponse. Le budget dit quel point est dû, le reste quel mois sa question
  // couvre ; sans point dû, l'écran renvoie au budget.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(budgetOptions)
    void context.queryClient.prefetchQuery(leftoverOptions)
  },
  component: PointScreen,
  head: () => ({ meta: [{ title: navigation.titrePoint }] }),
  errorComponent: ErreurRoute,
})
