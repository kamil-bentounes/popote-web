import { createFileRoute, redirect } from '@tanstack/react-router'
import { foyerOptions } from '../api/ressources/foyer'
import { moiOptions } from '../api/ressources/moi'
import { ErreurRoute } from '../etats/ErreurRoute'
import { PageRetirer } from '../foyer/PageRetirer'
import { navigation } from '../textes/navigation'

/**
 * Seul le responsable retire, et seulement l'autre personne de son foyer : toute autre adresse (un membre, soi-même, une personne hors du
 * foyer) ramène au foyer. L'API refuse de même ; la route évite d'offrir un geste qui ne peut qu'échouer.
 */
export const Route = createFileRoute('/_connecte/foyer_/retirer/$id')({
  loader: async ({ context, params }) => {
    if ((await context.queryClient.ensureQueryData(moiOptions)).role !== 'owner') throw redirect({ to: '/foyer', replace: true })
    const membre = (await context.queryClient.ensureQueryData(foyerOptions)).members.find((un) => un.id === params.id && !un.is_me)
    if (!membre) throw redirect({ to: '/foyer', replace: true })
    return membre
  },
  component: function Retirer() {
    return <PageRetirer membre={Route.useLoaderData()} />
  },
  head: () => ({ meta: [{ title: navigation.titreRetirer }] }),
  errorComponent: ErreurRoute,
})
