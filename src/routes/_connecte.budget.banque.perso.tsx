import { createFileRoute } from '@tanstack/react-router'
import { BankStart } from '../budget/bank/BankStart'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/budget/banque/perso')({
  component: ConnectPersonal,
  head: () => ({ meta: [{ title: navigation.titreBanquePerso }] }),
  errorComponent: ErreurRoute,
})

function ConnectPersonal() {
  return <BankStart use="personal" />
}
