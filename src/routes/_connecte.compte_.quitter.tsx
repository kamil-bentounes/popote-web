import { createFileRoute, redirect } from '@tanstack/react-router'
import { autreMembre, foyerOptions } from '../api/ressources/foyer'
import { moiOptions } from '../api/ressources/moi'
import { PageQuitter } from '../compte/PageQuitter'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

/** Quitter demande un foyer, et quelqu'un pour le garder : seule dedans, la personne revient à « Tu pars ? », qui ne lui offre que de tout supprimer. */
export const Route = createFileRoute('/_connecte/compte_/quitter')({
  loader: async ({ context }) => {
    if (!(await context.queryClient.ensureQueryData(moiOptions)).household) throw redirect({ to: '/sans-foyer', replace: true })
    if (!autreMembre(await context.queryClient.ensureQueryData(foyerOptions))) throw redirect({ to: '/compte/partir', replace: true })
  },
  component: PageQuitter,
  head: () => ({ meta: [{ title: navigation.titreQuitter }] }),
  errorComponent: ErreurRoute,
})
