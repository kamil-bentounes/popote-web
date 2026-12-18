import { clientsClaim } from 'workbox-core'
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { installPush } from './push'

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Array<{ url: string; revision: string | null } | string> }

cleanupOutdatedCaches()
// Les fichiers du build, et rien d'autre : ni l'API, ni les images des mails (`globIgnores` de `vite.config.ts`).
precacheAndRoute(self.__WB_MANIFEST)
// Le repli de navigation (la page de l'appli) ne remplace jamais : l'API, les images des mails de rappel, ce que l'hébergeur ou un accès
// protégé sert (`/cdn-cgi/`, `/.well-known/`), ni un fichier qui a une extension (une licence, `robots.txt`) et qu'il faut recevoir tel quel.
// Aucune autre route : rien de ce que l'appli demande à l'API n'est jamais mis en cache.
// Un navigateur peut vider le précache sans retirer le service worker : la navigation va alors telle quelle au réseau. Pas `index.html`
// (le repli de `createHandlerBoundToURL`) : l'hébergeur le redirige vers `/`, et une navigation refuse une réponse redirigée.
registerRoute(
  new NavigationRoute(async ({ request }) => (await matchPrecache('index.html')) ?? fetch(request), {
    denylist: [/^\/api\//, /^\/mail\//, /^\/cdn-cgi\//, /^\/\.well-known\//, /\/[^/?]+\.[^/]+$/],
  }),
)

// `registerType: 'prompt'` : sans la passerelle (plus bas), le nouveau service worker attend ; « Recharger » (`MiseAJour`) envoie ce message.
self.addEventListener('message', (event) => {
  if ((event.data as { type?: unknown } | null)?.type === 'SKIP_WAITING') void self.skipWaiting()
})

installPush(self)

/*
 * F23+1 : retirer, avec `--passerelle` de `scripts/garde-du-build.sh`, une fois la bascule de la prod faite et quelques semaines passées
 * (un seul déploiement abandonnerait les téléphones qui n'ont pas ouvert l'appli entre-temps).
 * Passerelle depuis l'ancien service worker : l'ancienne appli est une PWA déjà installée sur les téléphones, `autoUpdate` ; son `sw.js` (même
 * fichier, même portée) est remplacé par celui-ci, qui ATTENDRAIT tandis que la page ancienne, sans bandeau, resterait servie jusqu'à la
 * fermeture complète de l'appli. Prendre la main au démarrage le fait remplacer l'ancien une fois. Tant que ces deux lignes sont là, chaque
 * version prend aussi la main seule sur les pages ouvertes : `MiseAJour` voit la prise de main (`watchTakeover`) et recharge la page dès
 * qu'aucune saisie ni écriture n'est en cours. Entre-temps, une page ancienne peut perdre ses morceaux de code (elle se recharge alors seule,
 * une fois : `ErreurRoute`). `scripts/passerelle.test.mjs` garde ce fichier et la garde du build d'accord.
 */
void self.skipWaiting()
clientsClaim()
