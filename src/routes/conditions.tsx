import { createFileRoute } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { TermsScreen } from '../legal/TermsScreen'
import { navigation } from '../textes/navigation'

/** `/conditions`, une route publique : son adresse est déclarée chez des tiers (Enable Banking), elle ne change plus. */
export const Route = createFileRoute('/conditions')({
  component: TermsScreen,
  head: () => ({ meta: [{ title: navigation.titreConditions }] }),
  errorComponent: ErreurRoute,
})
