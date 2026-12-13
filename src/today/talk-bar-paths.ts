/**
 * Les routes sans la barre « Parle-moi » (plan, H1 ; spec § 3), en un seul tableau : toute autre route d'une personne qui a un
 * foyer la montre. Les écrans de preuve et de suppression d'« Entrer » y sont : sur un petit écran, la barre pourrait recouvrir
 * leur bouton à maintenir. Un segment `$nom` vaut un segment quelconque, jamais vide.
 */
export const PATHS_WITHOUT_TALK_BAR = [
  '/entrer',
  '/entrer/code',
  '/entrer/cle',
  '/invitation',
  '/bienvenue',
  '/sans-foyer',
  '/adieu',
  '/compte/supprimer',
  '/foyer/retirer/$id',
] as const

/** Ce chemin montre-t-il la barre ? Le routeur ne distingue ni la casse ni la barre finale : nous non plus. */
export function showsTalkBar(pathname: string): boolean {
  const segments = segmentsOf(pathname)
  return !PATHS_WITHOUT_TALK_BAR.some((pattern) => matches(segmentsOf(pattern), segments))
}

/** Les segments d’un chemin, en minuscules, sans la barre finale : « /Foyer/retirer/ » donne `["foyer", "retirer"]`. */
export function segmentsOf(path: string): string[] {
  return path.toLowerCase().replace(/\/$/, '').split('/').slice(1)
}

function matches(pattern: string[], segments: string[]): boolean {
  return pattern.length === segments.length && pattern.every((part, index) => (part.startsWith('$') ? segments[index] !== '' : part === segments[index]))
}
