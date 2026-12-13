import { createFileRoute, notFound } from '@tanstack/react-router'
import { sessionOptions } from '../api/ressources/cooking'
import { SESSION_ID } from '../cooking/places'
import { SessionScreen } from '../cooking/SessionScreen'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/cuisiner/session/$id')({
  // Une adresse qui ne nomme pas une session n'est pas demandée à l'API.
  beforeLoad: ({ params }) => {
    if (!SESSION_ID.test(params.id)) throw notFound()
  },
  // L'état de la session choisit l'écran : elle est lue avant. Celle d'un autre foyer (`404`) est introuvable. Rouverte sans réseau, la
  // cuisine gardée s'ouvre sans elle : elle se lira au retour du réseau (`SessionScreen`).
  loader: async ({ context, params }) => {
    if (context.reopenedKitchen?.session !== params.id) await context.queryClient.ensureQueryData(sessionOptions(params.id))
  },
  component: SessionScreen,
  head: () => ({ meta: [{ title: navigation.titreSession }] }),
  errorComponent: ErreurRoute,
})
