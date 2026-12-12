import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { bankConnectionsOptions, isInPlace, type BankConnection } from '../../api/ressources/budget-bank'
import { budgetBank } from '../../textes/budget-bank'
import { BankLayout } from './BankLayout'
import { Promises } from './BankStart'

type Renewal = 'renew' | 'take_over'

/** L'accès au compte joint que ce geste remplace : le sien pour le renouveler, celui de l'autre membre pour le reprendre (§ 11.2). */
const replacedBy = (connections: readonly BankConnection[], purpose: Renewal) =>
  connections.find(
    (connection) => connection.account_use === 'joint' && isInPlace(connection) && (purpose === 'renew' ? connection.can_manage : !connection.owner.is_me),
  )

/**
 * Renouveler son accès au compte joint, ou reprendre celui de l'autre membre (spec du monde Budget, § 11.2 et § 11.4) : les
 * promesses, puis la banque de l'accès remplacé, qui demande l'accord (étapes 3 et 4 du § 11.1). L'API vérifie qui peut quoi ;
 * l'écran ne propose que l'accès qu'elle a rendu, et le dit quand il a changé entre-temps.
 */
export function BankRenewal({ purpose }: { purpose: Renewal }) {
  const texts = budgetBank.renewal[purpose]
  // Une première lecture en panne remonte à la frontière d'erreur de la route, dont « Réessayer » relit.
  const { data } = useQuery({ ...bankConnectionsOptions, throwOnError: (_error, query) => query.state.data === undefined })
  if (data === undefined) {
    return (
      <BankLayout bubble={null} heading={texts.heading}>
        <div aria-hidden="true" className="squelette h-48" />
      </BankLayout>
    )
  }
  const replaced = replacedBy(data.items, purpose)
  if (replaced === undefined) {
    return (
      <BankLayout bubble={texts.gone} heading={texts.heading}>
        <Link to="/budget/reglages" className="lien self-center py-2 text-bouton">
          {budgetBank.renewal.backToSettings}
        </Link>
      </BankLayout>
    )
  }
  return (
    <BankLayout bubble={budgetBank.promises.bubble} heading={texts.heading}>
      {/* Un autre accès relu est une autre demande : un nouvel identifiant, une nouvelle clé. */}
      <Promises key={replaced.id} purpose={{ purpose, supersedes: replaced.id }} focus={false} />
    </BankLayout>
  )
}
