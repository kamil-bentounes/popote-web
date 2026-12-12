import { createFileRoute } from '@tanstack/react-router'
import { autreMembre, foyerOptions } from '../api/ressources/foyer'
import { invitationsOptions } from '../api/ressources/invitations'
import { moiOptions } from '../api/ressources/moi'
import { PageSupprimer } from '../compte/PageSupprimer'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

/**
 * Sortie de « Mon compte » sans y être imbriquée (`compte_`) : la page remplace « Mon compte », elle ne s'y pose pas. Les lignes d'effet
 * disent ce que devient le foyer : il se lit d'abord, et ses invitations quand on y est seule.
 */
export const Route = createFileRoute('/_connecte/compte_/supprimer')({
  loader: async ({ context: { queryClient } }) => {
    if (!(await queryClient.ensureQueryData(moiOptions)).household) return
    if (autreMembre(await queryClient.ensureQueryData(foyerOptions)) === undefined) await queryClient.ensureQueryData(invitationsOptions)
  },
  component: PageSupprimer,
  head: () => ({ meta: [{ title: navigation.titreSupprimer }] }),
  errorComponent: ErreurRoute,
})
