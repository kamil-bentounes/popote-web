import { createFileRoute, redirect } from '@tanstack/react-router'
import { foyerOptions } from '../api/ressources/foyer'
import { moiOptions } from '../api/ressources/moi'
import { PagePartir } from '../compte/PagePartir'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

/**
 * Sans foyer (« Mon compte » mène alors droit à « Supprimer ton compte »), l'adresse tapée ou le retour arrière après un départ mènent à
 * `/sans-foyer`, qui offre aussi de tout supprimer : jamais d'atterrissage sur un geste sans retour.
 */
export const Route = createFileRoute('/_connecte/compte_/partir')({
  loader: async ({ context }) => {
    if (!(await context.queryClient.ensureQueryData(moiOptions)).household) throw redirect({ to: '/sans-foyer', replace: true })
    await context.queryClient.ensureQueryData(foyerOptions)
  },
  component: PagePartir,
  head: () => ({ meta: [{ title: navigation.titrePartir }] }),
  errorComponent: ErreurRoute,
})
