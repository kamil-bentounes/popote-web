import { createFileRoute } from '@tanstack/react-router'
import { bankNameOf } from '../budget/bank/bankName'
import { BankStart } from '../budget/bank/BankStart'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

/** `banque` : la banque ou la caisse que « Réessayer » redonne après un retour sans accord ; le parcours s'ouvre sur ses promesses. */
export const Route = createFileRoute('/_connecte/budget/banque/')({
  validateSearch: (search: Record<string, unknown>): { banque?: string } => ({ banque: bankNameOf(search.banque) }),
  component: ConnectJoint,
  head: () => ({ meta: [{ title: navigation.titreBanque }] }),
  errorComponent: ErreurRoute,
})

function ConnectJoint() {
  const { banque } = Route.useSearch()
  return <BankStart use="joint" bank={banque} />
}
