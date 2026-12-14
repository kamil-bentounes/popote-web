import { createFileRoute } from '@tanstack/react-router'
import { assistantLimitOptions } from '../api/ressources/assistant-limit'
import { foyerOptions } from '../api/ressources/foyer'
import { preferencesOptions } from '../api/ressources/preferences'
import { ErreurRoute } from '../etats/ErreurRoute'
import { PopoteScreen } from '../settings/popote/PopoteScreen'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/reglages/popote')({
  // Le compteur se lit sans retenir l'écran : illisible, il le dit à sa place, et la voix reste réglable.
  loader: ({ context: { queryClient } }) => {
    void queryClient.prefetchQuery(assistantLimitOptions)
    return Promise.all([queryClient.ensureQueryData(preferencesOptions), queryClient.ensureQueryData(foyerOptions)])
  },
  component: PopoteScreen,
  head: () => ({ meta: [{ title: navigation.titrePopote }] }),
  errorComponent: ErreurRoute,
})
