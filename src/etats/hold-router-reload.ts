import { onlineManager } from '@tanstack/react-query'

// La clé du routeur (`lazyRouteComponent` de `@tanstack/react-router`) : posée, elle retient son rechargement pour ce message d'échec.
const ROUTER_RELOAD_KEY = 'tanstack_router_reload:'

/**
 * Hors ligne, un morceau de code de route qui n'a pas pu être chargé ne recharge pas la page : sans service worker (première visite,
 * navigation privée), le navigateur remplacerait l'appli par sa propre page d'erreur, et rien ne reviendrait avec le réseau. Le routeur
 * recharge une fois par message d'échec : la clé posée d'avance l'en retient, et l'échec arrive à l'écran d'erreur de la route, qui
 * recharge au retour du réseau (`ErreurRoute`). En ligne (un déploiement a retiré l'ancien fichier), le routeur garde son rechargement.
 * Vite signale chaque `import()` qui échoue par `vite:preloadError`, avant que l'échec n'arrive au routeur.
 */
export function holdRouterReloadWhileOffline(target: Window): void {
  target.addEventListener('vite:preloadError', (event) => {
    const { payload } = event as Event & { payload?: unknown }
    if (onlineManager.isOnline() || !(payload instanceof Error)) return
    try {
      target.sessionStorage.setItem(`${ROUTER_RELOAD_KEY}${payload.message}`, '1')
    } catch {
      // Sans session lisible, le routeur ne lit pas sa clé non plus : rien à retenir.
    }
  })
}
