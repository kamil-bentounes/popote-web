import { createFileRoute } from '@tanstack/react-router'
import { BankStart } from '../budget/bank/BankStart'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/budget/banque/')({
  component: ConnectJoint,
  head: () => ({ meta: [{ title: navigation.titreBanque }] }),
  errorComponent: ErreurRoute,
})

function ConnectJoint() {
  return <BankStart use="joint" />
}
