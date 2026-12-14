import { queryOptions, useQuery } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { components } from '../schema'

export type BudgetSettings = components['schemas']['ReglagesDuBudget']

/** Le résumé des réglages du budget (spec du monde Budget, § 12), ce que l'API compte pour chaque ligne. Sous `['budget']` : relu avec le reste. */
export const budgetSettingsOptions = queryOptions({
  queryKey: ['budget', 'settings'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/budget/settings', { signal })),
})

export const useBudgetSettings = () => useQuery(budgetSettingsOptions)
