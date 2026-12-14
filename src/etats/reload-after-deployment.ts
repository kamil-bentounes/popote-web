/**
 * La date du dernier rechargement fait seul, gardée pour la session de l'onglet. Deux lecteurs la partagent : l'écran d'erreur d'une
 * route (`ErreurRoute`, un morceau de code retiré par un déploiement) et le script du démarrage (`public/startup-failure.js`, l'entrée
 * elle-même absente) : à eux deux, ils ne rechargent qu'une fois par déploiement, jamais en boucle.
 */
const RELOAD_MARK = 'popote:rechargement-apres-deploiement'
// Plus long qu'un rechargement qui échoue de nouveau, plus court que l'écart entre deux déploiements.
export const MIN_GAP_BETWEEN_RELOADS_MS = 5 * 60_000

/**
 * La page peut-elle se recharger seule maintenant ? La tentative est notée dans tous les cas : un échec qui suit de près (le morceau
 * manque encore, ou on est hors ligne) laisse l'écran à la personne. Sans session lisible, rien n'empêcherait une boucle : pas de
 * rechargement seul.
 */
export function mayReloadAlone(now: number): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_MARK))
    sessionStorage.setItem(RELOAD_MARK, String(now))
    return !(now - last < MIN_GAP_BETWEEN_RELOADS_MS)
  } catch {
    return false
  }
}
