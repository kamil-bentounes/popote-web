import { createFileRoute } from '@tanstack/react-router'
import { preferencesOptions } from '../api/ressources/preferences'
import { ErreurRoute } from '../etats/ErreurRoute'
import { PopoteScreen } from '../settings/popote/PopoteScreen'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/reglages/popote')({
  loader: ({ context }) => context.queryClient.ensureQueryData(preferencesOptions),
  component: PopoteScreen,
  head: () => ({ meta: [{ title: navigation.titrePopote }] }),
  errorComponent: ErreurRoute,
})
