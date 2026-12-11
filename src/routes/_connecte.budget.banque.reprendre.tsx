import { createFileRoute } from '@tanstack/react-router'
import { BankRenewal } from '../budget/bank/BankRenewal'
import { ErreurRoute } from '../etats/ErreurRoute'
import { budget } from '../textes/budget'

export const Route = createFileRoute('/_connecte/budget/banque/reprendre')({
  component: TakeOver,
  head: () => ({ meta: [{ title: budget.takeOverTitle }] }),
  errorComponent: ErreurRoute,
})

function TakeOver() {
  return <BankRenewal purpose="take_over" />
}
