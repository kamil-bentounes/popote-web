import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { creme, problemesDuManifeste, problemesDuServiceWorker, verifiePwa } from './verifie-pwa.mjs'

const SCRIPT = fileURLToPath(new URL('./verifie-pwa.mjs', import.meta.url))
const JETONS = '@theme { --color-creme: #FFF3D9; --color-encre: #1B1B1B; }'

const POLICES = ['fredoka-latin', 'fredoka-latin-ext', 'nunito-latin', 'nunito-latin-ext'].map((nom) => `assets/${nom}-abc.woff2`)
const precache = (urls) => `[${urls.map((url) => `{url:${JSON.stringify(url)},revision:null}`).join(',')}]`
const PRECACHE_PROPRE = ['index.html', 'icone-192.png', 'assets/index-abc.js', ...POLICES]
const DENYLIST_PROPRE = '[/^\\/api\\//,/^\\/mail\\//,/^\\/cdn-cgi\\//,/^\\/\\.well-known\\//,/\\/[^/?]+\\.[^/]+$/]'

// La forme que `vite-plugin-pwa` rend en `prompt` (rejouée à la construction) : l'écouteur du message, le précache, le repli de navigation.
function sw({ demarrage = '', ecouteur = 'self.addEventListener("message",e=>{e.data&&"SKIP_WAITING"===e.data.type&&self.skipWaiting()}),', urls = PRECACHE_PROPRE, denylist = DENYLIST_PROPRE, apres = '', nettoie = 'e.cleanupOutdatedCaches(),' } = {}) {
  return (
    `define(["./workbox-1"],function(e){"use strict";${demarrage}${ecouteur}e.precacheAndRoute(${precache(urls)},{}),${nettoie}` +
    `e.registerRoute(new e.NavigationRoute(e.createHandlerBoundToURL("index.html"),{denylist:${denylist}}))${apres}});`
  )
}

