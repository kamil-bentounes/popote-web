import { createFileRoute, notFound } from '@tanstack/react-router'
import { bugReportOptions } from '../api/ressources/bug-reports'
import { ErreurRoute } from '../etats/ErreurRoute'
import { ReportDetailScreen } from '../settings/help/ReportDetailScreen'
import { navigation } from '../textes/navigation'

const REPORT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// `aide_` : la page n'est pas dessinée dans « Aide et bugs », elle la remplace.
export const Route = createFileRoute('/_connecte/reglages/aide_/$id')({
  // Une adresse qui ne nomme pas un signalement n'est pas demandée à l'API.
  beforeLoad: ({ params }) => {
    if (!REPORT_ID.test(params.id)) throw notFound()
  },
  loader: ({ context: { queryClient }, params }) => queryClient.ensureQueryData(bugReportOptions(params.id)),
  component: function ReportDetailRoute() {
    return <ReportDetailScreen id={Route.useParams().id} />
  },
  head: () => ({ meta: [{ title: navigation.titreSignalement }] }),
  errorComponent: ErreurRoute,
})
