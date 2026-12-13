import { queryOptions } from '@tanstack/react-query'
import { lit, litVide } from '../appel'
import { client } from '../client'
import { estRefus } from '../erreurs'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

export type Habit = components['schemas']['Habit']
export type HabitChange = components['schemas']['HabitChange']

/** Tout ce qui se lit des habitudes, ici et sur « Aujourd'hui » : une écriture le relit. */
export const HABITS_KEY = ['moi', 'habitudes'] as const

// Le plus que l'API rend d'un coup.
const PAGE_SIZE = 100

/**
 * Toutes les habitudes de la personne, page après page : « Ce que j'ai retenu » les montre toutes, et « Tout oublier de moi » les
 * efface toutes.
 */
export const allHabitsOptions = queryOptions({
  queryKey: [...HABITS_KEY, 'toutes'],
  queryFn: async ({ signal }) => {
    const habits: Habit[] = []
    let cursor: string | null = null
    do {
      const query: { limit: number; cursor?: string } = cursor === null ? { limit: PAGE_SIZE } : { limit: PAGE_SIZE, cursor }
      const page = await lit(client.GET('/api/v1/me/habits', { params: { query }, signal }))
      habits.push(...page.items)
      cursor = page.next_cursor
    } while (cursor !== null)
    return habits
  },
})

const ifMatch = (habit: Pick<Habit, 'version'>) => `"v${habit.version}"`

export interface HabitCorrection {
  habit: Pick<Habit, 'id' | 'version'>
  change: HabitChange
  cle: CleIdempotence
}

export const correctHabit = ({ habit, change, cle }: HabitCorrection) =>
  lit(
    client.PATCH('/api/v1/me/habits/{habit_id}', {
      params: { path: { habit_id: habit.id }, header: { 'If-Match': ifMatch(habit), 'Idempotency-Key': cle } },
      body: change,
    }),
  )

/** Sans clé d'idempotence : une habitude supprimée n'existe plus, et un `404` après une reprise dit la même chose qu'un succès. */
export async function forgetHabit(habit: Pick<Habit, 'id' | 'version'>): Promise<void> {
  try {
    await litVide(client.DELETE('/api/v1/me/habits/{habit_id}', { params: { path: { habit_id: habit.id }, header: { 'If-Match': ifMatch(habit) } } }))
  } catch (error) {
    if (!estRefus(error, 404, 'habitude_introuvable')) throw error
  }
}
