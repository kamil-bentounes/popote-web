import type { CookingBubble, CookingState, OpenSession } from '../api/ressources/cooking'
import type { MembreDuFoyer } from '../api/ressources/foyer'
import { daysBetween, formatWeekday, formatWeekdayName, parisDay } from '../budget/calendar'
import type { Phrase } from '../textes/budget'
import { cooking as texts } from '../textes/cooking'
import { plan as planTexts } from '../textes/plan'
import { alarmPhrase, titleIn } from './kitchenPhrases'

// Les phrases de l'entrée du monde, écrites à partir de l'état que rend l'API : elle ne rend aucun texte.
// Un jour de l'API est un jour civil (écrit en UTC, qu'aucun fuseau ne décale) ; un instant s'écrit à l'heure de Paris, celle du foyer.
const monthFormat = new Intl.DateTimeFormat('fr-FR', { month: 'short', timeZone: 'UTC' })
const timeFormat = new Intl.DateTimeFormat('fr-FR', { hour: 'numeric', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Paris' })

/** « 15 nov. », « 1er déc. » ; « 1er janv. 2099 » quand ce n'est pas l'année d'aujourd'hui. */
function formatShortDay(day: string, today: string): string {
  const date = new Date(`${day}T00:00:00Z`)
  const number = date.getUTCDate()
  const year = day.slice(0, 4) === today.slice(0, 4) ? '' : ` ${date.getUTCFullYear()}`
  return `${number === 1 ? '1er' : number} ${monthFormat.format(date)}${year}`
}

const NBSP = '\u00a0'

/** « 11 h 40 », « 9 h » : des espaces insécables, pour qu'une heure ne se coupe jamais en fin de ligne. */
export function formatTime(instant: string): string {
  const parts = Object.fromEntries(timeFormat.formatToParts(new Date(instant)).map((part) => [part.type, part.value]))
  const hour = Number(parts.hour)
  return parts.minute === '00' ? `${hour}${NBSP}h` : `${hour}${NBSP}h${NBSP}${parts.minute}`
}

// Au-delà d'une semaine, le nom du jour ne dit plus lequel : deux dimanches s'appelleraient pareil.
const WEEK = 7

/** Au-delà, une pause demande aussi s'il faut arrêter : « On reprend, ou on arrête ? » (§ 11.6). */
export const LONG_PAUSE_MS = 24 * 60 * 60_000

/** Le jour où une pause a commencé, à Paris, vu d'un jour d'après : « hier », « mardi », puis « mardi 3 ». */
export function pauseDay(since: string, today: string): string {
  const day = parisDay(since)
  const days = daysBetween(day, today)
  if (days <= 1) return texts.yesterday
  return days < WEEK ? formatWeekdayName(day) : formatWeekday(day)
}

/** Depuis quand dure une pause : son heure le jour même, son jour sinon, qu'une heure seule ferait lire comme une durée. */
function pausedPhrase(since: string | null, now: number): Phrase {
  if (since === null) return texts.bubble.paused(null, false)
  const today = parisDay(new Date(now).toISOString())
  const sameDay = daysBetween(parisDay(since), today) <= 0
  return texts.bubble.paused(sameDay ? formatTime(since) : pauseDay(since, today), now - Date.parse(since) > LONG_PAUSE_MS)
}

/**
 * « Session de dimanche » d'après le jour prévu, s'il tombe dans la semaine qui vient ; sinon « Session du 15 nov. », ce jour-là
 * ou, sans jour, celui où elle est née (§ 4.2). `today` est le jour de Paris où on la lit.
 */
export function sessionName({ day, created_on }: Pick<OpenSession, 'day' | 'created_on'>, today: string): string {
  if (day === null) return texts.sessionOf(formatShortDay(created_on, today))
  const ahead = daysBetween(today, day)
  return ahead >= 0 && ahead < WEEK ? texts.sessionOn(formatWeekdayName(day)) : texts.sessionOf(formatShortDay(day, today))
}

type NamedSession = Pick<OpenSession, 'id' | 'day' | 'created_on' | 'created_at'>

/**
 * Le nom de chaque session d'une liste : deux sessions du même nom y prennent l'heure où elles sont nées, et deux nées dans la même
 * minute leur rang de naissance, que leur ordre dans la liste, rangée par étape, ne donnerait pas de façon stable. Une session hors
 * de la liste (annulée entre-temps) garde son nom seul.
 */
export function sessionNames(sessions: readonly NamedSession[], today: string): (session: NamedSession) => string {
  const born = [...sessions].sort(byBirth).map((session) => ({ session, name: sessionName(session, today) }))
  const timed = distinguish(born, ({ session, name }) => texts.sessionAt(name, formatTime(session.created_at)))
  const ranked = distinguish(timed, ({ name }, rank) => texts.sessionRank(name, rank))
  const nameById = new Map(ranked.map(({ session, name }) => [session.id, name]))
  return (session) => nameById.get(session.id) ?? sessionName(session, today)
}

interface Named {
  session: NamedSession
  name: string
}

/** Par instant de naissance ; au même instant, par identifiant, pour que le rang ne change pas d'une lecture à l'autre. */
function byBirth(first: NamedSession, second: NamedSession): number {
  return Date.parse(first.created_at) - Date.parse(second.created_at) || first.id.localeCompare(second.id)
}

/** Renomme chaque session dont le nom est aussi celui d'une autre, `rank` comptant à partir de 1 dans l'ordre de la liste. */
function distinguish(named: readonly Named[], rename: (entry: Named, rank: number) => string): Named[] {
  const totals = new Map<string, number>()
  for (const { name } of named) totals.set(name, (totals.get(name) ?? 0) + 1)
  const ranks = new Map<string, number>()
  return named.map((entry) => {
    if (totals.get(entry.name) === 1) return entry
    const rank = (ranks.get(entry.name) ?? 0) + 1
    ranks.set(entry.name, rank)
    return { ...entry, name: rename(entry, rank) }
  })
}

/** Ce que la bulle lit de l'état du monde : la bulle, les minuteurs qui sonnent et les titres des sessions. */
type BubbleWorld = Pick<CookingState, 'bubble' | 'ringing'> & { sessions: readonly Pick<OpenSession, 'id' | 'recipes'>[] }

/**
 * « Dring ! » et ce que dit l'alarme de la cuisine (« Sors « Lasagnes » du four. ») pour le premier minuteur échu : celui dont la
 * bulle ouvre la session.
 */
function ringingPhrase({ ringing, sessions }: Omit<BubbleWorld, 'bubble'>): Phrase {
  const timer = ringing[0]
  if (timer === undefined) return texts.bubble.ringing
  const recipes = sessions.find((session) => session.id === timer.session_id)?.recipes ?? []
  return texts.bubble.alarm(alarmPhrase(timer, titleIn(recipes)))
}

/** Ce que dit la bulle (§ 5), lue à l'instant `now`. */
export function bubblePhrase({ bubble, ...world }: BubbleWorld, now: number): Phrase {
  const words = texts.bubble
  switch (bubble.situation) {
    case 'ringing':
      return ringingPhrase(world)
    case 'cooking':
      return words.cooking(bubble.done, bubble.total)
    case 'to_store':
      return words.toStore(bubble.portions)
    case 'paused':
      return pausedPhrase(bubble.since, now)
    case 'ready':
      return words.ready
    case 'shopping':
      return words.shopping(bubble.to_buy)
    case 'menu':
      return bubble.servings < bubble.target ? words.missing(bubble.target - bubble.servings) : words.full(bubble.servings)
    case 'nothing':
      return words.nothing
  }
}

/**
 * Le bouton de la bulle : il ouvre la session (à son étape en cours) ou la liste de courses. Quand rien n'est en cours, aucun :
 * « Nouvelle session », toujours là juste dessous (§ 5), répond à « On cuisine quoi ? ».
 */
export type BubbleAction = { label: string } & ({ to: 'session'; id: string } | { to: 'courses' })

export function bubbleAction(bubble: CookingBubble): BubbleAction | null {
  const words = texts.action
  switch (bubble.situation) {
    case 'ringing':
      return { label: words.see, to: 'session', id: bubble.session_id }
    case 'cooking':
    case 'paused':
      return { label: words.resume, to: 'session', id: bubble.session_id }
    case 'to_store':
      return { label: words.store, to: 'session', id: bubble.session_id }
    case 'ready':
      return { label: words.start, to: 'session', id: bubble.session_id }
    case 'shopping':
      return { label: words.shoppingList, to: 'courses' }
    case 'menu':
      return { label: words.finishMenu, to: 'session', id: bubble.session_id }
    case 'nothing':
      return null
  }
}

/** Un membre du foyer par son prénom ; sans prénom, « Moi » ou « L’autre personne » selon qui regarde. */
export const memberName = (member: MembreDuFoyer) => member.first_name ?? (member.is_me ? planTexts.me : planTexts.otherPerson)
