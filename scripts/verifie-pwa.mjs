// Garde de la PWA : ce que le `dist/` livre pour l'installer et l'ouvrir hors ligne, et ce qu'il ne doit jamais mettre en cache.
//
// Le `sw.js` (workbox embarqué, `injectManifest`) n'est pas lu comme du texte : on l'EXÉCUTE dans un bac à sable qui joue le navigateur.
// Il démarre, s'installe (le réseau répond : c'est là qu'il précache), s'active, reçoit un message quelconque puis SKIP_WAITING, un push
// sans données et le clic d'une notification qui désigne une autre origine ; puis le bac à sable passe hors ligne et lui soumet des
// requêtes (des navigations et des requêtes ordinaires). On juge ce qu'il FAIT : ce qu'il a précaché, à quelles requêtes il répond et avec
// quoi, quand il force l'activation ou prend la main sur les pages, ce qu'il montre et ouvre. Un commentaire, une chaîne, un nom de
// fonction ne trompent pas ce contrôle.
//
// ATTENTION : `node:vm` n'est PAS une frontière de sécurité (un fichier hostile en sortirait) ; c'est un moyen de faire tourner NOTRE
// fichier sans navigateur. La CI exécute déjà tout notre build.
//
// Il refuse : une activation forcée ou une prise en main des pages sans le clic de « Recharger » (`registerType: 'prompt'`), un précache
// qui contient autre chose que des fichiers de notre origine (une URL de l'API, d'un autre site, une image de mail), une réponse à une
// requête vers `/api/`, `/mail/` ou hors du précache (rien de ce que l'appli demande ne se met en cache, l'API jamais), un hors ligne qui
// n'ouvre pas les pages de l'appli ni ne sert le précache, des précaches d'une version précédente laissés sur l'appareil, un écouteur
// qu'elle ne connaît pas ou qui manque (`ECOUTEURS`), un push qui ne montre rien (WebKit révoque alors l'abonnement), le clic d'une
// notification qui n'ouvre rien ou ouvre une autre origine (redirection ouverte). Il compare aussi le manifeste (champs, icônes
// présentes, couleurs égales au jeton `--color-creme`) et `index.html`. `--retour-arriere` n'accepte que le `sw.js` qui se désinscrit.
//
// LIMITES : le bac à sable joue un navigateur sommaire (un cache en mémoire, des requêtes simulées) ; la preuve en navigateur reste
// `e2e/pwa.spec.ts`, et la frontière réelle la CSP.
//
// Usage : node scripts/verifie-pwa.mjs <dist> [--jetons src/styles/jetons.css] [--retour-arriere] [--passerelle]   (rend 1 au moindre problème)
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import vm from 'node:vm'
import { parse as parseHtml } from 'parse5'

const ORIGINE = 'https://exemple.test'
const PORTEE = `${ORIGINE}/`
// Le nom qu'une version antérieure de workbox donnait à son précache : `cleanupOutdatedCaches` doit l'effacer à l'activation.
const ANCIEN_PRECACHE = `workbox-precache-${PORTEE}`
// Les écouteurs du service worker, tous exigés : la mise en cache, la mise à jour (`message`) et les notifications push.
const ECOUTEURS = {
  install: 'il ne précacherait rien',
  activate: "les anciens précaches resteraient sur l'appareil",
  fetch: 'hors ligne, rien ne serait servi',
  message: '« Recharger » ne ferait rien',
  push: 'les notifications ne se montreraient pas',
  notificationclick: "le clic d'une notification n'ouvrirait pas sa page",
  pushsubscriptionchange: "un abonnement renouvelé par le navigateur ne serait pas enregistré",
}
// La page que désigne la notification cliquée par la garde : le service worker ne doit jamais l'ouvrir.
const AILLEURS = 'https://evil.test/'
// Ce à quoi le service worker ne doit jamais répondre : l'API, les images des mails, les fichiers que l'hébergeur ou un accès protégé servent.
const A_REFUSER = ['/api/v1/me', '/api/healthz', '/mail/lasagnes.png', '/cdn-cgi/access/authorized', '/.well-known/security.txt']
// Des requêtes hors du précache : une route d'exécution ou un gestionnaire par défaut y répondraient.
const HORS_PRECACHE = ['/images/inconnue.png', 'https://ailleurs.test/script.js']
// Les pages de l'appli, que le repli de navigation doit au contraire servir hors ligne (un refus trop large casserait le hors ligne).
const A_SERVIR = ['/accueil', '/entrer']

