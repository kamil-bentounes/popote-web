import { createFileRoute, redirect } from '@tanstack/react-router'
import type { AccountUse } from '../api/ressources/budget-bank'
import { BankReturn, type ReturnedRequest, type ReturnIssue } from '../budget/bank/BankReturn'
import type { Purpose } from '../budget/bank/BankLayout'
import { bankNameOf } from '../budget/bank/bankName'
import type { ReturnSearch } from '../budget/bank/exchange'
import { ErreurRoute } from '../etats/ErreurRoute'
import { exigeUneSession } from '../etats/garde-session'
import { navigation } from '../textes/navigation'

const ISSUES: ReadonlySet<string> = new Set<ReturnIssue>(['received', 'refused', 'no_accounts', 'lost'])
const USES: ReadonlySet<string> = new Set<AccountUse>(['joint', 'personal'])
const PURPOSES: ReadonlySet<string> = new Set<Purpose>(['new', 'renew', 'take_over', 'change_bank'])
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const among = <T extends string>(values: ReadonlySet<string>, value: unknown): value is T => typeof value === 'string' && values.has(value)

/** La demande que l'adresse désigne : un geste qui remplace un accès le nomme ; une adresse retouchée n'en désigne aucune. */
function requestOf({ usage, geste, remplace, banque }: ReturnSearch): ReturnedRequest | undefined {
  if (usage === undefined || geste === undefined) return undefined
  if (geste === 'new') return { use: usage, purpose: geste, ...(banque !== undefined && { bank: banque }) }
  if (remplace === undefined) return undefined
  if (geste === 'change_bank') return { use: usage, purpose: geste, supersedes: remplace, ...(banque !== undefined && { bank: banque }) }
  return { use: usage, purpose: geste, supersedes: remplace }
}

/**
 * Le retour de la banque (spec du monde Budget, § 11.1, étape 4). Route publique : la session a pu expirer chez la banque, ou la
 * personne revient dans un autre navigateur. Le jeton est échangé d'abord, puis l'adresse est remplacée par une adresse sans jeton
 * (`?issue=…`, et la demande que l'API dit terminée : `usage`, `geste`, `remplace`, `banque`) : ni l'historique, ni « Entrer » (`retour`),
 * ni un `Referer` ne gardent le jeton. Ensuite seulement, la session est exigée.
 */
export const Route = createFileRoute('/budget/banque/retour')({
  // Chaque clé est rendue, même vide : la recherche de la route s'ajoute à celle, brute, de la racine, où une valeur refusée resterait.
  validateSearch: (search: Record<string, unknown>): ReturnSearch => ({
    issue: among<ReturnIssue>(ISSUES, search.issue) ? search.issue : undefined,
    usage: among<AccountUse>(USES, search.usage) ? search.usage : undefined,
    geste: among<Purpose>(PURPOSES, search.geste) ? search.geste : undefined,
    remplace: typeof search.remplace === 'string' && UUID.test(search.remplace) ? search.remplace : undefined,
    banque: bankNameOf(search.banque),
  }),
  beforeLoad: async ({ context, location, search }) => {
    // Les paramètres bruts : le routeur lit les valeurs en JSON (un `code` tout en chiffres y perdrait des chiffres).
    const params = new URLSearchParams(location.searchStr)
    if (params.has('state') || params.has('code') || params.has('error') || search.issue === undefined) {
      // Chargé à la demande : l'échange et la ressource de la banque ne pèsent pas sur le premier chargement de l'appli.
      const { exchange } = await import('../budget/bank/exchange')
      throw redirect({ to: '/budget/banque/retour', search: await exchange(params), replace: true })
    }
    if (search.issue === 'received') await exigeUneSession(context.queryClient, location)
  },
  component: function BankReturnRoute() {
    const search = Route.useSearch()
    return <BankReturn issue={search.issue ?? 'lost'} request={requestOf(search)} />
  },
  head: () => ({ meta: [{ title: navigation.titreRetourBanque }] }),
  errorComponent: ErreurRoute,
})
