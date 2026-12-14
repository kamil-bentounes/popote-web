import type { GoAction, ScreenId } from '../api/ressources/assistant'
import { segmentsOf } from './talk-bar-paths'

/**
 * Les écrans que l'API connaît (`ScreenId`) : le type refuse un écran qu'elle ne connaît pas, et en oublier un. C'est aussi la liste
 * fermée des écrans où Popote peut emmener.
 */
const SCREENS: Record<ScreenId, true> = {
  '/': true,
  '/semaine': true,
  '/frigo': true,
  '/cuisiner': true,
  '/cuisiner/nouvelle': true,
  '/budget': true,
  '/budget/operations': true,
  '/budget/point': true,
  '/budget/poser': true,
  '/budget/reglages': true,
  '/budget/banque': true,
  '/budget/banque/perso': true,
  '/budget/banque/renouveler': true,
  '/budget/banque/reprendre': true,
  '/compte': true,
  '/compte/supprimer': true,
  '/compte/partir': true,
  '/compte/quitter': true,
  '/foyer': true,
  '/foyer/retirer/$id': true,
  '/reglages/cuisine': true,
  '/reglages/foyer': true,
  '/reglages/objectifs': true,
  '/reglages/notifications': true,
  '/reglages/aide/bug': true,
}

const PATTERNS = (Object.keys(SCREENS) as ScreenId[]).map((screen) => ({ screen, segments: segmentsOf(screen) })).sort((a, b) => b.segments.length - a.segments.length)

/**
 * L'écran d'où la personne parle à Popote, tel que l'API le nomme : celui du chemin, sinon l'écran connu qui le contient
 * (« /frigo/plat/42 » parle depuis le frigo), sinon l'accueil. Un segment `$nom` vaut un segment quelconque, jamais vide.
 */
export function screenOf(pathname: string): ScreenId {
  const segments = segmentsOf(pathname)
  const found = PATTERNS.find(({ segments: pattern }) =>
    pattern.length <= segments.length && pattern.every((part, index) => (part.startsWith('$') ? segments[index] !== '' : part === segments[index])),
  )
  return found?.screen ?? '/'
}

const isScreen = (screen: string): screen is ScreenId => Object.hasOwn(SCREENS, screen)

const REPORT: ScreenId = '/reglages/aide/bug'

/**
 * Le chemin où emmène un bouton de Popote : un écran de la liste, chaque `$nom` rempli par son paramètre (échappé, ni vide ni `..`), sans
 * paramètre de trop ; sinon rien, et pas de bouton. « Signaler un bug » emporte `origin`, le code de l'écran d'où l'on parle
 * (`screenCode`) : sans lui, le ticket dirait « Aide et bugs ».
 */
export function destinationOf({ screen, params }: GoAction, origin: string): string | null {
  if (!isScreen(screen)) return null
  const names = screen.split('/').filter((part) => part.startsWith('$'))
  if (Object.keys(params).length !== names.length) return null
  let path: string = screen
  for (const name of names) {
    const value = params[name.slice(1)]
    // `.` et `..` passeraient l'échappement et changeraient d'écran.
    if (value === undefined || value === '' || value === '.' || value === '..') return null
    path = path.replace(name, encodeURIComponent(String(value)))
  }
  return screen === REPORT ? `${path}?${new URLSearchParams({ ecran: origin })}` : path
}
