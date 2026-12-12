import { createFileRoute } from '@tanstack/react-router'
import { BankRenewal } from '../budget/bank/BankRenewal'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

/** `compte` : le compte perso à renouveler, que la ligne « Comptes perso » désigne ; sans lui, le compte joint. */
export const Route = createFileRoute('/_connecte/budget/banque/renouveler')({
  validateSearch: (search: Record<string, unknown>): { compte?: string } => (typeof search.compte === 'string' ? { compte: search.compte } : {}),
  component: Renew,
  head: () => ({ meta: [{ title: navigation.titreRenouvelerBanque }] }),
  errorComponent: ErreurRoute,
})

function Renew() {
  const { compte } = Route.useSearch()
  return <BankRenewal purpose="renew" personal={compte} />
}