describe('le service worker', () => {
  it('rend rien à redire à la forme prompt de vite-plugin-pwa', () => {
    expect(problemesDuServiceWorker(sw())).toEqual([])
  })

  it.each([
    ['la règle `/api/` retirée du refus de repli', sw({ denylist: '[/^\\/mail\\//,/^\\/cdn-cgi\\//,/^\\/\\.well-known\\//]' }), "ne refuse pas /api/v1/me"],
    ['la règle `/mail/` retirée du refus de repli', sw({ denylist: '[/^\\/api\\//]' }), 'ne refuse pas /mail/lasagnes.png'],
    ['un refus de repli qui n’en est pas un (un texte)', sw({ denylist: '["/api/"]' }), 'ne refuse pas /api/v1/me'],
    ['une route d’exécution qui reconnaît /api/', sw({ apres: ',e.registerRoute(/\\/api\\//,new e.StaleWhileRevalidate)' }), 'reconnaît /api/v1/me'],
    ['une route d’exécution par fonction qui reconnaît /api/', sw({ apres: ',e.registerRoute(({url:t})=>t.pathname.startsWith("/api/"),new e.NetworkFirst)' }), 'reconnaît /api/v1/me'],
    ['une route d’exécution qui reconnaît tout', sw({ apres: ',e.registerRoute(()=>!0,new e.NetworkFirst)' }), 'reconnaît /api/v1/me'],
    ['`/cdn-cgi/` retiré du refus de repli', sw({ denylist: '[/^\\/api\\//,/^\\/mail\\//,/^\\/\\.well-known\\//]' }), 'ne refuse pas /cdn-cgi/access/authorized'],
    ['un refus de repli qui refuse aussi les pages de l’appli', sw({ denylist: '[/./]' }), 'refuse /accueil'],
    ['une route d’exécution enregistrée, même sans rapport avec l’API', sw({ apres: ',e.registerRoute(/\\.png$/,new e.CacheFirst)' }), 'aucune par conception'],
    ['un gestionnaire par défaut qui mettrait tout en cache', sw({ apres: ',e.setDefaultHandler(new e.CacheFirst)' }), 'setDefaultHandler'],
    ['un écouteur `fetch` écrit à la main', sw({ apres: ',self.addEventListener("fetch",()=>{})' }), 'écoute fetch'],
    ['une adresse de précache avec une contre-barre (lue comme //hôte)', sw({ urls: [...PRECACHE_PROPRE, '\\\\evil.test/a.js'] }), 'hors de notre origine'],
    ['une adresse de précache relative qui mène à l’API', sw({ urls: [...PRECACHE_PROPRE, './api/v1/me'] }), 'API ou une image de mail'],
    ['une adresse de précache qui remonte vers l’API', sw({ urls: [...PRECACHE_PROPRE, 'assets/../api/v1/me'] }), 'API ou une image de mail'],
    ['une adresse de précache précédée d’un blanc', sw({ urls: [...PRECACHE_PROPRE, ' //evil.test/a.js'] }), 'hors de notre origine'],
    ['une URL de l’API dans le précache', sw({ urls: [...PRECACHE_PROPRE, 'api/v1/me'] }), 'API ou une image de mail'],
    ['une URL de l’API absolue dans le précache', sw({ urls: [...PRECACHE_PROPRE, '/api/healthz'] }), 'API ou une image de mail'],
    ['une URL d’un autre site dans le précache', sw({ urls: [...PRECACHE_PROPRE, 'https://evil.test/a.js'] }), 'hors de notre origine'],
    ['une URL sans schéma (//hôte) dans le précache', sw({ urls: [...PRECACHE_PROPRE, '//evil.test/a.js'] }), 'hors de notre origine'],
    ['une image de mail dans le précache', sw({ urls: [...PRECACHE_PROPRE, 'mail/ticket.png'] }), 'image de mail'],
    ['index.html absent du précache', sw({ urls: PRECACHE_PROPRE.filter((url) => url !== 'index.html') }), 'dans le précache : hors ligne'],
    ['une police woff2 absente du précache', sw({ urls: PRECACHE_PROPRE.slice(0, -1) }), 'police(s) woff2'],
    ['l’activation forcée au démarrage', sw({ demarrage: 'self.skipWaiting(),' }), 'skipWaiting'],
    ['pas d’écouteur du message SKIP_WAITING', sw({ ecouteur: '' }), 'écoute pas le message'],
    ['pas de nettoyage des anciens caches', sw({ nettoie: '' }), 'cleanupOutdatedCaches'],
    ['pas de repli de navigation', 'define(["./w"],function(e){e.cleanupOutdatedCaches(),self.addEventListener("message",()=>{}),e.precacheAndRoute(' + precache(PRECACHE_PROPRE) + ',{})});', 'aucun repli de navigation'],
    ['un fichier qui ne s’exécute pas', 'define(["./w"],function(e){e.precacheAndRoute(', 'exécute pas'],
  ])('refuse %s', (_nom, contenu, extrait) => {
    expect(problemesDuServiceWorker(contenu).join('\n')).toContain(extrait)
  })

  it('ne se laisse pas tromper par un commentaire ou une chaîne qui cite la règle', () => {
    const sans = sw({ denylist: '[/^\\/mail\\//]' }) + '/* denylist:[/^\\/api\\//] */var t="navigateFallbackDenylist /api/";'
    expect(problemesDuServiceWorker(sans).join('\n')).toContain('ne refuse pas /api/v1/me')
  })

  it('lit un refus de repli à drapeau `g` sans l’état de `lastIndex` (le premier essai ne doit pas masquer le second)', () => {
    const refus = '[/^\\/api\\//g,/^\\/mail\\//g,/^\\/cdn-cgi\\//g,/^\\/\\.well-known\\//g]'
    expect(problemesDuServiceWorker(sw({ denylist: refus }))).toEqual([])
  })

  it('accepte un sw.js de retour arrière (selfDestroying) seulement avec l’option, et le refuse sinon', () => {
    const detruit =
      "self.addEventListener('install',(e)=>{self.skipWaiting()});self.addEventListener('activate',(e)=>{self.registration.unregister()});"
    expect(problemesDuServiceWorker(detruit, { retourArriere: true })).toEqual([])
    expect(problemesDuServiceWorker(detruit).join('\n')).toContain('écoute install, activate')
    expect(problemesDuServiceWorker(sw(), { retourArriere: true }).join('\n')).toContain('ne se désinscrit pas')
    expect(problemesDuServiceWorker(detruit + 'define(["./w"],function(e){e.precacheAndRoute([{url:"index.html",revision:null}])});', { retourArriere: true }).join('\n')).toContain('garde un précache')
  })

  describe('la passerelle depuis l’ancien service worker (F23+1 : retirer)', () => {
    const PASSERELLE = sw({ demarrage: 'self.skipWaiting(),e.clientsClaim(),', ecouteur: '' })

    it('accepte un sw.js qui prend la main seul, et le refuse sans la passerelle', () => {
      expect(problemesDuServiceWorker(PASSERELLE, { passerelle: true })).toEqual([])
      expect(problemesDuServiceWorker(PASSERELLE).join('\n')).toContain('skipWaiting')
      expect(problemesDuServiceWorker(PASSERELLE).join('\n')).toContain('clientsClaim')
    })

    it.each([
      ['sans skipWaiting', sw({ demarrage: 'e.clientsClaim(),', ecouteur: '' })],
      ['sans clientsClaim', sw({ demarrage: 'self.skipWaiting(),', ecouteur: '' })],
      ['le sw.js en attente (forme prompt)', sw()],
    ])('refuse %s : l’ancien service worker resterait aux commandes', (_nom, contenu) => {
      expect(problemesDuServiceWorker(contenu, { passerelle: true }).join('\n')).toContain('ne prend pas la main seul')
    })

    it('garde les autres contrôles (le précache, le refus de /api/)', () => {
      expect(problemesDuServiceWorker(sw({ demarrage: 'self.skipWaiting(),e.clientsClaim(),', denylist: '[/^\\/mail\\//]' }), { passerelle: true }).join('\n')).toContain('ne refuse pas /api/v1/me')
    })
  })

  it('accepte une entrée de précache écrite comme une simple chaîne', () => {
    const contenu = sw().replace(/\{url:"index\.html",revision:null\}/, '"index.html"')
    expect(problemesDuServiceWorker(contenu)).toEqual([])
  })
})

