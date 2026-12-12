import { createFileRoute } from '@tanstack/react-router'
import { dataRetentionOptions } from '../api/ressources/data-retention'
import { ErreurRoute } from '../etats/ErreurRoute'
import { DataScreen } from '../settings/data/DataScreen'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/reglages/donnees')({
  // Lu sans être attendu : un registre en échec le dit dans son bloc, la page et « Tout effacer » restent.
  loader: ({ context }) => void context.queryClient.prefetchQuery(dataRetentionOptions),
  component: DataScreen,
  head: () => ({ meta: [{ title: navigation.titreDonnees }] }),
  errorComponent: ErreurRoute,
})
