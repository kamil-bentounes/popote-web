import { createFileRoute } from '@tanstack/react-router'
import { foyerOptions } from '../api/ressources/foyer'
import { crewOptions, currentPlanOptions } from '../api/ressources/plan'
import { PlanStep } from '../cooking/PlanStep'
import { SessionRouteError } from '../cooking/SessionRouteError'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/cuisiner/session/$id/plan')({
  // L'équipage, le plan à jour et les membres du foyer sont lus avant l'écran : ses cartes se posent d'un coup.
  loader: ({ context, params }) =>
    Promise.all([
      context.queryClient.ensureQueryData(crewOptions(params.id)),
      context.queryClient.ensureQueryData(currentPlanOptions(params.id)),
      context.queryClient.ensureQueryData(foyerOptions),
    ]),
  component: PlanStep,
  head: () => ({ meta: [{ title: navigation.titrePlan }] }),
  errorComponent: SessionRouteError,
})
