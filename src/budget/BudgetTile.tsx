import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { budgetOptions } from '../api/ressources/budget'
import { budget as texts } from '../textes/budget'
import { tilePhrase } from './phrases'

/**
 * La tuile Budget de l'accueil (spec du monde Budget, § 13) : son nom et une phrase d'état. Une panne du budget ne casse pas
 * l'accueil : la tuile garde son seul nom.
 */
export function BudgetTile() {
  const { data: state } = useQuery(budgetOptions)
  const phrase = state ? tilePhrase(state.tile) : null
  return (
    <Link to="/budget" aria-label={phrase === null ? texts.tile.name : texts.tile.label(phrase)} className="bloc flex flex-col gap-0.5 bg-jaune-pale px-4 py-3 no-underline">
      <span className="titre text-titre-s">{texts.tile.name}</span>
      {phrase === null ? <span aria-hidden="true" className="squelette h-5 w-40" /> : <span className="text-note">{phrase}</span>}
    </Link>
  )
}
