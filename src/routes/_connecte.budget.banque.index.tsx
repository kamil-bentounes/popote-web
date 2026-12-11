import { createFileRoute } from '@tanstack/react-router'
import { BankStart } from '../budget/bank/BankStart'
import { ErreurRoute } from '../etats/ErreurRoute'
import { budgetTitles } from '../textes/budget-titles'

export const Route = createFileRoute('/_connecte/budget/banque/')({
  component: BankStart,
  head: () => ({ meta: [{ title: budgetTitles.bank }] }),
  errorComponent: ErreurRoute,
})
