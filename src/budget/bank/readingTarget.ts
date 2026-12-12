import type { AccountUse, BankConnection } from '../../api/ressources/budget-bank'

export interface ReadingTarget {
  connectionId: string
  /** `null` : tout le consentement, les comptes perso cochés ensemble (§ 11.6), ou un joint qui ne dit pas son compte. */
  accountId: string | null
  use: AccountUse
}

/** Ce que lit la première lecture d'une connexion choisie : le compte joint coché, ou tous les comptes perso du consentement. */
export const readingTargetOf = (connection: BankConnection): ReadingTarget => ({
  connectionId: connection.id,
  accountId: connection.account_use === 'joint' ? (connection.accounts.find((account) => account.chosen)?.id ?? null) : null,
  use: connection.account_use,
})
