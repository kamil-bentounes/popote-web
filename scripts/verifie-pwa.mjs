// Garde de la PWA : ce que le `dist/` livre pour l'installer et l'ouvrir hors ligne, et ce qu'il ne doit jamais mettre en cache.
//
// Le `sw.js` n'est pas lu comme du texte : on l'EXÉCUTE dans un bac à sable qui simule le service worker et sa bibliothèque (workbox),
// sans déclencher aucun événement, et on regarde ce qu'il a déclaré (le précache, les routes, le refus de repli de navigation, ce qu'il
// fait au démarrage). Un commentaire, une chaîne ou un motif qui ressemble ne trompent pas ce contrôle.
//
// ATTENTION : `node:vm` n'est PAS une frontière de sécurité (un fichier hostile en sortirait) ; c'est un moyen de lire ce que NOTRE fichier
// déclare, sans le lancer pour de bon. La CI exécute déjà tout notre build.
//
// Il refuse : une activation forcée au démarrage (la mise à jour doit attendre le clic, `registerType: 'prompt'`), un précache qui
// contient autre chose que des fichiers de notre origine (une URL de l'API, d'un autre site, une image de mail), un repli de navigation
// qui avalerait `/api/` ou `/mail/`, et toute route d'exécution qui reconnaît `/api/` (rien de ce que l'appli demande à l'API ne se met
// en cache). Il compare aussi le manifeste (champs, icônes présentes, couleurs égales au jeton `--color-creme`) et `index.html`.
//
// La garde ferme en cas de doute : un nom de workbox qu'elle ne connaît pas, une route d'exécution (il n'y en a aucune par conception : rien
// de ce que l'appli demande n'est mis en cache), un écouteur autre que `message` font échouer. Un plan qui ajoute des notifications
// (`push`, `notificationclick`) élargit ces listes à la main. `--retour-arriere` n'accepte que le `sw.js` qui se désinscrit.
//
// LIMITES : le bac à sable voit ce que le fichier déclare au démarrage, pas ce qu'un événement ferait ensuite (un `fetch` écrit à la
// main dans un écouteur n'y est pas joué). La frontière réelle est la CSP et la preuve en navigateur (`e2e/pwa.spec.ts`).
//
// Usage : node scripts/verifie-pwa.mjs <dist> [--jetons src/styles/jetons.css] [--retour-arriere] [--passerelle]   (rend 1 au moindre problème)
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import vm from 'node:vm'
import { parse as parseHtml } from 'parse5'

// Une fonction ordinaire (non fléchée) : workbox s'appelle aussi avec `new` (`new StaleWhileRevalidate()`).
function noop() {}
const estRegExp = (valeur) => Object.prototype.toString.call(valeur) === '[object RegExp]'

/** Exécute `contenu` comme un service worker qui démarre ; rend ce qu'il a déclaré. */
export function lisLeServiceWorker(contenu) {
  const vu = { skipWaiting: false, clientsClaim: false, nettoie: false, ecouteurs: [], precache: [], navigations: [], routes: [], inconnus: [] }
  // Une route de navigation se construit avec `new` : elle garde ses options.
  class NavigationRoute {
    constructor(_gestionnaire, options) {
      this.options = options ?? {}
      vu.navigations.push(this.options)
    }
  }
  const workbox = new Proxy(
    {},
    {
      get: (_, nom) => {
        switch (nom) {
          case 'precacheAndRoute':
            return (entrees) => void vu.precache.push(...entrees)
          case 'registerRoute':
            return (matcher) => void (matcher instanceof NavigationRoute || vu.routes.push(matcher))
          case 'NavigationRoute':
            return NavigationRoute
          case 'clientsClaim':
            return () => void (vu.clientsClaim = true)
          case 'cleanupOutdatedCaches':
            return () => void (vu.nettoie = true)
          case 'createHandlerBoundToURL':
            return noop
          default:
            // Rien d'autre n'est attendu de workbox : on le note, et la garde refuse (voir `problemesDuServiceWorker`).
            if (typeof nom === 'string') vu.inconnus.push(nom)
            return noop
        }
      },
    },
  )
  const portee = {
    skipWaiting: () => void (vu.skipWaiting = true),
    // Un écouteur n'est jamais déclenché : ce n'est pas « au démarrage ». On note seulement qu'il existe.
    addEventListener: (type) => void vu.ecouteurs.push(String(type)),
    location: { href: 'https://exemple.test/sw.js' },
    define: (_dependances, fabrique) => fabrique(workbox),
  }
  portee.self = portee
  vm.runInNewContext(contenu, { ...portee, define: portee.define, self: portee }, { timeout: 2000 })
  return vu
}

