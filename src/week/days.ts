// Les jours de la semaine viennent de l'API (spec § 3) : un jour (`2026-11-18`) est un jour civil, écrit en UTC pour qu'aucun fuseau ne
// le décale. Les écarts se comptent entre deux jours de l'API (`today` et un autre), jamais contre l'horloge de l'appareil.
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
const DAY_MS = 86_400_000

const weekdayFormat = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', timeZone: 'UTC' })
const weekdayNumberFormat = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', timeZone: 'UTC' })
const shortWeekdayFormat = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', timeZone: 'UTC' })
const monthFormat = new Intl.DateTimeFormat('fr-FR', { month: 'long', timeZone: 'UTC' })
// `en-CA` écrit une date en `2026-11-15` : la forme des jours de l'API.
const parisDayFormat = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Paris' })

function civilDay(day: string): Date {
  if (!DAY.test(day)) throw new RangeError(`Jour invalide : ${day}`)
  return new Date(`${day}T00:00:00Z`)
}

/** Le nombre de jours de `today` à `day` : 1 pour demain, -1 pour hier. */
export const offsetFrom = (today: string, day: string): number => Math.round((civilDay(day).getTime() - civilDay(today).getTime()) / DAY_MS)

/** Le jour `offset` jours du calendrier après `day` (avant, si négatif). */
export const shiftDay = (day: string, offset: number): string => new Date(civilDay(day).getTime() + offset * DAY_MS).toISOString().slice(0, 10)

/** « mercredi 18 » */
export const formatWeekdayNumber = (day: string): string => weekdayNumberFormat.format(civilDay(day))

/** « mer. » */
export const formatShortWeekday = (day: string): string => shortWeekdayFormat.format(civilDay(day))

/** « mer. 18 » */
export const formatShortDay = (day: string): string => `${formatShortWeekday(day)} ${dayNumber(day)}`

/** « M » : l'initiale du jour, sur sa pastille. */
export const weekdayInitial = (day: string): string => weekdayFormat.format(civilDay(day)).charAt(0).toUpperCase()

/** Le numéro du jour dans son mois : « 18 ». */
export const dayNumber = (day: string): number => civilDay(day).getUTCDate()

/**
 * Le jour dans une phrase, hors d'aujourd'hui, demain et hier : « mardi » dans la semaine qui l'entoure, « mardi 10 » au-delà de six
 * jours, où le nom seul pourrait être celui de deux jours.
 */
export const formatWeekdayIn = (today: string, day: string): string =>
  Math.abs(offsetFrom(today, day)) <= 6 ? weekdayFormat.format(civilDay(day)) : formatWeekdayNumber(day)

/** Un jour de l'API qui existe au calendrier : `2026-02-30` a la forme d'un jour, pas l'existence. */
export function isDay(day: string): boolean {
  return DAY.test(day) && civilDay(day).toISOString().slice(0, 10) === day
}

/** « samedi 14 novembre » dans l'année de `today`, « mercredi 1er janvier 2025 » hors d'elle. */
export function formatLongDay(day: string, today: string): string {
  const date = civilDay(day)
  const year = date.getUTCFullYear()
  const long = `${weekdayFormat.format(date)} ${formatDayMonth(day)}`
  return year === civilDay(today).getUTCFullYear() ? long : `${long} ${year}`
}

/** « 19 novembre », « 1er décembre » */
export function formatDayMonth(day: string): string {
  const date = civilDay(day)
  const number = date.getUTCDate()
  return `${number === 1 ? '1er' : number} ${monthFormat.format(date)}`
}

/**
 * Le jour, à Paris, d'un instant que dit l'API (`server_now`), pour un écran dont la réponse ne porte pas son jour : les jours du
 * monde sont ceux du calendrier de Paris (spec § 4.3), quel que soit le fuseau de l'appareil.
 */
export function parisDay(instant: string): string {
  const time = Date.parse(instant)
  if (Number.isNaN(time)) throw new RangeError(`Instant invalide : ${instant}`)
  return parisDayFormat.format(time)
}

/** L'identifiant du titre d'un jour dans la liste : le bandeau y amène la liste et le focus. */
export const dayHeadingId = (day: string): string => `day-${day}`