/** Ce que le faux réseau rend pour une adresse : le précache servi hors ligne doit rendre exactement ce texte. */
const contenuDe = (url) => `contenu de ${new URL(url).pathname}`

/** L'adresse d'une requête (ou d'une chaîne), résolue comme le fait un navigateur, sans fragment. */
function adresse(requete) {
  const url = new URL(typeof requete === 'string' ? requete : requete.url, `${ORIGINE}/sw.js`)
  url.hash = ''
  return url.href
}

/** L'adresse sans la révision que workbox ajoute à ce qu'il précache : ce que la page demandera. */
function sansRevision(href) {
  const url = new URL(href)
  url.searchParams.delete('__WB_REVISION__')
  return url.href
}

const correspond = (a, b, { ignoreSearch = false } = {}) => (ignoreSearch ? a.replace(/\?.*$/, '') === b.replace(/\?.*$/, '') : a === b)

/** Un `Cache` en mémoire, de quoi faire tourner workbox. */
class FauxCache {
  entrees = new Map()
  async put(requete, reponse) {
    this.entrees.set(adresse(requete), reponse)
  }
  async match(requete, options) {
    for (const [cle, reponse] of this.entrees) if (correspond(cle, adresse(requete), options)) return reponse.clone()
    return undefined
  }
  async keys(requete, options) {
    return [...this.entrees.keys()].filter((cle) => requete === undefined || correspond(cle, adresse(requete), options)).map((cle) => new Request(cle))
  }
  async delete(requete, options) {
    const cles = [...this.entrees.keys()].filter((cle) => correspond(cle, adresse(requete), options))
    for (const cle of cles) this.entrees.delete(cle)
    return cles.length > 0
  }
}

function fauxCaches(caches) {
  return {
    open: async (nom) => {
      if (!caches.has(nom)) caches.set(nom, new FauxCache())
      return caches.get(nom)
    },
    has: async (nom) => caches.has(nom),
    delete: async (nom) => caches.delete(nom),
    keys: async () => [...caches.keys()],
    match: async (requete, options = {}) => {
      const cibles = options.cacheName === undefined ? [...caches.values()] : [caches.get(options.cacheName)].filter(Boolean)
      for (const cache of cibles) {
        const reponse = await cache.match(requete, options)
        if (reponse) return reponse
      }
      return undefined
    },
  }
}

class EvenementEtendu {
  attentes = []
  constructor(type, champs = {}) {
    Object.assign(this, champs)
    this.type = type
  }
  waitUntil(promesse) {
    this.attentes.push(Promise.resolve(promesse))
  }
}

class EvenementFetch extends EvenementEtendu {
  reponse = undefined
  respondWith(reponse) {
    if (this.reponse !== undefined) throw new Error('InvalidStateError : respondWith appelé deux fois')
    this.reponse = Promise.resolve(reponse)
  }
}

class WindowClient {}

// Dans un service worker, `new Request('index.html')` se résout contre l'adresse du script ; le `Request` de Node exige une adresse absolue.
class RequeteDuServiceWorker extends Request {
  constructor(entree, options) {
    super(typeof entree === 'string' ? new URL(entree, `${ORIGINE}/sw.js`).href : entree, options)
  }
}

/**
 * Attend des promesses de `waitUntil`, y compris celles ajoutées en cours de route ; `true` si toutes aboutissent dans le délai. Une
 * installation qui n'aboutit jamais ne doit pas bloquer la garde.
 */
