import { HttpResponse } from 'msw'
import type { WeekPatch } from '../api/ressources/meals'
import type { Week } from '../api/ressources/week'
import { day } from './week'

// Ce que le serveur rend à un changement ou un déplacement de repas : la semaine relue, ou un refus au format du problème.

/** La semaine relue d'une écriture : d'aujourd'hui à dans six jours, telle que `after`. */
export const weekPatchOf = (after: Week): WeekPatch => ({
  today: after.today,
  server_now: after.server_now,
  valid_until: after.valid_until,
  people: after.people,
  days: after.days.filter((candidate) => candidate.day >= after.today && candidate.day <= day(6)),
  bubble: after.bubble,
})

/** Un refus du serveur, au format du problème. */
export function refusal(status: number, code: string, extra: Record<string, unknown> = {}) {
  return HttpResponse.json(
    { type: `https://notre-popote.fr/problemes/${code}`, title: code, status, code, detail: code, instance: 'req-1', ...extra },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  )
}