const ORIGINE = 'https://exemple.test'
const ADRESSES_DE_L_API = ['/api/v1/me', '/api/healthz']
// Ce que le repli de navigation ne doit jamais avaler : l'API, les images des mails, les fichiers que l'hébergeur ou un accès protégé servent.
const A_REFUSER = [...ADRESSES_DE_L_API, '/mail/lasagnes.png', '/cdn-cgi/access/authorized', '/.well-known/security.txt']
// Les pages de l'appli, que le repli doit au contraire servir (un refus trop large casserait le hors ligne).
const A_SERVIR = ['/accueil', '/entrer']

/** Un motif d'expression régulière, testé sans l'état d'un drapeau `g` ou `y`. */
const reconnait = (motif, adresse) => {
  motif.lastIndex = 0
  return motif.test(adresse)
}

/** Une adresse de précache, lue comme le fait un navigateur (`\` pris pour `/`, blancs retirés, segments `..` résolus) : de notre origine, hors de l'API et des mails ? */
function problemeDAdresse(url) {
  if (typeof url !== 'string') return `un précache sans adresse lisible : ${String(url)}`
  let lue
  try {
    lue = new URL(url, `${ORIGINE}/sw.js`)
  } catch {
    return `un précache illisible : ${url.slice(0, 80)}`
  }
  if (lue.origin !== ORIGINE) return `un précache hors de notre origine : ${url.slice(0, 80)}`
  if (/^\/(?:api|mail)(?:\/|$)/i.test(lue.pathname)) return `l'API ou une image de mail dans le précache : ${url.slice(0, 80)}`
  return undefined
}

/**
 * Les problèmes d'un `sw.js` (vide : conforme). `retourArriere` : seul un `sw.js` qui se désinscrit est accepté. `passerelle` (F23+1 : retirer) :
 * le `sw.js` doit au contraire prendre la main seul au démarrage (`skipWaiting` ET `clientsClaim`), pour remplacer le service worker de l'ancienne appli.
 */
