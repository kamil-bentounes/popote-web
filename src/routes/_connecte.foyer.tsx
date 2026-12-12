import { createFileRoute } from '@tanstack/react-router'
import { foyerOptions } from '../api/ressources/foyer'
import { invitationsOptions } from '../api/ressources/invitations'
import { moiOptions } from '../api/ressources/moi'
import { ErreurRoute } from '../etats/ErreurRoute'
import { PageFoyer } from '../foyer/PageFoyer'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/foyer')({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(foyerOptions),
      context.queryClient.ensureQueryData(invitationsOptions),
      context.queryClient.ensureQueryData(moiOptions),
    ]),
  component: PageFoyer,
  head: () => ({ meta: [{ title: navigation.titreFoyer }] }),
  errorComponent: ErreurRoute,
})
