import { createFileRoute } from '@tanstack/react-router'
import { BankStart } from '../budget/bank/BankStart'
import { ErreurRoute } from '../etats/ErreurRoute'
import { budgetTitles } from '../textes/budget-titles'

export const Route = createFileRoute('/_connecte/budget/banque/perso')({
  component: ConnectPersonal,
  head: () => ({ meta: [{ title: budgetTitles.personalBank }] }),
  errorComponent: ErreurRoute,
})

function ConnectPersonal() {
  return <BankStart use="personal" />
}
