import { createFileRoute, redirect } from '@tanstack/react-router'
import { CLE_DU_VERDICT, verdictDuLienOptions } from '../api/ressources/lien-d-invitation'
import { jetonDInvitation, retiensLeJeton } from '../entrer/jeton-d-invitation'
import { PageInvitation } from '../entrer/PageInvitation'
import { ErreurRoute } from '../etats/ErreurRoute'
import { invitation } from '../textes/invitation'

/**
 * `/invitation#<jeton>` (spec « Entrer », § 4.7), une route publique : la personne invitée n'a pas encore de compte. Le jeton est lu dans le
 * fragment, gardé en mémoire, puis retiré de l'adresse (remplacée, pas empilée) : il ne reste ni dans l'historique, ni dans un favori, ni
 * dans une capture de la barre d'adresse.
 */
export const Route = createFileRoute('/invitation')({
  beforeLoad: ({ context, location }) => {
    if (location.hash === '') return
    retiensLeJeton(location.hash)
    // Un autre lien ouvert dans la même page : le verdict du précédent ne vaut pas pour lui.
    context.queryClient.removeQueries({ queryKey: CLE_DU_VERDICT })
    throw redirect({ to: '/invitation', replace: true })
  },
  loader: ({ context }) => {
    const jeton = jetonDInvitation()
    if (jeton === undefined) return { issue: 'morte' } as const
    return context.queryClient.ensureQueryData(verdictDuLienOptions(jeton))
  },
  component: PageDeLInvitation,
  head: () => ({ meta: [{ title: invitation.titreRejoindre }] }),
  errorComponent: ErreurRoute,
})

function PageDeLInvitation() {
  return <PageInvitation verdict={Route.useLoaderData()} />
}
