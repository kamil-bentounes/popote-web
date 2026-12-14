import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const SCRIPT = fileURLToPath(new URL('./garde-du-build.sh', import.meta.url))
const POLICES = ['fredoka-latin', 'fredoka-latin-ext', 'nunito-latin', 'nunito-latin-ext'].map((nom) => `assets/${nom}.woff2`)
const PRECACHE = ['index.html', ...POLICES]
const PASSERELLE = 'self.skipWaiting();self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));'
// Un service worker qui se conduit comme celui du build (la garde l'exécute : voir `verifie-pwa.mjs`), avec la passerelle (F23+1 : retirer) :
// il prend la main seul pour remplacer celui de l'ancienne appli.
const SW = `
const precache=${JSON.stringify(PRECACHE)},nom="workbox-precache-v2-"+self.registration.scope;
self.addEventListener("install",e=>e.waitUntil((async()=>{const c=await caches.open(nom);for(const u of precache)await c.put(new URL(u,location.href).href,await fetch(new URL(u,location.href).href))})()));
self.addEventListener("activate",e=>e.waitUntil((async()=>{for(const n of await caches.keys())n.includes("-precache-")&&n!==nom&&await caches.delete(n)})()));
self.addEventListener("fetch",e=>{const u=new URL(e.request.url);if(u.origin!==location.origin)return;
if(e.request.mode==="navigate"&&!/^\\/(api|mail|cdn-cgi|\\.well-known)\\//.test(u.pathname))return e.respondWith(caches.match(new URL("index.html",location.href).href));
if(precache.some(p=>new URL(p,location.href).href===u.href))e.respondWith(caches.match(u.href))});
self.addEventListener("message",e=>{e.data?.type==="SKIP_WAITING"&&self.skipWaiting()});
self.addEventListener("push",e=>e.waitUntil(self.registration.showNotification("Popote")));
self.addEventListener("notificationclick",e=>e.waitUntil(self.clients.openWindow(location.origin+"/")));
self.addEventListener("pushsubscriptionchange",()=>{});
${PASSERELLE}`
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

  it('laisse passer le nom de Supabase, que la page de confidentialité doit donner parmi ceux qui reçoivent des données', () => {
    const resultat = garde({ 'assets/a.js': 'var d={name:"Supabase",role:"La base de données et les fichiers."}' })
    expect(resultat.stderr).toBe('')
    expect(resultat.status).toBe(0)
  })

  it.each([
    ['index.html manque', { 'index.html': null }],
    ['sw.js manque', { 'sw.js': null }],
    ['le sw.js ne prend plus la main seul (la passerelle depuis l’ancien service worker l’exige)', { 'sw.js': SW.replace(PASSERELLE, '') }],
    ['le manifeste manque', { 'manifest.webmanifest': null }],
    ['un script en ligne (verifie-build)', { 'index.html': '<html><body><script>x()</script></body></html>' }],
    ['une trace de l’ancien front : l’adresse de sa base', { 'assets/a.js': 'var u="https://x.supabase.co"' }],
    ['une trace de l’ancien front : son client', { 'assets/a.js': 'var h={"X-Client-Info":"supabase-js-web/2.119.0"}' }],
    ['une trace de l’ancien front : sa clé publique', { 'assets/a.js': 'var k="sb_publishable_x"' }],
    ['axe-core dans dist (outil de test, MPL-2.0)', { 'assets/a.js': 'var a="axe-core"' }],
  ])('échoue quand %s', (_nom, surcharges) => {
    expect(garde(surcharges).status).toBe(1)
  })
})
