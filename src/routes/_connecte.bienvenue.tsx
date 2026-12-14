import { createFileRoute } from '@tanstack/react-router'
import { myGoalsOptions } from '../api/ressources/goals'
import { PageBienvenue } from '../entrer/PageBienvenue'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/bienvenue')({
  // Sans `ensure` : une panne des objectifs ne doit pas gâcher l'arrivée, la bienvenue s'en passe.
  loader: ({ context }) => context.queryClient.prefetchQuery(myGoalsOptions),
  component: PageBienvenue,
  head: () => ({ meta: [{ title: navigation.titreBienvenue }] }),
  errorComponent: ErreurRoute,
})
