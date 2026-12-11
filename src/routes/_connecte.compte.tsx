import { createFileRoute } from '@tanstack/react-router'
import { appareilsOptions } from '../api/ressources/appareils'
import { empreintesOptions } from '../api/ressources/cles'
import { PageCompte } from '../compte/PageCompte'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/compte')({
  loader: ({ context }) =>
    Promise.all([context.queryClient.ensureQueryData(appareilsOptions), context.queryClient.ensureQueryData(empreintesOptions)]),
  component: PageCompte,
  head: () => ({ meta: [{ title: navigation.titreCompte }] }),
  errorComponent: ErreurRoute,
})