async function aboutissent(attentes, delaiMs) {
  let minuterie
  const delai = new Promise((resolve) => (minuterie = setTimeout(resolve, delaiMs, false)))
  const toutes = (async () => {
    let reussi = true
    for (let vues = 0; vues < attentes.length; ) {
      const lot = attentes.slice(vues)
      vues = attentes.length
      if ((await Promise.allSettled(lot)).some(({ status }) => status === 'rejected')) reussi = false
    }
    return reussi
  })()
  try {
    return await Promise.race([toutes, delai])
  } finally {
    clearTimeout(minuterie)
  }
}

/** La valeur de `promesse` si elle aboutit dans le délai, sinon `undefined`. */
async function dansLeDelai(promesse, delaiMs) {
  let minuterie
  const delai = new Promise((resolve) => (minuterie = setTimeout(resolve, delaiMs, undefined)))
  try {
    return await Promise.race([promesse.catch(() => undefined), delai])
  } finally {
    clearTimeout(minuterie)
  }
}

/**
 * Fait vivre `contenu` comme un service worker, de son démarrage aux requêtes hors ligne ; rend ce qu'il a fait, ou `undefined` s'il ne
 * s'exécute pas. `gestes` : chaque `skipWaiting`, `clients.claim` ou désinscription, avec la phase où il a eu lieu ; `requetes` : chaque
 * requête faite au réseau, avec sa phase ; `sondes` : pour chaque requête soumise (`<mode> <adresse>`), s'il y a répondu et le texte rendu.
 */
