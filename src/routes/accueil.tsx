import { createFileRoute, redirect } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

// L'ancienne adresse de l'accueil (fondation, F5b) : un lien gardé ou un favori y mène encore.
export const Route = createFileRoute('/accueil')({
  beforeLoad: () => {
    throw redirect({ to: '/', replace: true })
  },
  head: () => ({ meta: [{ title: navigation.titreAccueil }] }),
  errorComponent: ErreurRoute,
})
