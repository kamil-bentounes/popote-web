import { createFileRoute } from '@tanstack/react-router'
import { appareilsOptions } from '../api/ressources/appareils'
import { PageCompte } from '../compte/PageCompte'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/compte')({
  loader: ({ context }) => context.queryClient.ensureQueryData(appareilsOptions),
  component: PageCompte,
  head: () => ({ meta: [{ title: navigation.titreCompte }] }),
  errorComponent: ErreurRoute,
})
