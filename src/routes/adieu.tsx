import { createFileRoute, redirect } from '@tanstack/react-router'
import { adieuAnnonce } from '../compte/adieu'
import { PageAdieu } from '../compte/PageAdieu'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

/** `/adieu`, une route publique : la session est partie avec le compte. Sans suppression faite dans cette page, retour à la porte. */
export const Route = createFileRoute('/adieu')({
  beforeLoad: () => {
    if (!adieuAnnonce()) throw redirect({ to: '/entrer', replace: true })
  },
  component: PageAdieu,
  head: () => ({ meta: [{ title: navigation.titreAdieu }] }),
  errorComponent: ErreurRoute,
})
