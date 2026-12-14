import type { CookingBubble, OpenSession } from '../api/ressources/cooking'
import type { MembreDuFoyer } from '../api/ressources/foyer'
import { formatWeekdayName } from '../budget/calendar'
import type { Phrase } from '../textes/budget'
import { cooking as texts } from '../textes/cooking'
import { plan as planTexts } from '../textes/plan'

// Les phrases de l'entrée du monde, écrites à partir de l'état que rend l'API : elle ne rend aucun texte.
// Un jour de l'API est un jour civil (écrit en UTC, qu'aucun fuseau ne décale) ; un instant s'écrit à l'heure de Paris, celle du foyer.
const monthFormat = new Intl.DateTimeFormat('fr-FR', { month: 'short', timeZone: 'UTC' })
const timeFormat = new Intl.DateTimeFormat('fr-FR', { hour: 'numeric', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Paris' })

/** « 15 nov. », « 1er déc. » */
function formatShortDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`)
  const number = date.getUTCDate()
  return `${number === 1 ? '1er' : number} ${monthFormat.format(date)}`
}

const NBSP = '\u00a0'

/** « 11 h 40 », « 9 h » : des espaces insécables, pour qu'une heure ne se coupe jamais en fin de ligne. */
export function formatTime(instant: string): string {
  const parts = Object.fromEntries(timeFormat.formatToParts(new Date(instant)).map((part) => [part.type, part.value]))
  const hour = Number(parts.hour)
  return parts.minute === '00' ? `${hour}${NBSP}h` : `${hour}${NBSP}h${NBSP}${parts.minute}`
}

/** « Session de dimanche » d'après le jour prévu ; sans jour, « Session du 15 nov. », le jour où elle est née (§ 4.2). */
export const sessionName = ({ day, created_on }: Pick<OpenSession, 'day' | 'created_on'>): string =>
  day === null ? texts.sessionOf(formatShortDay(created_on)) : texts.sessionOn(formatWeekdayName(day))

/** Ce que dit la bulle (§ 5). */
export function bubblePhrase(bubble: CookingBubble): Phrase {
  const words = texts.bubble
  switch (bubble.situation) {
    case 'ringing':
      return words.ringing
    case 'cooking':
      return words.cooking(bubble.done, bubble.total)
    case 'to_store':
      return words.toStore(bubble.portions)
    case 'paused':
      return words.paused(bubble.since === null ? null : formatTime(bubble.since))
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
