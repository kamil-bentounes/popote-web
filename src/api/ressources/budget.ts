import { queryOptions, useQuery } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { components } from '../schema'

export type BudgetState = components['schemas']['EtatDuBudget']
export type BudgetTransfer = components['schemas']['Virement']

/**
 * L'état du budget pour la personne connectée, en une lecture (B1) : tout ce que montrent l'écran Budget et sa tuile, déjà
 * calculé et déjà trié par l'API. La clé est `['budget']` : l'état n'a pas de paramètre, l'API choisit le jour et le mois.
 */
export const budgetOptions = queryOptions({
  queryKey: ['budget'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/me/budget', { signal })),
})

/** Le compte joint est branché une fois son compte choisi : avant, la banque n'a rien donné à lire. */
export const isJointConnected = (bank: BudgetState['bank']) => bank.state !== 'none' && bank.state !== 'choosing_account'

/**
 * Sans suspendre : l'écran pose son en-tête et ses formes vides avant la réponse (spec du monde Budget, § 18). Une première
 * lecture en panne remonte à la frontière d'erreur de la route, dont « Réessayer » relance la lecture (`loader` de la route) ;
 * une relecture en panne (retour sur la fenêtre) garde l'écran déjà lu.
 */
export function useBudget() {
  return useQuery({ ...budgetOptions, throwOnError: (_error, query) => query.state.data === undefined })
}
