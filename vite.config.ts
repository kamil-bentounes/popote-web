import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

/*
 * Passerelle depuis l'ancien service worker (F23+1 : retirer, avec `--passerelle` de `scripts/garde-du-build.sh`, une fois la bascule de la prod
 * faite et quelques semaines passées : un seul déploiement abandonnerait les téléphones qui n'ont pas ouvert l'appli entre-temps).
 * L'ancienne appli est une PWA déjà installée sur les téléphones, `autoUpdate` : son `sw.js` (même fichier, même portée) est remplacé par
 * celui-ci, qui ATTENDRAIT (`registerType: 'prompt'`) tandis que la page ancienne, sans bandeau, resterait servie jusqu'à la fermeture
 * complète de l'appli. `skipWaiting` et `clientsClaim` au démarrage le font prendre la main une fois ; le bandeau « Recharger » ne devrait pas
 * s'afficher tant qu'ils sont là (non vérifié) (le nouveau service worker n'attend jamais). Risque assumé pendant cette fenêtre : une page ancienne sous le
 * nouveau service worker peut perdre ses morceaux de code. `scripts/passerelle.test.mjs` garde la config et la garde d'accord.
 */
const PASSERELLE_ANCIEN_SW = true

const page = (nom: string) => fileURLToPath(new URL(nom, import.meta.url))

const HORS_DU_DEMARRAGE = /\.html$|[\\/]src[\\/](?:main\.tsx$|banc[\\/])/

// Le fond de tous les écrans, lu du jeton du système : la PWA (manifeste, barre d'état) ne l'écrit pas une seconde fois.
const creme = /--color-creme:\s*(#[0-9A-Fa-f]{6})/.exec(readFileSync(page('src/styles/jetons.css'), 'utf8'))?.[1]
if (creme === undefined) throw new Error('--color-creme introuvable dans src/styles/jetons.css')

export default defineConfig(({ mode }) => ({
  plugins: [
    // La doc exige le plugin du routeur AVANT `react()`. Le test voisin des routes n'est pas une route (le motif vise son nom exact : une vraie route `x.test.tsx` resterait une route).
    tanstackRouter({ target: 'react', autoCodeSplitting: true, routeFileIgnorePattern: '^routes\\.test\\.tsx$' }),
    react(),
    tailwindcss(),
    VitePWA({
      // `prompt` : le nouveau service worker ATTEND ; `MiseAJour` propose de recharger, jamais de rechargement forcé. L'inscription est
      // faite par un module (`virtual:pwa-register/react`), jamais par un `<script>` en ligne que la CSP refuserait.
      registerType: 'prompt',
      injectRegister: false,
      workbox: {
        ...(PASSERELLE_ANCIEN_SW && { skipWaiting: true, clientsClaim: true }),
        cleanupOutdatedCaches: true,
        navigateFallback: 'index.html',
        // Le repli de navigation (la page de l'appli) ne remplace jamais : l'API, les images des mails de rappel, ce que l'hébergeur ou un
        // accès protégé sert (`/cdn-cgi/`, `/.well-known/`), ni un fichier qui a une extension (une licence, `robots.txt`) et qu'il faut
        // recevoir tel quel.
        navigateFallbackDenylist: [/^\/api\//, /^\/mail\//, /^\/cdn-cgi\//, /^\/\.well-known\//, /\/[^/?]+\.[^/]+$/],
        // Aucune route d'exécution : rien de ce que l'appli demande à l'API n'est jamais mis en cache.
        runtimeCaching: [],
        // Les polices sont précachées (hors ligne, la page s'ouvre avec ses polices) ; les images des mails ne le sont pas.
        globPatterns: ['**/*.{js,css,html,woff2,png,svg}'],
        globIgnores: ['mail/**', '**/*.map'],
      },
      manifest: {
        id: '/',
        name: 'Popote',
        short_name: 'Popote',
        lang: 'fr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        description: 'Ce qu’on mange et ce que ça coûte, à deux.',
        // Le fond de tous les écrans : `scripts/verifie-pwa.mjs` compare ces deux couleurs au jeton du système.
        background_color: creme,
        theme_color: creme,
        icons: [
          { src: '/icone-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icone-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icone-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  build: {
    // Une police sous 4 096 octets serait incorporée en `data:font/woff2`, que la CSP (`font-src 'self'`) refuse
    // en silence : `fredoka-latin-ext.woff2` en fait 4 576, à 480 octets de la limite. Rien n'est incorporé.
    assetsInlineLimit: 0,
    rolldownOptions: {
      // Le banc est une seconde entrée, construite seulement en mode `banc` (`npm run build:banc`) : un build normal n'a que
      // `index.html`, et `scripts/verifie-build.mjs` refuse un `banc.html` sans `--banc`.
      ...(mode === 'banc' && { input: { main: page('index.html'), banc: page('banc.html') } }),
      // Ce que le démarrage charge d'office tient en un seul morceau. Sans ce groupe, chaque module que le démarrage partage avec
      // un écran chargé à la demande devient son propre petit fichier, chaque écran de plus en ajoute, et chaque requête porte
      // ses en-têtes : le budget JavaScript de `/entrer` les paie (docs/performance.md). Les entrées et le banc restent hors du
      // groupe : réunis, chaque page exécuterait le démarrage de l'autre.
      output: { codeSplitting: { groups: [{ name: 'demarrage', tags: ['$initial'], test: (id) => !HORS_DU_DEMARRAGE.test(id) }] } },
    },
  },
  test: {
    // Trois projets qui héritent de la configuration racine (`extends` vaut `true` par défaut).
    projects: [
      {
        // Le module virtuel de l'inscription du service worker n'existe que dans le build : un module inerte le remplace dans les tests.
        resolve: { alias: { 'virtual:pwa-register/react': page('src/test/pwa-register-react.ts') } },
        test: {
          name: 'web',
          environment: 'happy-dom',
          include: ['src/**/*.test.{ts,tsx}'],
          setupFiles: ['src/test/setup.ts'],
        },
      },
      { test: { name: 'relais', environment: 'node', include: ['relais/**/*.test.ts'] } },
      { test: { name: 'scripts', environment: 'node', include: ['scripts/**/*.test.{ts,mjs}', 'e2e/**/*.test.ts'] } },
    ],
  },
}))
