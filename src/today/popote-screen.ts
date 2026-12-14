import type { ScreenId } from '../api/ressources/assistant'
import { segmentsOf } from './talk-bar-paths'

/** Les écrans que l'API connaît (`ScreenId`) : le type refuse un écran qu'elle ne connaît pas, et en oublier un. */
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
