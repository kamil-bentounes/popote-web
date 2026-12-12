import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { bankConnectionsOptions, isInPlace, type BankConnection } from '../../api/ressources/budget-bank'
import { budgetBank } from '../../textes/budget-bank'
import { BankLayout } from './BankLayout'
import { Promises } from './BankStart'

type Renewal = 'renew' | 'take_over'

/**
 * L'accès que ce geste remplace : au compte joint, le sien pour le renouveler, celui de l'autre membre pour le reprendre (§ 11.2) ;
 * ou le compte perso `personal`, le sien seulement (§ 11.6).
 */
const replacedBy = (connections: readonly BankConnection[], purpose: Renewal, personal: string | undefined) =>
  connections.find((connection) =>
    personal === undefined
      ? connection.account_use === 'joint' && isInPlace(connection) && (purpose === 'renew' ? connection.can_manage : !connection.owner.is_me)
      : connection.id === personal && connection.account_use === 'personal' && isInPlace(connection) && purpose === 'renew' && connection.can_manage,
  )

/**
 * Renouveler son accès au compte joint ou à un compte perso, ou reprendre le joint de l'autre membre (spec du monde Budget, § 11.2,
 * § 11.4 et § 11.6) : les promesses, puis la banque de l'accès remplacé, qui demande l'accord (étapes 3 et 4 du § 11.1). L'API
 * vérifie qui peut quoi ; l'écran ne propose que l'accès qu'elle a rendu, et le dit quand il a changé entre-temps.
 */
export function BankRenewal({ purpose, personal }: { purpose: Renewal; personal?: string }) {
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
  const replaced = replacedBy(data.items, purpose, personal)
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
      <Promises key={replaced.id} use={replaced.account_use} purpose={{ purpose, supersedes: replaced.id }} focus={false} />
    </BankLayout>
  )
}
