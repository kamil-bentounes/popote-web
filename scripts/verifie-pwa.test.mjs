import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { creme, problemesDuManifeste, problemesDuServiceWorker, verifiePwa } from './verifie-pwa.mjs'

const SCRIPT = fileURLToPath(new URL('./verifie-pwa.mjs', import.meta.url))
const JETONS = '@theme { --color-creme: #FFF3D9; --color-encre: #1B1B1B; }'

const POLICES = ['fredoka-latin', 'fredoka-latin-ext', 'nunito-latin', 'nunito-latin-ext'].map((nom) => `assets/${nom}-abc.woff2`)
const PRECACHE_PROPRE = ['index.html', 'icone-192.png', 'assets/index-abc.js', ...POLICES]
const REFUS_PROPRE = '[/^\\/api\\//,/^\\/mail\\//,/^\\/cdn-cgi\\//,/^\\/\\.well-known\\//,/\\/[^/?]+\\.[^/]+$/]'
const MESSAGE_PROPRE = 'self.addEventListener("message",e=>{e.data?.type==="SKIP_WAITING"&&self.skipWaiting()});'
const PASSERELLE = 'self.skipWaiting();self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));'
const PUSH_PROPRE = 'self.addEventListener("push",e=>e.waitUntil(self.registration.showNotification("Popote",{data:{navigate:"/"}})));'
const CLIC_PROPRE = 'self.addEventListener("notificationclick",e=>{e.notification.close();const u=new URL(e.notification.data?.navigate??"/",location.origin);e.waitUntil(self.clients.openWindow(u.origin===location.origin?u.href:location.origin+"/"))});'
const RENOUVELLEMENT_PROPRE = 'self.addEventListener("pushsubscriptionchange",()=>{});'

/**
 * Un service worker écrit à la main qui se conduit comme celui du build (`src/sw/sw.ts`, workbox embarqué) : il précache à `install`, efface
 * les précaches périmés à `activate`, sert les fichiers précachés et rend la page de l'appli aux navigations hors du refus. La garde
 * l'exécute : elle juge ce qu'il FAIT, quel que soit le code qui le fait. Chaque option en casse un morceau.
 */
function sw({
  urls = PRECACHE_PROPRE, refus = REFUS_PROPRE, message = MESSAGE_PROPRE, demarrage = PASSERELLE, nettoie = true, navigation = true, route = '', install = '',
  push = PUSH_PROPRE, clic = CLIC_PROPRE, renouvellement = RENOUVELLEMENT_PROPRE,
} = {}) {
  return `
const precache=${JSON.stringify(urls)},refus=${refus},nom="workbox-precache-v2-"+self.registration.scope;
self.addEventListener("install",e=>e.waitUntil((async()=>{${install}const c=await caches.open(nom);for(const u of precache)await c.put(new URL(u,location.href).href,await fetch(new URL(u,location.href).href))})()));
self.addEventListener("activate",e=>e.waitUntil((async()=>{${nettoie ? 'for(const n of await caches.keys())n.includes("-precache-")&&n!==nom&&await caches.delete(n)' : ''}})()));
self.addEventListener("fetch",e=>{const u=new URL(e.request.url);${route}if(u.origin!==location.origin)return;
${navigation ? '' : 'return;'}if(e.request.mode==="navigate"&&!refus.some(r=>r.test(u.pathname)))return e.respondWith(caches.match(new URL("index.html",location.href).href));
if(precache.some(p=>new URL(p,location.href).href===u.href))e.respondWith(caches.match(u.href))});
${message}${push}${clic}${renouvellement}${demarrage}`
}
const PROMPT = sw({ demarrage: '' })
// Le `sw.js` que `vite-plugin-pwa` écrit avec `selfDestroying: true` (le retour arrière de la PWA), recopié de sa version 1.3.0.
const SE_DETRUIT = `
self.addEventListener('install', (e) => {
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  self.registration.unregister()
    .then(() => self.clients.matchAll())
    .then((clients) => {
      clients.forEach((client) => {
        if (client instanceof WindowClient)
          client.navigate(client.url);
      });
      return Promise.resolve();
    })
    .then(() => {
      self.caches.keys().then((cacheNames) => {
        Promise.all(
          cacheNames.map((cacheName) => {
            return self.caches.delete(cacheName);
          }),
        );
      })
    });
});`

