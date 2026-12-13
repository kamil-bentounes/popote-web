import { createFileRoute } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { HelpScreen } from '../settings/help/HelpScreen'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/reglages/aide')({
  component: HelpScreen,
  head: () => ({ meta: [{ title: navigation.titreAide }] }),
  errorComponent: ErreurRoute,
})
