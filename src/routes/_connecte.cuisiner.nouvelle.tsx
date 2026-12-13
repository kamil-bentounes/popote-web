import { createFileRoute } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'
import { SoonScreen } from '../today/SoonScreen'

// « Combien de parts ? » (§ 6.1) arrive avec le menu : d'ici là, « Nouvelle session » ne mène jamais à une erreur.
export const Route = createFileRoute('/_connecte/cuisiner/nouvelle')({
  component: SoonScreen,
  head: () => ({ meta: [{ title: navigation.titreNouvelleSession }] }),
  errorComponent: ErreurRoute,
})