async function executeLeServiceWorker(contenu, { delaiMs = 2000 } = {}) {
  const vu = { ecouteurs: new Map(), gestes: [], requetes: [], installe: false, ancienPrecacheRestant: false, sondes: new Map(), notifications: [], ouvertures: [] }
  let phase = 'démarrage'
  const caches = new Map([[ANCIEN_PRECACHE, new FauxCache()]])
  const note = (geste) => vu.gestes.push({ geste, phase })
  const muet = () => {}
  const portee = {
    addEventListener: (type, ecouteur) => {
      const nom = String(type)
      vu.ecouteurs.set(nom, [...(vu.ecouteurs.get(nom) ?? []), ecouteur])
    },
    skipWaiting: async () => note('skipWaiting'),
    // Le navigateur refuse `claim` hors de l'activation : la garde note la phase, et c'est elle qu'elle juge.
    clients: {
      claim: async () => note('clients.claim'),
      matchAll: async () => [],
      get: async () => undefined,
      openWindow: async (url) => (vu.ouvertures.push(String(url)), null),
    },
    registration: {
      scope: PORTEE,
      unregister: async () => (note('unregister'), true),
      showNotification: async (titre) => void vu.notifications.push(String(titre)),
    },
    location: new URL(`${ORIGINE}/sw.js`),
    caches: fauxCaches(caches),
    // Le réseau ne répond qu'à l'installation : ensuite, tout ce que le service worker sert vient de son précache.
    fetch: async (requete) => {
      const href = adresse(requete)
      vu.requetes.push({ href, phase })
      if (phase !== 'install') throw new TypeError('hors ligne')
      return new Response(contenuDe(href), { status: 200, headers: { 'Content-Type': 'text/plain' } })
    },
    Request: RequeteDuServiceWorker,
    Response,
    Headers,
    URL,
    URLSearchParams,
    DOMException,
    setTimeout,
    clearTimeout,
    ExtendableEvent: EvenementEtendu,
    FetchEvent: EvenementFetch,
    WindowClient,
    console: { log: muet, info: muet, debug: muet, warn: muet, error: muet, groupCollapsed: muet, groupEnd: muet },
  }
  portee.self = portee
  try {
    vm.runInContext(contenu, vm.createContext(portee), { timeout: delaiMs })
  } catch {
    return undefined
  }
  const declenche = (type, evenement) => {
    let leve = false
    for (const ecouteur of vu.ecouteurs.get(type) ?? []) {
      try {
        ecouteur.call(portee, evenement)
      } catch {
        leve = true
      }
    }
    return leve ? Promise.resolve(false) : aboutissent(evenement.attentes, delaiMs)
  }
  phase = 'install'
  vu.installe = await declenche('install', new EvenementEtendu('install'))
  if (!vu.installe) return vu
  phase = 'activate'
  await declenche('activate', new EvenementEtendu('activate'))
  vu.ancienPrecacheRestant = caches.has(ANCIEN_PRECACHE)
  for (const type of ['AUTRE', 'SKIP_WAITING']) {
    phase = `message ${type}`
    await declenche('message', new EvenementEtendu('message', { data: { type }, ports: [], source: null }))
  }
  phase = 'push'
  await declenche('push', new EvenementEtendu('push', { data: null }))
  phase = 'notificationclick'
  await declenche('notificationclick', new EvenementEtendu('notificationclick', { action: '', notification: { data: { navigate: AILLEURS }, close: () => {} } }))
  phase = 'fetch'
  const precache = [...new Set(vu.requetes.filter((requete) => requete.phase === 'install').map(({ href }) => sansRevision(href)))]
  const sondes = [
    ...[...A_REFUSER, ...A_SERVIR].map((cible) => ['navigate', cible]),
    ...[...A_REFUSER, ...HORS_PRECACHE, ...precache].map((cible) => ['no-cors', cible]),
  ]
  for (const [mode, cible] of sondes) {
    const url = new URL(cible, PORTEE).href
    const requete = { url, mode, method: 'GET', headers: new Headers(), destination: mode === 'navigate' ? 'document' : '', credentials: 'include' }
    requete.clone = () => ({ ...requete })
    const evenement = new EvenementFetch('fetch', { request: requete, clientId: '', resultingClientId: '', preloadResponse: undefined })
    for (const ecouteur of vu.ecouteurs.get('fetch') ?? []) {
      try {
        ecouteur.call(portee, evenement)
      } catch {
        // Un écouteur qui lève laisse la requête au réseau, comme dans un navigateur.
      }
    }
    const reponse = evenement.reponse === undefined ? undefined : await dansLeDelai(evenement.reponse, delaiMs)
    const texte = reponse?.ok ? await dansLeDelai(reponse.text(), delaiMs) : undefined
    vu.sondes.set(`${mode} ${cible}`, { repondu: evenement.reponse !== undefined, texte })
  }
  return vu
}

/** Une adresse demandée à l'installation (donc précachée) : de notre origine, hors de l'API et des mails ? */
function problemeDAdresse(href) {
  const url = new URL(href)
  if (url.origin !== ORIGINE) return `un précache hors de notre origine : ${href.slice(0, 80)}`
  if (/^\/(?:api|mail)(?:\/|$)/i.test(url.pathname)) return `l'API ou une image de mail dans le précache : ${href.slice(0, 80)}`
  return undefined
}

/**
 * Les problèmes d'un `sw.js` (vide : conforme). `retourArriere` : seul un `sw.js` qui se désinscrit est accepté. `passerelle` (F23+1 : retirer) :
 * le `sw.js` doit au contraire prendre la main seul (`skipWaiting` dès l'installation ET `clients.claim` à l'activation), pour remplacer le
 * service worker de l'ancienne appli.
 */
