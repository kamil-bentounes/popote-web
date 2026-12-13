import { createFileRoute } from '@tanstack/react-router'
import { aboutOptions } from '../api/ressources/about'
import { ErreurRoute } from '../etats/ErreurRoute'
import { AboutScreen } from '../settings/about/AboutScreen'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/reglages/a-propos')({
  // Lu sans être attendu : des nouveautés en échec le disent dans leur bloc, les licences restent.
  loader: ({ context }) => void context.queryClient.prefetchQuery(aboutOptions),
  component: AboutScreen,
  head: () => ({ meta: [{ title: navigation.titreAPropos }] }),
  errorComponent: ErreurRoute,
})
