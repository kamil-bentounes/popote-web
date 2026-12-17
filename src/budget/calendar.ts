// Les jours, les mois et l'heure de lecture viennent de l'API (spec du monde Budget, § 3), jamais de l'horloge de l'appareil.
// Un jour (`2026-11-13`) ou un mois (`2026-11`) de l'API est un jour civil : il s'écrit en UTC, pour qu'aucun fuseau ne le décale.
// Une heure de lecture est un instant : elle s'écrit à l'heure de Paris, celle du foyer.
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

const headerFormat = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' })
const weekdayFormat = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', timeZone: 'UTC' })
const weekdayMonthFormat = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const weekdayNameFormat = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', timeZone: 'UTC' })
const monthFormat = new Intl.DateTimeFormat('fr-FR', { month: 'long', timeZone: 'UTC' })
const shortDayFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'Europe/Paris' })
const parisFormat = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: 'numeric',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Europe/Paris',
})
const monthList = new Intl.ListFormat('fr', { type: 'conjunction' })

function civilDay(day: string): Date {
  if (!DAY.test(day)) throw new RangeError(`Jour invalide : ${day}`)
  return new Date(`${day}T00:00:00Z`)
}

// Le premier jour du mois s'écrit « 1er » (« Vendredi 1er janv. »), qu'Intl écrit « 1 ».
const withFirst = (format: Intl.DateTimeFormat, date: Date): string =>
  format
    .formatToParts(date)
    .map((part) => (part.type === 'day' && part.value === '1' ? '1er' : part.value))
    .join('')

function civilMonth(month: string): Date {
  if (!MONTH.test(month)) throw new RangeError(`Mois invalide : ${month}`)
  return new Date(`${month}-01T00:00:00Z`)
}

/** « Vendredi 13 nov. » */
export function formatDayHeader(day: string): string {
  const text = withFirst(headerFormat, civilDay(day))
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** « jeudi 12 », « mardi 1er » : le jour d'une opération. */
export const formatWeekday = (day: string): string => withFirst(weekdayFormat, civilDay(day))

/** « lundi 30 novembre » : le jour d'une opération qui compte dans un autre mois que le sien. */
export const formatWeekdayMonth = (day: string): string => withFirst(weekdayMonthFormat, civilDay(day))

/** « dimanche » : le jour de la semaine seul. */
export const formatWeekdayName = (day: string): string => weekdayNameFormat.format(civilDay(day))

/**
 * Le jour d'une opération ; son mois aussi, quand elle compte dans un autre mois que le sien (spec du monde Budget, § 10) ou qu'elle
 * n'est pas du mois du budget (`shownMonth`, inconnu quand l'état du budget n'a pas pu être lu) : une liste qui couvre deux mois ne
 * met pas deux « dimanche 6 » côte à côte.
 */
export function formatOperationDay(date: string, countedMonth: string | null | undefined, shownMonth: string | undefined): string {
  const ownMonth = date.slice(0, 7)
  const counted = countedMonth ?? ownMonth
  return ownMonth === counted && ownMonth === (shownMonth ?? counted) ? formatWeekday(date) : formatWeekdayMonth(date)
}

/** Les jours du calendrier de `from` à `to` : 1 pour le lendemain, d'un mois ou d'une année à l'autre. */
export const daysBetween = (from: string, to: string): number => Math.round((civilDay(to).getTime() - civilDay(from).getTime()) / 86_400_000)

/** « novembre » */
export const formatMonth = (month: string): string => monthFormat.format(civilMonth(month))

/** « octobre et novembre » */
export const formatMonths = (months: readonly string[]): string => monthList.format(months.map(formatMonth))

/** Le mois d'après : `2026-12` → `2027-01`. */
export function nextMonth(month: string): string {
  const date = civilMonth(month)
  date.setUTCMonth(date.getUTCMonth() + 1)
  return date.toISOString().slice(0, 7)
}

export const dayOfMonth = (day: string): number => civilDay(day).getUTCDate()

/** Le numéro d'un mois de l'API, de 1 à 12 : `2026-12` → 12. */
export const monthNumber = (month: string): number => civilMonth(month).getUTCMonth() + 1

/** « 1er décembre », « 15 décembre » */
export function formatFirstDay(day: string): string {
  const number = dayOfMonth(day)
  return `${number === 1 ? '1er' : number} ${formatMonth(day.slice(0, 7))}`
}

export interface ReadAt {
  /** `today`, `yesterday`, ou le jour écrit (« 10 nov. ») */
  day: string
  /** « 21 h », « 6 h 07 » */
  time: string
}

function parisParts(instant: string) {
  const date = new Date(instant)
  if (Number.isNaN(date.getTime())) throw new RangeError(`Instant invalide : ${instant}`)
  const parts = Object.fromEntries(parisFormat.formatToParts(date).map((part) => [part.type, part.value]))
  return { date, parts, day: `${parts.year}-${parts.month}-${parts.day}` }
}

/** Quand le compte a été lu, à l'heure de Paris, au regard du jour de l'API (`today`). */
export function formatReadAt(instant: string, today: string): ReadAt {
  const { date, parts, day: readDay } = parisParts(instant)
  const hour = Number(parts.hour)
  const time = parts.minute === '00' ? `${hour} h` : `${hour} h ${parts.minute}`
  const yesterday = civilDay(today)
  yesterday.setUTCDate(yesterday.getUTCDate() - 1)
  if (readDay === today) return { day: 'today', time }
  if (readDay === yesterday.toISOString().slice(0, 10)) return { day: 'yesterday', time }
  return { day: withFirst(shortDayFormat, date), time }
}

/** Le jour de Paris d'un instant : « 2026-11-11 ». */
export const parisDay = (instant: string): string => parisParts(instant).day

/** Le jour d'aujourd'hui à Paris, celui du foyer. */
export const parisToday = (): string => parisDay(new Date().toISOString())

/** Le jour de Paris d'un instant, avec l'année : « 12 mai 2027 », « 1er novembre 2027 ». */
export function formatInstantDay(instant: string): string {
  const { day } = parisParts(instant)
  return `${formatFirstDay(day)} ${day.slice(0, 4)}`
}

/** L'heure d'un instant, à Paris : 21 pour 21 h 07. */
export const parisHour = (instant: string): number => Number(parisParts(instant).parts.hour)

/** Le jour d'un instant, à Paris : « 30 » dans `month`, « 17 octobre » hors de lui (« Chiffres lus le 30 à 21 h »). */
export function formatParisDayIn(instant: string, month: string): string {
  const day = parisDay(instant)
  if (day.slice(0, 7) !== month) return formatFirstDay(day)
  const number = dayOfMonth(day)
  return number === 1 ? '1er' : String(number)
}
