import { createFileRoute } from '@tanstack/react-router'
import { appareilsOptions } from '../api/ressources/appareils'
import { frontVersionOptions } from '../api/ressources/version'
import { ErreurRoute } from '../etats/ErreurRoute'
import { ReportScreen } from '../settings/help/ReportScreen'
import { isScreen, type ScreenCode } from '../settings/help/screens'
import { navigation } from '../textes/navigation'

const HELP: ScreenCode = 'reglages/aide'

// `aide_` : la page n'est pas dessinée dans « Aide et bugs », elle la remplace.
export const Route = createFileRoute('/_connecte/reglages/aide_/signaler')({
  // L'écran d'où l'on signale, par son code. La liste des écrans connus n'est lue que par la page (elle resterait sinon dans le démarrage) :
  // une adresse qui n'en nomme aucun signale depuis l'aide.
  validateSearch: (search: Record<string, unknown>): { ecran: string } => ({ ecran: typeof search.ecran === 'string' ? search.ecran : HELP }),
  // Lus sans être attendus : la version part avec le signalement, l'appareil n'est que montré.
  loader: ({ context: { queryClient } }) => {
    void queryClient.prefetchQuery(frontVersionOptions)
    void queryClient.prefetchQuery(appareilsOptions)
  },
  component: function ReportRoute() {
    const { ecran } = Route.useSearch()
    return <ReportScreen screen={isScreen(ecran) ? ecran : HELP} />
  },
  head: () => ({ meta: [{ title: navigation.titreSignaler }] }),
  errorComponent: ErreurRoute,
})