/** Le vrai `src/sw/sw.ts`, workbox embarqué, construit comme le fait `vite-plugin-pwa` (le précache injecté à la place de `self.__WB_MANIFEST`). */
async function swConstruit() {
  const entrees = [{ url: 'index.html', revision: 'r1' }, ...PRECACHE_PROPRE.filter((url) => url !== 'index.html').map((url) => ({ url, revision: null }))]
  const [sortie] = await build({
    configFile: false,
    logLevel: 'silent',
    root: fileURLToPath(new URL('..', import.meta.url)),
    define: { 'self.__WB_MANIFEST': JSON.stringify(entrees), 'process.env.NODE_ENV': '"production"' },
    build: { write: false, minify: false, lib: { entry: 'src/sw/sw.ts', formats: ['es'], fileName: 'sw' } },
  })
  return sortie.output[0].code
}

const problemes = async (contenu, options) => (await problemesDuServiceWorker(contenu, options)).join('\n')

describe('le service worker', () => {
  it('n’a rien à redire à un service worker en attente du clic (forme prompt)', async () => {
    expect(await problemesDuServiceWorker(PROMPT)).toEqual([])
  })

  it('n’a rien à redire au service worker construit, workbox embarqué', async () => {
    expect(await problemesDuServiceWorker(await swConstruit(), { passerelle: true })).toEqual([])
  })

  it.each([
    ['la règle `/api/` retirée du refus de repli', sw({ refus: '[/^\\/mail\\//,/^\\/cdn-cgi\\//,/^\\/\\.well-known\\//]' }), 'la navigation vers /api/v1/me'],
    ['la règle `/mail/` retirée du refus de repli', sw({ refus: '[/^\\/api\\//]' }), 'la navigation vers /mail/lasagnes.png'],
    ['`/cdn-cgi/` retiré du refus de repli', sw({ refus: '[/^\\/api\\//,/^\\/mail\\//,/^\\/\\.well-known\\//]' }), 'la navigation vers /cdn-cgi/access/authorized'],
    ['un refus de repli qui refuse aussi les pages de l’appli', sw({ refus: '[/./]' }), 'hors ligne, /accueil'],
    ['aucun repli de navigation', sw({ navigation: false }), 'hors ligne, /entrer'],
    ['une route d’exécution qui reconnaît /api/', sw({ route: 'if(u.pathname.startsWith("/api/"))return e.respondWith(fetch(e.request));' }), 'sw.js répond à /api/v1/me'],
    ['une route d’exécution, même sans rapport avec l’API', sw({ route: 'if(u.pathname.endsWith(".png"))return e.respondWith(fetch(e.request));' }), 'répond à /images/inconnue.png'],
    ['un gestionnaire par défaut qui répond à tout', sw({ route: 'return e.respondWith(fetch(e.request));' }), 'répond à https://ailleurs.test/script.js'],
    ['une navigation vers l’API servie par le réseau, mais par le service worker', sw({ route: 'if(e.request.mode==="navigate"&&u.pathname.startsWith("/api/"))return e.respondWith(fetch(e.request));' }), 'la navigation vers /api/v1/me'],
    ['un écouteur inconnu', sw({ message: MESSAGE_PROPRE + 'self.addEventListener("sync",()=>{});' }), 'écoute sync'],
    ['pas d’écouteur push', sw({ push: '' }), "n'écoute pas push"],
    ['pas d’écouteur notificationclick', sw({ clic: '' }), "n'écoute pas notificationclick"],
    ['pas d’écouteur pushsubscriptionchange', sw({ renouvellement: '' }), "n'écoute pas pushsubscriptionchange"],
    ['un push illisible qui ne montre rien (WebKit révoque l’abonnement)', sw({ push: 'self.addEventListener("push",e=>{const d=e.data?.json();d&&e.waitUntil(self.registration.showNotification(d.title))});' }), 'ne montre rien'],
    ['un clic qui ouvre la page reçue sans en vérifier l’origine', sw({ clic: 'self.addEventListener("notificationclick",e=>e.waitUntil(self.clients.openWindow(e.notification.data.navigate)));' }), 'https://evil.test/'],
    ['un clic qui n’ouvre rien', sw({ clic: 'self.addEventListener("notificationclick",e=>e.notification.close());' }), "n'ouvre aucune page"],
    ['une adresse de précache avec une contre-barre (lue comme //hôte)', sw({ urls: [...PRECACHE_PROPRE, '\\\\evil.test/a.js'] }), 'hors de notre origine'],
    ['une adresse de précache relative qui mène à l’API', sw({ urls: [...PRECACHE_PROPRE, './api/v1/me'] }), 'API ou une image de mail'],
    ['une adresse de précache qui remonte vers l’API', sw({ urls: [...PRECACHE_PROPRE, 'assets/../api/v1/me'] }), 'API ou une image de mail'],
    ['une adresse de précache précédée d’un blanc', sw({ urls: [...PRECACHE_PROPRE, ' //evil.test/a.js'] }), 'hors de notre origine'],
    ['une URL de l’API dans le précache', sw({ urls: [...PRECACHE_PROPRE, 'api/v1/me'] }), 'API ou une image de mail'],
    ['une URL de l’API absolue dans le précache', sw({ urls: [...PRECACHE_PROPRE, '/api/healthz'] }), 'API ou une image de mail'],
    ['une URL d’un autre site dans le précache', sw({ urls: [...PRECACHE_PROPRE, 'https://evil.test/a.js'] }), 'hors de notre origine'],
    ['une URL sans schéma (//hôte) dans le précache', sw({ urls: [...PRECACHE_PROPRE, '//evil.test/a.js'] }), 'hors de notre origine'],
    ['une image de mail dans le précache', sw({ urls: [...PRECACHE_PROPRE, 'mail/ticket.png'] }), 'image de mail'],
    ['une requête de l’API faite à l’installation, hors de la liste', sw({ install: 'await fetch("/api/v1/me");' }), 'API ou une image de mail'],
    ['index.html absent du précache', sw({ urls: PRECACHE_PROPRE.filter((url) => url !== 'index.html') }), "index.html n'est pas dans le précache"],
    ['une police woff2 absente du précache', sw({ urls: PRECACHE_PROPRE.slice(0, -1) }), 'police(s) woff2'],
    ['pas d’écouteur du message SKIP_WAITING', sw({ message: '' }), '« Recharger » ne ferait rien'],
    ['un message SKIP_WAITING qui ne fait rien', sw({ message: 'self.addEventListener("message",()=>{});' }), '« Recharger » ne ferait rien'],
    ['une activation à n’importe quel message', sw({ message: 'self.addEventListener("message",()=>self.skipWaiting());' }), 'à un autre message que SKIP_WAITING'],
    ['pas de nettoyage des anciens précaches', sw({ nettoie: false }), 'ne nettoie pas les anciens précaches'],
    ['une installation qui échoue', sw({ install: 'throw new Error("x");' }), "ne s'installe pas"],
    ['un fichier qui ne s’exécute pas', 'self.addEventListener("install",', 'exécute pas'],
  ])('refuse %s', async (_nom, contenu, extrait) => {
    expect(await problemes(contenu, { passerelle: true })).toContain(extrait)
  })

  it('refuse une installation qui n’aboutit jamais, au lieu d’attendre sans fin', async () => {
    expect(await problemes(sw({ install: 'await new Promise(()=>{});' }), { passerelle: true, delaiMs: 50 })).toContain("ne s'installe pas")
  })

  it('ne se laisse pas tromper par un commentaire ou une chaîne qui cite la règle', async () => {
    const sans = sw({ refus: '[/^\\/mail\\//]' }) + '/* denylist:[/^\\/api\\//] */var t="navigateFallbackDenylist /api/";'
    expect(await problemes(sans, { passerelle: true })).toContain('la navigation vers /api/v1/me')
  })

  it.each([
    ['l’activation forcée au démarrage', sw({ demarrage: 'self.skipWaiting();' }), 'skipWaiting'],
    ['l’activation forcée à l’installation', sw({ demarrage: '', install: 'self.skipWaiting();' }), 'skipWaiting'],
    ['la prise en main des pages à l’activation', sw({ demarrage: 'self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));' }), 'clients.claim'],
  ])('sans la passerelle, refuse %s : la mise à jour doit attendre le clic de « Recharger »', async (_nom, contenu, extrait) => {
    expect(await problemes(contenu)).toContain(extrait)
  })

  describe('le retour arrière (selfDestroying)', () => {
    it('accepte le sw.js qui se désinscrit seulement avec l’option, et le refuse sinon', async () => {
      expect(await problemesDuServiceWorker(SE_DETRUIT, { retourArriere: true })).toEqual([])
      expect(await problemes(SE_DETRUIT)).toContain("index.html n'est pas dans le précache")
    })

    it('refuse, avec l’option, un sw.js qui ne se désinscrit pas', async () => {
      expect(await problemes(PROMPT, { retourArriere: true })).toContain('ne se désinscrit pas')
    })

    it('refuse, avec l’option, un sw.js qui se désinscrit mais précache encore', async () => {
      const precache = 'self.addEventListener("install",e=>e.waitUntil(caches.open("p").then(async c=>c.put("/index.html",await fetch("/index.html")))));'
      expect(await problemes(SE_DETRUIT + precache, { retourArriere: true })).toContain('garde un précache')
    })
  })

  describe('la passerelle depuis l’ancien service worker (F23+1 : retirer)', () => {
    it('accepte un sw.js qui prend la main seul, et le refuse sans la passerelle', async () => {
      expect(await problemesDuServiceWorker(sw(), { passerelle: true })).toEqual([])
      expect(await problemes(sw())).toContain('skipWaiting')
      expect(await problemes(sw())).toContain('clients.claim')
    })

    it.each([
      ['sans skipWaiting', sw({ demarrage: 'self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));' })],
      ['sans clients.claim', sw({ demarrage: 'self.skipWaiting();' })],
      ['avec clients.claim hors de l’activation (le navigateur le refuse)', sw({ demarrage: 'self.skipWaiting();self.clients.claim();' })],
      ['le sw.js en attente (forme prompt)', PROMPT],
      ['skipWaiting seulement au message SKIP_WAITING (le constat de F1)', sw({ demarrage: 'self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));' })],
    ])('refuse %s : l’ancien service worker resterait aux commandes', async (_nom, contenu) => {
      expect(await problemes(contenu, { passerelle: true })).toContain('ne prend pas la main seul')
    })

    it('garde les autres contrôles (le refus de /api/)', async () => {
      expect(await problemes(sw({ refus: '[/^\\/mail\\//]' }), { passerelle: true })).toContain('la navigation vers /api/v1/me')
    })
  })

  it('accepte une liste de précache écrite par adresses absolues', async () => {
    expect(await problemesDuServiceWorker(sw({ urls: PRECACHE_PROPRE.map((url) => `/${url}`) }), { passerelle: true })).toEqual([])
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
  'sw.js': PROMPT,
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
  it('un dist conforme passe', async () => {
    expect(await dist()).toEqual([])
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
    ['le sw.js renvoie un problème (le message dit d’où il vient)', { 'sw.js': sw({ demarrage: '', message: '' }) }, 'sw.js : '],
  ])('refuse un dist où %s', async (_nom, surcharges, extrait) => {
    expect((await dist(surcharges)).join('\n')).toContain(extrait)
  })

  it('refuse des jetons sans --color-creme', async () => {
    expect(await verifiePwa(dossier, { jetons: '@theme {}' })).toEqual(['--color-creme introuvable dans les jetons'])
  })
})

describe('en ligne de commande', () => {
  const lance = (...args) => spawnSync('node', [SCRIPT, ...args], { encoding: 'utf8' })

  it('réussit sur un dist conforme et échoue avec un code 1 sinon', async () => {
    await dist()
    const jetons = join(dossier, 'jetons.css')
    writeFileSync(jetons, JETONS)
    expect(lance(dossier, '--jetons', jetons).status).toBe(0)
    writeFileSync(join(dossier, 'sw.js'), sw())
    const echec = lance(dossier, '--jetons', jetons)
    expect(echec.status).toBe(1)
    expect(echec.stderr).toContain('skipWaiting')
  })

  it('--retour-arriere accepte le sw.js qui se désinscrit, --passerelle celui qui prend la main seul', async () => {
    await dist({ 'sw.js': SE_DETRUIT })
    const jetons = join(dossier, 'jetons.css')
    writeFileSync(jetons, JETONS)
    expect(lance(dossier, '--jetons', jetons).status).toBe(1)
    expect(lance(dossier, '--jetons', jetons, '--retour-arriere').status).toBe(0)
    writeFileSync(join(dossier, 'sw.js'), sw())
    expect(lance(dossier, '--jetons', jetons, '--passerelle').status).toBe(0)
  })

  it('refuse un dossier ou des jetons absents', () => {
    expect(lance(join(dossier, 'absent')).status).toBe(1)
    expect(lance(dossier, '--jetons', join(dossier, 'absent.css')).status).toBe(1)
  })
})
