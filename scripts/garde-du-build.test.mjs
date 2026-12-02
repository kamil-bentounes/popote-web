import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const SCRIPT = fileURLToPath(new URL('./garde-du-build.sh', import.meta.url))
const POLICES = ['fredoka-latin', 'fredoka-latin-ext', 'nunito-latin', 'nunito-latin-ext'].map((nom) => `assets/${nom}.woff2`)
const ENTREES = ['index.html', ...POLICES].map((url) => `{url:"${url}",revision:null}`).join(',')
const SW =
  // La passerelle (F23+1 : retirer) : le service worker prend la main seul pour remplacer celui de l'ancienne appli.
  'define(["./workbox-1"],function(e){"use strict";self.skipWaiting(),e.clientsClaim(),' +
  `e.precacheAndRoute([${ENTREES}],{}),e.cleanupOutdatedCaches(),` +
  'e.registerRoute(new e.NavigationRoute(e.createHandlerBoundToURL("index.html"),{denylist:[/^\\/api\\//,/^\\/mail\\//,/^\\/cdn-cgi\\//,/^\\/\\.well-known\\//]}))});'
const CREME = '#FFF3D9'
const MANIFESTE = JSON.stringify({
  id: '/', name: 'Popote', short_name: 'Popote', lang: 'fr', start_url: '/', scope: '/', display: 'standalone', background_color: CREME, theme_color: CREME,
  icons: [
    { src: '/i192.png', sizes: '192x192' },
    { src: '/i512.png', sizes: '512x512' },
    { src: '/imask.png', sizes: '512x512', purpose: 'maskable' },
  ],
})
const PROPRE = {
  'index.html': `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="theme-color" content="${CREME}"><link rel="apple-touch-icon" href="/apple.png"><script type="module" src="/assets/a.js"></script></head><body></body></html>`,
  'sw.js': SW,
  'manifest.webmanifest': MANIFESTE,
  'apple.png': '', 'i192.png': '', 'i512.png': '', 'imask.png': '',
  'assets/a.js': 'console.log("ok")',
  ...Object.fromEntries(POLICES.map((police) => [police, 'wOF2'])),
}

let dossier
beforeEach(() => (dossier = mkdtempSync(join(tmpdir(), 'garde-'))))
afterEach(() => rmSync(dossier, { recursive: true, force: true }))

function garde(surcharges = {}) {
  for (const [chemin, contenu] of Object.entries({ ...PROPRE, ...surcharges })) {
    if (contenu === null) continue
    mkdirSync(dirname(join(dossier, chemin)), { recursive: true })
    writeFileSync(join(dossier, chemin), contenu)
  }
  return spawnSync('bash', [SCRIPT, dossier], { encoding: 'utf8', env: { PATH: process.env.PATH } })
}

describe('garde-du-build.sh', () => {
  it('réussit sur un dist propre', () => {
    const resultat = garde()
    expect(resultat.stderr).toBe('')
    expect(resultat.status).toBe(0)
  })

  it.each([
    ['index.html manque', { 'index.html': null }],
    ['sw.js manque', { 'sw.js': null }],
    ['le sw.js ne prend plus la main seul (la passerelle depuis l’ancien service worker l’exige)', { 'sw.js': SW.replace('self.skipWaiting(),e.clientsClaim(),', '') }],
    ['le manifeste manque', { 'manifest.webmanifest': null }],
    ['un script en ligne (verifie-build)', { 'index.html': '<html><body><script>x()</script></body></html>' }],
    ['une trace de l’ancien front', { 'assets/a.js': 'var u="https://x.supabase.co"' }],
    ['axe-core dans dist (outil de test, MPL-2.0)', { 'assets/a.js': 'var a="axe-core"' }],
  ])('échoue quand %s', (_nom, surcharges) => {
    expect(garde(surcharges).status).toBe(1)
  })
})
