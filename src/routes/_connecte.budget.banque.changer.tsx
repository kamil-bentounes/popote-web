import { createFileRoute } from '@tanstack/react-router'
import { bankNameOf } from '../budget/bank/bankName'
import { BankRenewal } from '../budget/bank/BankRenewal'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

/** `banque` : la nouvelle banque ou caisse que « Réessayer » redonne après un retour sans accord ; le parcours s'ouvre sur ses promesses. */
export const Route = createFileRoute('/_connecte/budget/banque/changer')({
  validateSearch: (search: Record<string, unknown>): { banque?: string } => ({ banque: bankNameOf(search.banque) }),
  component: ChangeBank,
  head: () => ({ meta: [{ title: navigation.titreChangerDeBanque }] }),
  errorComponent: ErreurRoute,
})

function ChangeBank() {
  const { banque } = Route.useSearch()
  return <BankRenewal purpose="change_bank" bank={banque} />
}
