import { createFileRoute } from '@tanstack/react-router'
import { PageSupprimer } from '../compte/PageSupprimer'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

/** Sortie de « Mon compte » sans y être imbriquée (`compte_`) : la page remplace « Mon compte », elle ne s'y pose pas. */
export const Route = createFileRoute('/_connecte/compte_/supprimer')({
  component: PageSupprimer,
  head: () => ({ meta: [{ title: navigation.titreSupprimer }] }),
  errorComponent: ErreurRoute,
})