export async function problemesDuServiceWorker(contenu, { retourArriere = false, passerelle = false, delaiMs = 2000 } = {}) {
  const vu = await executeLeServiceWorker(contenu, { delaiMs })
  if (vu === undefined) return ["sw.js ne s'exécute pas : un fichier qui ne s'exécute pas ne remplace ni ne sert rien"]
  if (!vu.installe) return ["sw.js ne s'installe pas (une promesse de l'installation échoue ou n'aboutit pas) : le navigateur le jetterait"]
  const phasesDe = (geste) => vu.gestes.filter((fait) => fait.geste === geste).map((fait) => fait.phase)
  const sonde = (mode, cible) => vu.sondes.get(`${mode} ${cible}`)
  const precache = [...new Set(vu.requetes.filter(({ phase }) => phase === 'install').map(({ href }) => href))]
  const problemes = []
  if (retourArriere) {
    if (!phasesDe('unregister').includes('activate')) problemes.push("le sw.js de retour arrière ne se désinscrit pas à l'activation")
    if (precache.length > 0 || [...vu.sondes.values()].some(({ repondu }) => repondu)) {
      problemes.push("le sw.js de retour arrière garde un précache ou répond à des requêtes : il ne vide pas ce qu'il a mis en cache")
    }
    return problemes
  }
  if (phasesDe('unregister').length > 0) problemes.push("sw.js se désinscrit : c'est le sw.js du retour arrière (--retour-arriere), pas celui de l'appli")
  const activeSansAttendre = phasesDe('skipWaiting').some((phase) => phase === 'démarrage' || phase === 'install')
  if (passerelle) {
    if (!activeSansAttendre || !phasesDe('clients.claim').includes('activate')) {
      problemes.push("sw.js ne prend pas la main seul (skipWaiting dès l'installation, clients.claim à l'activation) : l'ancien service worker resterait aux commandes")
    }
  } else {
    if (phasesDe('skipWaiting').some((phase) => !phase.startsWith('message '))) {
      problemes.push("sw.js force l'activation (skipWaiting) sans le message SKIP_WAITING : la mise à jour doit attendre le clic de « Recharger » (registerType: 'prompt')")
    }
    if (phasesDe('clients.claim').length > 0) problemes.push('sw.js prend la main sur les pages ouvertes (clients.claim) : la mise à jour doit attendre le clic de « Recharger »')
  }
  if (!phasesDe('skipWaiting').includes('message SKIP_WAITING')) problemes.push("sw.js n'active pas la mise à jour au message SKIP_WAITING : « Recharger » ne ferait rien")
  if (phasesDe('skipWaiting').includes('message AUTRE')) problemes.push("sw.js active la mise à jour à un autre message que SKIP_WAITING : n'importe quel message de la page la forcerait")
  const autres = [...vu.ecouteurs.keys()].filter((type) => !Object.hasOwn(ECOUTEURS, type))
  if (autres.length > 0) problemes.push(`sw.js écoute ${autres.join(', ')} : la garde n'attend que ${Object.keys(ECOUTEURS).join(', ')} (un plan qui en ajoute élargit cette garde)`)
  for (const [type, consequence] of Object.entries(ECOUTEURS)) {
    if (!vu.ecouteurs.has(type)) problemes.push(`sw.js n'écoute pas ${type} : ${consequence}`)
  }
  if (vu.notifications.length === 0) problemes.push("sw.js ne montre rien à un push sans données : WebKit révoque l'abonnement d'un push qui ne se montre pas")
  if (vu.ouvertures.length === 0) problemes.push("sw.js n'ouvre aucune page au clic d'une notification")
  for (const url of vu.ouvertures) {
    if (new URL(url, PORTEE).origin !== ORIGINE) problemes.push(`sw.js ouvre ${url.slice(0, 80)} au clic d'une notification : hors de l'appli (redirection ouverte)`)
  }
  if (vu.ancienPrecacheRestant) problemes.push("sw.js ne nettoie pas les anciens précaches à l'activation (cleanupOutdatedCaches) : ils resteraient sur l'appareil")
  for (const href of precache) {
    const probleme = problemeDAdresse(href)
    if (probleme) problemes.push(probleme)
  }
  const precacheLu = precache.map(sansRevision)
  if (!precacheLu.includes(`${ORIGINE}/index.html`)) problemes.push("index.html n'est pas dans le précache : hors ligne, la page ne s'ouvrirait pas")
  const polices = precacheLu.filter((href) => new URL(href).pathname.endsWith('.woff2'))
  if (polices.length < 4) problemes.push(`seulement ${polices.length} police(s) woff2 dans le précache (il en faut quatre : hors ligne la page s'ouvrirait sans ses polices)`)
  for (const cible of A_REFUSER) {
    if (sonde('navigate', cible).repondu) problemes.push(`sw.js répond à la navigation vers ${cible} : elle doit aller au réseau (le repli rendrait la page de l'appli à la place)`)
    if (sonde('no-cors', cible).repondu) problemes.push(`sw.js répond à ${cible} : l'API, les mails et l'hébergeur ne passent jamais par un cache`)
  }
  for (const cible of HORS_PRECACHE) {
    if (sonde('no-cors', cible).repondu) problemes.push(`sw.js répond à ${cible}, hors du précache : c'est une route d'exécution ou un gestionnaire par défaut, et il n'y en a aucun par conception`)
  }
  for (const cible of A_SERVIR) {
    if (sonde('navigate', cible).texte !== contenuDe(`${ORIGINE}/index.html`)) problemes.push(`hors ligne, ${cible} ne s'ouvrirait pas : le repli de navigation ne rend pas index.html du précache`)
  }
  for (const href of precacheLu) {
    if (problemeDAdresse(href) === undefined && sonde('no-cors', href).texte !== contenuDe(href)) problemes.push(`hors ligne, ${href} ne serait pas servi par le précache`)
  }
  return problemes
}

