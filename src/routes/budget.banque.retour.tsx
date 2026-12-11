import { createFileRoute, redirect } from '@tanstack/react-router'
import { ErreurApi } from '../api/erreurs'
import { isReturnToken, returnFromBank } from '../api/ressources/budget-bank'
import { BankReturn, type ReturnIssue } from '../budget/bank/BankReturn'
import { ErreurRoute } from '../etats/ErreurRoute'
import { exigeUneSession } from '../etats/garde-session'
import { budgetBank } from '../textes/budget-bank'

const ISSUES: ReadonlySet<string> = new Set<ReturnIssue>(['received', 'refused', 'no_accounts', 'lost'])

/**
 * Échange le jeton rendu par la banque. C'est l'API qui le vérifie (inconnu, rejoué, périmé, d'une autre personne : `404`) et qui
 * dit l'issue ; le front ne conclut rien seul. Sans jeton bien formé, rien ne part : rien n'est branché.
 */
async function exchange(params: URLSearchParams): Promise<ReturnIssue> {
  const state = params.get('state')
  if (!isReturnToken(state)) return 'lost'
  const code = params.get('code')
  const error = params.get('error')
  try {
    const { outcome } = await returnFromBank({ state, ...(code !== null && { code }), ...(error !== null && { error }) })
    return outcome
  } catch (erreur) {
    if (erreur instanceof ErreurApi && (erreur.status === 404 || erreur.status === 410)) return 'lost'
    // Réseau, 5xx, 429 : la frontière de la route propose « Réessayer », qui rejoue l'échange (le jeton n'a pas servi).
    throw erreur
  }
}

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
      throw redirect({ to: '/budget/banque/retour', search: { issue: await exchange(params) }, replace: true })
    }
    if (search.issue === 'received') await exigeUneSession(context.queryClient, location)
  },
  component: function BankReturnRoute() {
    const { issue } = Route.useSearch()
    return <BankReturn issue={issue ?? 'lost'} />
  },
  head: () => ({ meta: [{ title: budgetBank.pageTitle }] }),
  errorComponent: ErreurRoute,
})