export function problemesDuServiceWorker(contenu, { retourArriere = false, passerelle = false } = {}) {
  let vu
  try {
    vu = lisLeServiceWorker(contenu)
  } catch {
    return ["sw.js ne s'exécute pas : un fichier qui ne s'exécute pas ne remplace ni ne sert rien"]
  }
  const problemes = []
  if (retourArriere) {
    // `selfDestroying` : aucun précache ni route, et la désinscription faite aux événements `install` puis `activate`.
    if (!vu.ecouteurs.includes('install') || !vu.ecouteurs.includes('activate')) problemes.push('le sw.js de retour arrière ne se désinscrit pas (il écoute install et activate)')
    if (vu.precache.length > 0 || vu.routes.length > 0 || vu.navigations.length > 0) problemes.push("le sw.js de retour arrière garde un précache ou des routes : il ne vide pas ce qu'il a mis en cache")
    return problemes
  }
  if (passerelle) {
    if (!vu.skipWaiting || !vu.clientsClaim) problemes.push("sw.js ne prend pas la main seul au démarrage (skipWaiting et clientsClaim) : l'ancien service worker resterait aux commandes")
  } else {
    if (vu.skipWaiting) problemes.push("sw.js force l'activation au démarrage (skipWaiting) : la mise à jour doit attendre le clic de « Recharger » (registerType: 'prompt')")
    if (vu.clientsClaim) problemes.push("sw.js prend la main sur les pages ouvertes au démarrage (clientsClaim) : la mise à jour doit attendre le clic de « Recharger »")
    if (!vu.ecouteurs.includes('message')) problemes.push("sw.js n'écoute pas le message SKIP_WAITING : « Recharger » ne ferait rien")
  }
  const autres = [...new Set(vu.ecouteurs.filter((type) => type !== 'message'))]
  if (autres.length > 0) problemes.push(`sw.js écoute ${autres.join(', ')} : seul le message SKIP_WAITING est attendu (un autre écouteur peut répondre à des requêtes ; un plan qui en ajoute élargit cette garde)`)
  if (vu.inconnus.length > 0) problemes.push(`sw.js appelle ${[...new Set(vu.inconnus)].join(', ')} de workbox, que la garde ne connaît pas (une stratégie de cache, un gestionnaire par défaut...)`)
  if (!vu.nettoie) problemes.push('sw.js ne nettoie pas les anciens caches (cleanupOutdatedCaches)')
  if (vu.routes.length > 0) problemes.push("sw.js enregistre une route d'exécution : l'appli n'en a aucune par conception (rien de ce qu'elle demande ne se met en cache)")
  const urls = vu.precache.map((entree) => (typeof entree === 'string' ? entree : entree?.url))
  for (const url of urls) {
    const probleme = problemeDAdresse(url)
    if (probleme) problemes.push(probleme)
  }
  if (!urls.includes('index.html')) problemes.push("index.html n'est pas dans le précache : hors ligne, la page ne s'ouvrirait pas")
  const polices = urls.filter((url) => typeof url === 'string' && url.endsWith('.woff2'))
  if (polices.length < 4) problemes.push(`seulement ${polices.length} police(s) woff2 dans le précache (il en faut quatre : hors ligne la page s'ouvrirait sans ses polices)`)
  if (vu.navigations.length === 0) problemes.push("aucun repli de navigation : hors ligne, une adresse de l'appli ne s'ouvrirait pas")
  for (const options of vu.navigations) {
    const refus = Array.isArray(options.denylist) ? options.denylist.filter(estRegExp) : []
    for (const adresse of A_REFUSER) {
      if (!refus.some((motif) => reconnait(motif, adresse))) problemes.push(`le repli de navigation ne refuse pas ${adresse} : il rendrait la page de l'appli à la place`)
    }
    for (const adresse of A_SERVIR) {
      if (refus.some((motif) => reconnait(motif, adresse))) problemes.push(`le repli de navigation refuse ${adresse} : hors ligne, la page de l'appli ne s'ouvrirait pas`)
    }
  }
  for (const matcher of vu.routes) {
    for (const adresse of ADRESSES_DE_L_API) {
      let reconnue = false
      try {
        const url = new URL(adresse, ORIGINE)
        if (estRegExp(matcher)) reconnue = reconnait(matcher, url.href) || reconnait(matcher, adresse)
        else if (typeof matcher === 'function') reconnue = Boolean(matcher({ url, sameOrigin: true, request: { mode: 'cors', destination: 'image' } }))
        else if (typeof matcher === 'string') reconnue = adresse.startsWith(matcher)
      } catch {
        reconnue = false
      }
      if (reconnue) problemes.push(`une route d'exécution reconnaît ${adresse} : l'API ne se met jamais en cache`)
    }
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
export function verifiePwa(dist, { jetons, retourArriere = false, passerelle = false }) {
  const couleur = creme(jetons)
  if (couleur === undefined) return ['--color-creme introuvable dans les jetons']
  const existe = (src) => existsSync(join(dist, src.replace(/[?#].*$/, '').replace(/^\//, '')))
  const problemes = []
  const lis = (nom) => (existsSync(join(dist, nom)) ? readFileSync(join(dist, nom), 'utf8') : undefined)
  const sw = lis('sw.js')
  if (sw === undefined) problemes.push('sw.js manque')
  else problemes.push(...problemesDuServiceWorker(sw, { retourArriere, passerelle }).map((p) => `sw.js : ${p}`))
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
  const problemes = verifiePwa(dist, { jetons: readFileSync(fichierJetons, 'utf8'), retourArriere: options.includes('--retour-arriere'), passerelle: options.includes('--passerelle') })
  for (const probleme of problemes) console.error(process.env.GITHUB_ACTIONS ? `::error::${probleme}` : probleme)
  if (problemes.length === 0 && options.includes('--retour-arriere')) console.log(`${dist} : service worker de retour arrière (il se désinscrit), manifeste et icônes conformes.`)
  else if (problemes.length === 0 && options.includes('--passerelle')) console.log(`${dist} : service worker de passerelle (il prend la main seul : à retirer, voir docs/exploitation-front.md), rien de l'API en cache, manifeste et icônes conformes.`)
  else if (problemes.length === 0) console.log(`${dist} : service worker en attente du clic, rien de l'API en cache, manifeste et icônes conformes.`)
  process.exit(problemes.length === 0 ? 0 : 1)
}
