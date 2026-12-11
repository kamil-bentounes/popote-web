import { createFileRoute, Outlet } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { exigeUneSession } from '../etats/garde-session'
import { usePushReconciliation } from '../push/reconcile'
import { navigation } from '../textes/navigation'

/**
 * La porte des écrans connectés : une route sans chemin dont toute route enfant a besoin d'une session (`exigeUneSession`). Elle
 * réenregistre l'abonnement push de l'appareil (`usePushReconciliation`).
 */
export const Route = createFileRoute('/_connecte')({
  beforeLoad: ({ context, location }) => exigeUneSession(context.queryClient, location),
  component: ConnectedShell,
  head: () => ({ meta: [{ title: navigation.titreAccueil }] }),
  errorComponent: ErreurRoute,
})

function ConnectedShell() {
  usePushReconciliation()
  return <Outlet />
}
