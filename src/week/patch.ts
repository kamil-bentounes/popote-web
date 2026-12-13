import type { Week } from '../api/ressources/week'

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
