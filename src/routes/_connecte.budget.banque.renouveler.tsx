import { createFileRoute } from '@tanstack/react-router'
import { BankRenewal } from '../budget/bank/BankRenewal'
import { ErreurRoute } from '../etats/ErreurRoute'
import { budget } from '../textes/budget'

export const Route = createFileRoute('/_connecte/budget/banque/renouveler')({
  component: Renew,
  head: () => ({ meta: [{ title: budget.renewTitle }] }),
  errorComponent: ErreurRoute,
})

function Renew() {
  return <BankRenewal purpose="renew" />
}
