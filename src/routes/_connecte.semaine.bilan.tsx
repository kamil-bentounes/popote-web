import { createFileRoute } from '@tanstack/react-router'
import { weekOptions } from '../api/ressources/week'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'
import { ReviewScreen } from '../week/review/ReviewScreen'

/** La semaine en chiffres (§ 7). La semaine dit qui est du foyer ; le bilan se lit ensuite, pour la personne et la période choisies. */
export const Route = createFileRoute('/_connecte/semaine/bilan')({
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(weekOptions)
  },
  component: ReviewScreen,
  head: () => ({ meta: [{ title: navigation.titreBilan }] }),
  errorComponent: ErreurRoute,
})