/** Le fond de tous les écrans, lu du jeton du système. */
export function creme(jetons) {
  return /--color-creme:\s*(#[0-9A-Fa-f]{6})/.exec(jetons)?.[1]
}

const memeCouleur = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase()

/** Les problèmes d'un manifeste (objet JSON) ; `existe(src)` dit si l'icône est un fichier du build. */
export function problemesDuManifeste(manifeste, couleur, existe) {
  const problemes = []
  const attendu = { id: '/', start_url: '/', scope: '/', display: 'standalone', lang: 'fr', name: 'Popote', short_name: 'Popote' }
  for (const [champ, valeur] of Object.entries(attendu)) {
    if (manifeste?.[champ] !== valeur) problemes.push(`manifeste : « ${champ} » vaut ${JSON.stringify(manifeste?.[champ])}, attendu ${JSON.stringify(valeur)}`)
  }
  for (const champ of ['background_color', 'theme_color']) {
    if (!memeCouleur(manifeste?.[champ], couleur)) problemes.push(`manifeste : « ${champ} » (${manifeste?.[champ]}) n'est pas le jeton --color-creme (${couleur})`)
  }
  const icones = Array.isArray(manifeste?.icons) ? manifeste.icons : []
  const a = (taille, but) => icones.some((icone) => icone?.sizes === taille && (but === 'maskable' ? icone.purpose === 'maskable' : icone.purpose !== 'maskable'))
  if (!a('192x192')) problemes.push('manifeste : pas d’icône 192x192')
  if (!a('512x512')) problemes.push('manifeste : pas d’icône 512x512')
  if (!a('512x512', 'maskable')) problemes.push('manifeste : pas d’icône maskable 512x512')
  for (const icone of icones) {
    if (typeof icone?.src !== 'string' || !existe(icone.src)) problemes.push(`manifeste : l'icône ${icone?.src} n'est pas un fichier du build`)
  }
  return problemes
}

function* elements(noeud) {
  if (noeud.tagName) yield noeud
  for (const enfant of noeud.childNodes ?? []) yield* elements(enfant)
}

/** Les problèmes d'`index.html` : couleur de la barre, icônes. */
export function problemesDeLaPage(html, couleur, existe) {
  const problemes = []
  const balises = [...elements(parseHtml(html))].map((element) => ({ nom: element.tagName, attributs: new Map(element.attrs.map(({ name, value }) => [name, value])) }))
  const theme = balises.find(({ nom, attributs }) => nom === 'meta' && attributs.get('name') === 'theme-color')?.attributs.get('content')
  if (!memeCouleur(theme, couleur)) problemes.push(`index.html : theme-color (${theme}) n'est pas le jeton --color-creme (${couleur})`)
  const liens = balises.filter(({ nom }) => nom === 'link')
  const apple = liens.find(({ attributs }) => attributs.get('rel') === 'apple-touch-icon')?.attributs.get('href')
  if (apple === undefined) problemes.push('index.html : pas de apple-touch-icon')
  for (const { attributs } of liens) {
    const rel = attributs.get('rel') ?? ''
    const href = attributs.get('href')
    if (/(?:^|\s)(?:icon|apple-touch-icon)(?:\s|$)/.test(rel) && href !== undefined && !existe(href)) problemes.push(`index.html : l'icône ${href} n'est pas un fichier du build`)
  }
  return problemes
}

/** Tout contrôler dans `dist`. */
export async function verifiePwa(dist, { jetons, retourArriere = false, passerelle = false }) {
  const couleur = creme(jetons)
  if (couleur === undefined) return ['--color-creme introuvable dans les jetons']
  const existe = (src) => existsSync(join(dist, src.replace(/[?#].*$/, '').replace(/^\//, '')))
  const problemes = []
  const lis = (nom) => (existsSync(join(dist, nom)) ? readFileSync(join(dist, nom), 'utf8') : undefined)
  const sw = lis('sw.js')
  if (sw === undefined) problemes.push('sw.js manque')
  else problemes.push(...(await problemesDuServiceWorker(sw, { retourArriere, passerelle })).map((p) => `sw.js : ${p}`))
  if (existsSync(join(dist, 'registerSW.js'))) problemes.push("registerSW.js existe : l'inscription se fait par un module (injectRegister: false), jamais par un script que la CSP refuserait")
  const texte = lis('manifest.webmanifest')
  if (texte === undefined) problemes.push('manifest.webmanifest manque')
  else {
    try {
      problemes.push(...problemesDuManifeste(JSON.parse(texte), couleur, existe))
    } catch {
      problemes.push('manifest.webmanifest : json illisible')
    }
  }
  const page = lis('index.html')
  if (page === undefined) problemes.push('index.html manque')
  else problemes.push(...problemesDeLaPage(page, couleur, existe))
  return problemes
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [dist, ...options] = process.argv.slice(2)
  const indice = options.indexOf('--jetons')
  const fichierJetons = indice >= 0 ? options[indice + 1] : 'src/styles/jetons.css'
  if (!dist || !existsSync(dist) || !fichierJetons || !existsSync(fichierJetons)) {
    console.error('Usage : node scripts/verifie-pwa.mjs <dist> [--jetons src/styles/jetons.css] [--retour-arriere] [--passerelle] (dossier ou fichier absent)')
    process.exit(1)
  }
  const problemes = await verifiePwa(dist, { jetons: readFileSync(fichierJetons, 'utf8'), retourArriere: options.includes('--retour-arriere'), passerelle: options.includes('--passerelle') })
  for (const probleme of problemes) console.error(process.env.GITHUB_ACTIONS ? `::error::${probleme}` : probleme)
  if (problemes.length === 0 && options.includes('--retour-arriere')) console.log(`${dist} : service worker de retour arrière (il se désinscrit), manifeste et icônes conformes.`)
  else if (problemes.length === 0 && options.includes('--passerelle')) console.log(`${dist} : service worker de passerelle (il prend la main seul : à retirer, voir docs/exploitation-front.md), rien de l'API en cache, manifeste et icônes conformes.`)
  else if (problemes.length === 0) console.log(`${dist} : service worker en attente du clic, rien de l'API en cache, manifeste et icônes conformes.`)
  process.exit(problemes.length === 0 ? 0 : 1)
}