const MANIFESTE = {
  id: '/', name: 'Popote', short_name: 'Popote', lang: 'fr', start_url: '/', scope: '/', display: 'standalone',
  background_color: '#FFF3D9', theme_color: '#FFF3D9',
  icons: [
    { src: '/icone-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icone-512.png', sizes: '512x512', type: 'image/png' },
    { src: '/icone-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}
const toutExiste = () => true

describe('le manifeste', () => {
  it('lit le fond de tous les écrans dans les jetons', () => {
    expect(creme(JETONS)).toBe('#FFF3D9')
    expect(creme('@theme { --color-encre: #000000; }')).toBeUndefined()
  })

  it('un manifeste complet passe, les couleurs se comparent sans tenir compte de la casse', () => {
    expect(problemesDuManifeste(MANIFESTE, '#fff3d9', toutExiste)).toEqual([])
  })

  it.each([
    ['sans `lang`', { ...MANIFESTE, lang: undefined }, 'lang'],
    ['sans `id`', { ...MANIFESTE, id: undefined }, 'id'],
    ['un `scope` qui n’est pas la racine', { ...MANIFESTE, scope: '/app/' }, 'scope'],
    ['un affichage qui n’est pas « standalone »', { ...MANIFESTE, display: 'browser' }, 'display'],
    ['un fond qui n’est pas le jeton', { ...MANIFESTE, background_color: '#ffffff' }, 'background_color'],
    ['une couleur de barre qui n’est pas le jeton', { ...MANIFESTE, theme_color: '#2F5D45' }, 'theme_color'],
    ['sans icône maskable', { ...MANIFESTE, icons: MANIFESTE.icons.slice(0, 2) }, 'maskable'],
    ['sans icône 192', { ...MANIFESTE, icons: MANIFESTE.icons.filter((i) => i.sizes !== '192x192') }, '192x192'],
  ])('refuse un manifeste %s', (_nom, manifeste, extrait) => {
    expect(problemesDuManifeste(manifeste, '#FFF3D9', toutExiste).join('\n')).toContain(extrait)
  })

  it('refuse une icône qui n’est pas un fichier du build', () => {
    expect(problemesDuManifeste(MANIFESTE, '#FFF3D9', (src) => src !== '/icone-512.png').join('\n')).toContain('/icone-512.png')
  })
})

let dossier
beforeEach(() => (dossier = mkdtempSync(join(tmpdir(), 'pwa-'))))
afterEach(() => rmSync(dossier, { recursive: true, force: true }))

const PAGE = (couleur = '#FFF3D9', apple = '<link rel="apple-touch-icon" href="/apple-touch-icon.png">') =>
  `<!doctype html><html lang="fr"><head><meta name="theme-color" content="${couleur}"><link rel="icon" href="/favicon.svg">${apple}</head><body></body></html>`
const DIST = {
  'sw.js': sw(),
  'manifest.webmanifest': JSON.stringify(MANIFESTE),
  'index.html': PAGE(),
  'icone-192.png': '', 'icone-512.png': '', 'icone-maskable.png': '', 'apple-touch-icon.png': '', 'favicon.svg': '',
}
function dist(surcharges = {}) {
  for (const [chemin, contenu] of Object.entries({ ...DIST, ...surcharges })) {
    if (contenu === null) continue
    mkdirSync(dirname(join(dossier, chemin)), { recursive: true })
    writeFileSync(join(dossier, chemin), contenu)
  }
  return verifiePwa(dossier, { jetons: JETONS })
}

describe('verifiePwa', () => {
  it('un dist conforme passe', () => {
    expect(dist()).toEqual([])
  })

  it.each([
    ['sw.js manque', { 'sw.js': null }, 'sw.js manque'],
    ['le manifeste manque', { 'manifest.webmanifest': null }, 'manifest.webmanifest manque'],
    ['le manifeste est illisible', { 'manifest.webmanifest': '{' }, 'illisible'],
    ['index.html manque', { 'index.html': null }, 'index.html manque'],
    ['registerSW.js existe (inscription par un script)', { 'registerSW.js': 'x' }, 'registerSW.js existe'],
    ['la barre d’état n’a pas la couleur du jeton', { 'index.html': PAGE('#2F5D45') }, 'theme-color'],
    ['pas d’apple-touch-icon', { 'index.html': PAGE('#FFF3D9', '') }, 'apple-touch-icon'],
    ['l’icône de la page manque dans le build', { 'favicon.svg': null }, 'favicon.svg'],
    ['une icône du manifeste manque dans le build', { 'icone-512.png': null }, '/icone-512.png'],
    ['le sw.js renvoie un problème (le message dit d’où il vient)', { 'sw.js': sw({ ecouteur: '' }) }, 'sw.js : '],
  ])('refuse un dist où %s', (_nom, surcharges, extrait) => {
    expect(dist(surcharges).join('\n')).toContain(extrait)
  })

  it('refuse des jetons sans --color-creme', () => {
    expect(verifiePwa(dossier, { jetons: '@theme {}' })).toEqual(['--color-creme introuvable dans les jetons'])
  })
})

describe('en ligne de commande', () => {
  const lance = (...args) => spawnSync('node', [SCRIPT, ...args], { encoding: 'utf8' })

  it('réussit sur un dist conforme et échoue avec un code 1 sinon', () => {
    dist()
    const jetons = join(dossier, 'jetons.css')
    writeFileSync(jetons, JETONS)
    expect(lance(dossier, '--jetons', jetons).status).toBe(0)
    writeFileSync(join(dossier, 'sw.js'), sw({ demarrage: 'self.skipWaiting(),' }))
    const echec = lance(dossier, '--jetons', jetons)
    expect(echec.status).toBe(1)
    expect(echec.stderr).toContain('skipWaiting')
  })

  it('--retour-arriere accepte le sw.js qui se désinscrit', () => {
    dist({ 'sw.js': "self.addEventListener('install',()=>{});self.addEventListener('activate',()=>{self.registration.unregister()});" })
    const jetons = join(dossier, 'jetons.css')
    writeFileSync(jetons, JETONS)
    expect(lance(dossier, '--jetons', jetons).status).toBe(1)
    expect(lance(dossier, '--jetons', jetons, '--retour-arriere').status).toBe(0)
  })

  it('refuse un dossier ou des jetons absents', () => {
    expect(lance(join(dossier, 'absent')).status).toBe(1)
    expect(lance(dossier, '--jetons', join(dossier, 'absent.css')).status).toBe(1)
  })
})
