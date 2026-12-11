import { createFileRoute, Outlet } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { exigeUneSession } from '../etats/garde-session'
import { navigation } from '../textes/navigation'

/** La porte des écrans connectés : une route sans chemin dont toute route enfant a besoin d'une session (`exigeUneSession`). */
export const Route = createFileRoute('/_connecte')({
  beforeLoad: ({ context, location }) => exigeUneSession(context.queryClient, location),
  component: Outlet,
  head: () => ({ meta: [{ title: navigation.titreAccueil }] }),
  errorComponent: ErreurRoute,
})
