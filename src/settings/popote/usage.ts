import type { AssistantLimit } from '../../api/ressources/assistant-limit'

export type UsageLevel = 'ok' | 'warn' | 'full'

/** Le seul endroit où le seuil de l'API s'applique : sous `warnBelow`, la jauge prévient ; à zéro, la limite est atteinte. */
export function usageLevel(remaining: number, warnBelow: AssistantLimit['warn_below_pct']): UsageLevel {
  if (remaining === 0) return 'full'
  return warnBelow !== null && remaining < warnBelow ? 'warn' : 'ok'
}

const parisClock = new Intl.DateTimeFormat('fr-FR', { hour: 'numeric', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Paris' })
const parisDay = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', timeZone: 'Europe/Paris' })

/** L'heure d'un instant à Paris, dite comme on la dit : « 6 h », « 6 h 30 ». */
export function parisTime(instant: string): string {
  const parts = parisClock.formatToParts(new Date(instant))
  const hour = Number(parts.find((part) => part.type === 'hour')?.value)
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00'
  // Insécables : l'heure ne se coupe jamais en fin de ligne.
  return minute === '00' ? `${hour}\u00a0h` : `${hour}\u00a0h\u00a0${minute}`
}

/** Le jour du mois d'un instant, à Paris. */
export const parisDayOfMonth = (instant: string): number => Number(parisDay.format(new Date(instant)))
