import { createFileRoute, Outlet, useRouterState } from '@tanstack/react-router'
import { useCallback, useRef, useState } from 'react'
import { keptKitchenToReopen, ownerOf } from '../cooking/kept-kitchen'
import { ErreurRoute } from '../etats/ErreurRoute'
import { exigeUneSession } from '../etats/garde-session'
import { usePushReconciliation } from '../push/reconcile'
import { navigation } from '../textes/navigation'
import { showsTalkBar } from '../today/talk-bar-paths'
import { PopoteOpener, type TalkBarHandle } from '../today/open-popote'
import { POPOTE_CLEARANCE } from '../today/popote-clearance'
import { TalkBar } from '../today/TalkBar'
import { TalkBarHiders } from '../today/talk-bar-visibility'
import { PopoteConversation, usePopote } from '../today/usePopote'

/**
 * La porte des écrans connectés : une route sans chemin dont toute route enfant a besoin d'une session (`exigeUneSession`), sauf la cuisine
 * rouverte sans réseau (`keptKitchenToReopen`). Elle passe aux écrans le foyer et la personne connectés (`owner`, sous qui la cuisine se
 * garde) et la cuisine rouverte, s'il y en a une. Elle réenregistre l'abonnement push de l'appareil (`usePushReconciliation`). Elle pose
 * la barre « Parle-moi » sous l'écran d'une personne qui a un foyer, sauf sur les routes de `talk-bar-paths.ts` et sous un écran
 * d'erreur (`useHidesTalkBar`). Elle tient la conversation avec Popote, que la barre et l'accueil ouvrent tous deux, et passe aux écrans
 * de quoi ouvrir Popote quand la barre est là (`useOpenPopote`).
 */
export const Route = createFileRoute('/_connecte')({
  // Le foyer passe aux écrans par le contexte de la route, lu à chaque navigation : un abonnement à `moi` la relirait de l'API (`moi.ts`).
  beforeLoad: async ({ context, location }) => {
    const reopenedKitchen = await keptKitchenToReopen(context.queryClient, location.pathname)
    if (reopenedKitchen !== null) {
      const { household, person } = reopenedKitchen
      return { inHousehold: true, owner: { household, person }, reopenedKitchen }
    }
    const moi = await exigeUneSession(context.queryClient, location)
    return { inHousehold: moi.household !== null, owner: ownerOf(moi), reopenedKitchen: null }
  },
  component: ConnectedShell,
  head: () => ({ meta: [{ title: navigation.titreAccueil }] }),
  errorComponent: ErreurRoute,
})

function ConnectedShell() {
  usePushReconciliation()
  const { inHousehold } = Route.useRouteContext()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const [hiders, setHiders] = useState(0)
  const withTalkBar = inHousehold && hiders === 0 && showsTalkBar(pathname)
  const conversation = usePopote({ pathname })
  const talkBar = useRef<TalkBarHandle>(null)
  const openPopote = useCallback(() => talkBar.current?.openPopote(), [])
  // Le même arbre avec ou sans la barre : le contenu ne se remonte pas quand elle part ou revient.
  return (
    <PopoteConversation value={conversation}>
      <TalkBarHiders value={setHiders}>
        <PopoteOpener value={withTalkBar ? openPopote : null}>
          <div className={withTalkBar ? POPOTE_CLEARANCE : undefined}>
            <Outlet />
          </div>
        </PopoteOpener>
        {withTalkBar && <TalkBar ref={talkBar} />}
      </TalkBarHiders>
    </PopoteConversation>
  )
}
