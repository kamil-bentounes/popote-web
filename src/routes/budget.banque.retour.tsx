import { createFileRoute, redirect } from '@tanstack/react-router'
import { BankReturn, type ReturnIssue } from '../budget/bank/BankReturn'
import { ErreurRoute } from '../etats/ErreurRoute'
import { exigeUneSession } from '../etats/garde-session'
import { navigation } from '../textes/navigation'

const ISSUES: ReadonlySet<string> = new Set<ReturnIssue>(['received', 'refused', 'no_accounts', 'lost'])

/**
 * Le retour de la banque (spec du monde Budget, § 11.1, étape 4). Route publique : la session a pu expirer chez la banque, ou la
 * personne revient dans un autre navigateur. Le jeton est échangé d'abord, puis l'adresse est remplacée par une adresse sans jeton
 * (`?issue=…`) : ni l'historique, ni « Entrer » (`retour`), ni un `Referer` ne le gardent. Ensuite seulement, la session est exigée.
 */
export const Route = createFileRoute('/budget/banque/retour')({
  validateSearch: (search: Record<string, unknown>): { issue?: ReturnIssue } =>
    typeof search.issue === 'string' && ISSUES.has(search.issue) ? { issue: search.issue as ReturnIssue } : {},
  beforeLoad: async ({ context, location, search }) => {
    // Les paramètres bruts : le routeur lit les valeurs en JSON (un `code` tout en chiffres y perdrait des chiffres).
    const params = new URLSearchParams(location.searchStr)
    if (params.has('state') || params.has('code') || params.has('error') || search.issue === undefined) {
      // Chargé à la demande : l'échange et la ressource de la banque ne pèsent pas sur le premier chargement de l'appli.
      const { exchange } = await import('../budget/bank/exchange')
      throw redirect({ to: '/budget/banque/retour', search: { issue: await exchange(params) }, replace: true })
    }
    if (search.issue === 'received') await exigeUneSession(context.queryClient, location)
  },
  component: function BankReturnRoute() {
    const { issue } = Route.useSearch()
    return <BankReturn issue={issue ?? 'lost'} />
  },
  head: () => ({ meta: [{ title: navigation.titreRetourBanque }] }),
  errorComponent: ErreurRoute,
})
