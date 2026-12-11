import { createFileRoute } from '@tanstack/react-router'
import { reviewOptions } from '../api/ressources/budget-point'
import { PointScreen } from '../budget/point/PointScreen'
import { ErreurRoute } from '../etats/ErreurRoute'
import { point } from '../textes/budget-point'

export const Route = createFileRoute('/_connecte/budget/point')({
  // Sans attendre : la bulle dit qu'elle lit avant la réponse. Sans point dû (`404`), l'écran renvoie au budget.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(reviewOptions)
  },
  component: PointScreen,
  head: () => ({ meta: [{ title: point.pageTitle }] }),
  errorComponent: ErreurRoute,
})
