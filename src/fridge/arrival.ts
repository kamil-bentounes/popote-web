import type { Arrival } from '../api/ressources/fridge'

/** Le rappel « À sortir » (§ 13) ouvre `/frigo?depuis=rappel-a-sortir` : tout autre `depuis` est une arrivée ordinaire. */
export type FridgeSearch = { depuis?: 'rappel-a-sortir' }

export const fridgeSearch = (search: Record<string, unknown>): FridgeSearch => ({
  depuis: search.depuis === 'rappel-a-sortir' ? 'rappel-a-sortir' : undefined,
})

export const arrivalOf = ({ depuis }: FridgeSearch): Arrival => (depuis === 'rappel-a-sortir' ? 'take_out_reminder' : null)
