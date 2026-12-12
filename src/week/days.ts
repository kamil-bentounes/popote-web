// Les jours de la semaine viennent de l'API (spec § 3) : un jour (`2026-11-18`) est un jour civil, écrit en UTC pour qu'aucun fuseau ne
// le décale. Les écarts se comptent entre deux jours de l'API (`today` et un autre), jamais contre l'horloge de l'appareil.
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
const DAY_MS = 86_400_000

const weekdayFormat = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', timeZone: 'UTC' })
const weekdayNumberFormat = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', timeZone: 'UTC' })
const shortWeekdayFormat = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', timeZone: 'UTC' })

function civilDay(day: string): Date {
  if (!DAY.test(day)) throw new RangeError(`Jour invalide : ${day}`)
  return new Date(`${day}T00:00:00Z`)
}

/** Le nombre de jours de `today` à `day` : 1 pour demain, -1 pour hier. */
export const offsetFrom = (today: string, day: string): number => Math.round((civilDay(day).getTime() - civilDay(today).getTime()) / DAY_MS)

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

/** L'identifiant du titre d'un jour dans la liste : le bandeau y amène la liste et le focus. */
export const dayHeadingId = (day: string): string => `day-${day}`
