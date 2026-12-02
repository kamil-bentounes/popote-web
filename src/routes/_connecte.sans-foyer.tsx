import { createFileRoute } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

// L'écran d'attente de « sans foyer » : E7 (`/sans-foyer` et son décompte) le remplacera. La garde de `_connecte` y mène toute personne sans foyer.
export const Route = createFileRoute('/_connecte/sans-foyer')({
  component: () => <h1>{navigation.sansFoyerAttente}</h1>,
  head: () => ({ meta: [{ title: navigation.titreSansFoyer }] }),
  errorComponent: ErreurRoute,
})
