import { createFileRoute } from '@tanstack/react-router'
import { BankStart } from '../budget/bank/BankStart'
import { ErreurRoute } from '../etats/ErreurRoute'
import { budgetBank } from '../textes/budget-bank'

export const Route = createFileRoute('/_connecte/budget/banque/')({
  component: BankStart,
  head: () => ({ meta: [{ title: budgetBank.pageTitle }] }),
  errorComponent: ErreurRoute,
})
