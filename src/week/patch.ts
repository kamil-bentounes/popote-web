import type { QueryClient } from '@tanstack/react-query'
import { weekOptions, type Week } from '../api/ressources/week'

/** Ce qu'une écriture de la semaine rend : aujourd'hui et les six jours suivants, relus après elle. */
export type WeekPatch = Pick<Week, 'today' | 'server_now' | 'valid_until' | 'people' | 'days' | 'bubble'>

/**
 * La semaine après une écriture : les jours que l'API rend (aujourd'hui et les six suivants) remplacent les nôtres, les jours d'avant
 * restent. `null` quand le jour a tourné entre la lecture et l'écriture : les quatorze jours ne sont plus les mêmes, la semaine se relit.
 */
export function mergePatch(week: Week, patch: WeekPatch): Week | null {
  if (patch.today !== week.today) return null
  const returned = new Map(patch.days.map((weekDay) => [weekDay.day, weekDay]))
  return {
    ...week,
    server_now: patch.server_now,
    valid_until: patch.valid_until,
    people: patch.people,
    bubble: patch.bubble,
    days: week.days.map((weekDay) => returned.get(weekDay.day) ?? weekDay),
  }
}

/** Montre la semaine que rend une écriture, sans relire ; la relit si le jour a tourné entre-temps. */
export async function applyWeekPatch(queryClient: QueryClient, patch: WeekPatch) {
  // Une lecture partie avant l'écriture ne doit pas remettre l'ancienne semaine par-dessus celle que le serveur vient de rendre.
  await queryClient.cancelQueries({ queryKey: weekOptions.queryKey })
  const current = queryClient.getQueryData<Week>(weekOptions.queryKey)
  const merged = current === undefined ? null : mergePatch(current, patch)
  if (merged === null) await queryClient.invalidateQueries({ queryKey: weekOptions.queryKey })
  else queryClient.setQueryData(weekOptions.queryKey, merged)
}
