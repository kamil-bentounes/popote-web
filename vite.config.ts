import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { versionDuFront } from './scripts/version-du-front.ts'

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
    versionDuFront(),
    VitePWA({
      // Le service worker est le nôtre (`src/sw/sw.ts`) : il porte le précache, le repli de navigation, la mise à jour sur demande et la
      // passerelle depuis l'ancienne appli ; le plugin n'y injecte que la liste du précache (`self.__WB_MANIFEST`).
      strategies: 'injectManifest',
      srcDir: 'src/sw',
      filename: 'sw.ts',
      // `prompt` : le nouveau service worker ATTEND ; `MiseAJour` propose de recharger, jamais de rechargement forcé. L'inscription est
      // faite par un module (`virtual:pwa-register/react`), jamais par un `<script>` en ligne que la CSP refuserait.
      registerType: 'prompt',
      injectRegister: false,
      injectManifest: {
        injectionPoint: 'self.__WB_MANIFEST',
        // Les polices sont précachées (hors ligne, la page s'ouvre avec ses polices) ; les images des mails ne le sont pas.
        // `version.json` aussi : la version lue hors ligne, ou derrière une mise à jour en attente, est celle des scripts qui tournent.
        globPatterns: ['**/*.{js,css,html,woff2,png,svg}', 'version.json'],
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
