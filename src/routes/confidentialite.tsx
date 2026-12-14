import { createFileRoute } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { PrivacyScreen } from '../legal/PrivacyScreen'
import { navigation } from '../textes/navigation'

/** `/confidentialite`, une route publique : son adresse est déclarée chez des tiers (Enable Banking), elle ne change plus. */
export const Route = createFileRoute('/confidentialite')({
  component: PrivacyScreen,
  head: () => ({ meta: [{ title: navigation.titreConfidentialite }] }),
  errorComponent: ErreurRoute,
})
