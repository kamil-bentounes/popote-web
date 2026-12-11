import { createFileRoute } from '@tanstack/react-router'
import { BankStart } from '../budget/bank/BankStart'
import { ErreurRoute } from '../etats/ErreurRoute'
import { budget } from '../textes/budget'

export const Route = createFileRoute('/_connecte/budget/banque/')({
  component: BankStart,
  head: () => ({ meta: [{ title: budget.bankTitle }] }),
  errorComponent: ErreurRoute,
})
