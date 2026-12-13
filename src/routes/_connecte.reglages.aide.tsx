import { createFileRoute } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { HelpScreen } from '../settings/help/HelpScreen'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/reglages/aide')({
  // Le signalement qu'on vient d'envoyer : sa ligne prend le focus.
  validateSearch: (search: Record<string, unknown>): { signalement?: string } =>
    typeof search.signalement === 'string' ? { signalement: search.signalement } : {},
  component: function HelpRoute() {
    return <HelpScreen arrived={Route.useSearch().signalement} />
  },
  head: () => ({ meta: [{ title: navigation.titreAide }] }),
  errorComponent: ErreurRoute,
})
