import { createFileRoute, Link } from '@tanstack/react-router'
import { BudgetTile } from '../budget/BudgetTile'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

// Provisoire : une route protégée pour que la garde ait une adresse à garder ; le hub la remplacera.
export const Route = createFileRoute('/_connecte/accueil')({
  component: () => (
    <>
      <h1>{navigation.accueil}</h1>
      <Link to="/foyer" className="lien">
        {navigation.notreFoyer}
      </Link>
      <BudgetTile />
    </>
  ),
  head: () => ({ meta: [{ title: navigation.titreAccueilConnecte }] }),
  errorComponent: ErreurRoute,
})
