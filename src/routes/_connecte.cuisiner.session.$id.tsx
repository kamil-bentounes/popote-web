import { onlineManager } from '@tanstack/react-query'
import { createFileRoute, notFound } from '@tanstack/react-router'
import { sessionOptions } from '../api/ressources/cooking'
import { SESSION_ID } from '../cooking/places'
import { SessionScreen } from '../cooking/SessionScreen'
import { SessionRouteError } from '../cooking/SessionRouteError'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/cuisiner/session/$id')({
  // Une adresse qui ne nomme pas une session n'est pas demandée à l'API.
  beforeLoad: ({ params }) => {
    if (!SESSION_ID.test(params.id)) throw notFound()
  },
  // L'état de la session choisit l'écran : elle est relue avant, même revenue d'une visite passée (`blocking`), car une copie gardée peut
  // dater d'une étape que l'autre téléphone a passée depuis. Sans réseau, la copie gardée sert. Celle d'un autre foyer (`404`) est
  // introuvable. Rouverte sans réseau, la cuisine gardée s'ouvre sans elle : elle se lira au retour du réseau (`SessionScreen`).
  loader: {
    staleReloadMode: 'blocking',
    handler: async ({ context: { queryClient, reopenedKitchen }, params }) => {
      if (reopenedKitchen?.session === params.id) return
      const options = sessionOptions(params.id)
      await (onlineManager.isOnline() ? queryClient.fetchQuery(options) : queryClient.ensureQueryData(options))
    },
  },
  component: SessionScreen,
  head: () => ({ meta: [{ title: navigation.titreSession }] }),
  errorComponent: SessionRouteError,
})
