import { createFileRoute, redirect } from '@tanstack/react-router'
import { ErreurApi } from '../api/erreurs'
import { moiOptions } from '../api/ressources/moi'
import { cleConnueIci } from '../entrer/empreinte'
import { PageCle } from '../entrer/PageCle'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/entrer/cle')({
  // Écran sauté (spec « Entrer », § 4.3) quand le navigateur ne sait pas les clés d'accès, ou qu'une clé a déjà été créée ou a servi ici.
  // Sans session (la page ouverte telle quelle), rien à enregistrer : la porte.
  beforeLoad: async ({ context, search }) => {
    if (context.capacite === 'aucune' || cleConnueIci()) throw redirect({ href: search.retour ?? '/accueil', replace: true })
    try {
      await context.queryClient.ensureQueryData(moiOptions)
    } catch (erreur) {
      if (erreur instanceof ErreurApi && erreur.status === 401) throw redirect({ to: '/entrer', search: { retour: search.retour }, replace: true })
      throw erreur
    }
  },
  component: PageDeLaCle,
  head: () => ({ meta: [{ title: navigation.titreCle }] }),
  errorComponent: ErreurRoute,
})

function PageDeLaCle() {
  const { retour } = Route.useSearch()
  return <PageCle retour={retour} />
}
