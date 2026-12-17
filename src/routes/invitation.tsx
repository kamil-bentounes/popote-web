import { createFileRoute, redirect } from '@tanstack/react-router'
import { CLE_DU_VERDICT, verdictDuLienOptions } from '../api/ressources/lien-d-invitation'
import { jetonDInvitation, retiensLeJeton } from '../entrer/jeton-d-invitation'
import { PageInvitation } from '../entrer/PageInvitation'
import { ErreurRoute } from '../etats/ErreurRoute'
import { moiDeLaSession } from '../etats/session-vue'
import { navigation } from '../textes/navigation'

/**
 * `/invitation#<jeton>` (spec « Entrer », § 4.7), une route publique : la personne invitée n'a pas encore de compte, ou un compte sans
 * foyer. Le jeton est lu dans le fragment, gardé en mémoire, puis retiré de l'adresse (remplacée, pas empilée) : il ne reste ni dans
 * l'historique, ni dans un favori, ni dans une capture de la barre d'adresse.
 */
export const Route = createFileRoute('/invitation')({
  beforeLoad: ({ context, location }) => {
    if (location.hash === '') return
    retiensLeJeton(location.hash)
    // Un autre lien ouvert dans la même page : le verdict du précédent ne vaut pas pour lui.
    context.queryClient.removeQueries({ queryKey: CLE_DU_VERDICT })
    throw redirect({ to: '/invitation', replace: true })
  },
  loader: async ({ context }) => {
    const jeton = jetonDInvitation()
    const [verdict, moi] = await Promise.all([
      jeton === undefined ? ({ issue: 'morte' } as const) : context.queryClient.ensureQueryData(verdictDuLienOptions(jeton)),
      moiDeLaSession(context.queryClient),
    ])
    // Un membre d'un foyer devant un lien mort (le retour depuis la bienvenue, l'adresse tapée) n'a plus rien à faire ici : il rentre
    // dans l'appli. Sans foyer, l'invitation reste son chemin vers un foyer, et le lien mort se dit.
    if (moi?.household && verdict.issue === 'morte') throw redirect({ to: '/', replace: true })
    return { verdict, avecUnCompte: moi !== null }
  },
  component: PageDeLInvitation,
  head: () => ({ meta: [{ title: navigation.titreRejoindre }] }),
  errorComponent: ErreurRoute,
})

function PageDeLInvitation() {
  const { verdict, avecUnCompte } = Route.useLoaderData()
  return <PageInvitation verdict={verdict} avecUnCompte={avecUnCompte} />
}
