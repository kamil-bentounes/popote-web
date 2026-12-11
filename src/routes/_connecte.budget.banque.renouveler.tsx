import { createFileRoute } from '@tanstack/react-router'
import { BankRenewal } from '../budget/bank/BankRenewal'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/budget/banque/renouveler')({
  component: Renew,
  head: () => ({ meta: [{ title: navigation.titreRenouvelerBanque }] }),
  errorComponent: ErreurRoute,
})

function Renew() {
  return <BankRenewal purpose="renew" />
}
