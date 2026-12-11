import { createFileRoute } from '@tanstack/react-router'
import { BankRenewal } from '../budget/bank/BankRenewal'
import { ErreurRoute } from '../etats/ErreurRoute'
import { budgetTitles } from '../textes/budget-titles'

export const Route = createFileRoute('/_connecte/budget/banque/renouveler')({
  component: Renew,
  head: () => ({ meta: [{ title: budgetTitles.renew }] }),
  errorComponent: ErreurRoute,
})

function Renew() {
  return <BankRenewal purpose="renew" />
}
