// Garde de la PWA : ce que le `dist/` livre pour l'installer et l'ouvrir hors ligne, et ce qu'il ne doit jamais mettre en cache.
//
// Le `sw.js` n'est pas lu comme du texte : on l'EXÉCUTE dans un bac à sable qui simule le service worker et sa bibliothèque (workbox),
// sans déclencher aucun événement, et on regarde ce qu'il a déclaré (le précache, les routes, le refus de repli de navigation, ce qu'il
// fait au démarrage). Un commentaire, une chaîne ou un motif qui ressemble ne trompent pas ce contrôle.
//
// Il refuse : une activation forcée au démarrage (la mise à jour doit attendre le clic, `registerType: 'prompt'`), un précache qui
// contient autre chose que des fichiers de notre origine (une URL de l'API, d'un autre site, une image de mail), un repli de navigation
// qui avalerait `/api/` ou `/mail/`, et toute route d'exécution qui reconnaît `/api/` (rien de ce que l'appli demande à l'API ne se met
// en cache). Il compare aussi le manifeste (champs, icônes présentes, couleurs égales au jeton `--color-creme`) et `index.html`.
//
// LIMITES : le bac à sable voit ce que le fichier déclare au démarrage, pas ce qu'un événement ferait ensuite (un `fetch` écrit à la
// main dans un écouteur n'y est pas joué). La frontière réelle est la CSP et la preuve en navigateur (`e2e/pwa.spec.ts`).
//
// Usage : node scripts/verifie-pwa.mjs <dist> [--jetons src/styles/jetons.css]   (rend 1 au moindre problème)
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
  const vu = { skipWaiting: false, clientsClaim: false, nettoie: false, ecouteurs: [], precache: [], navigations: [], routes: [] }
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
          default:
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

const URL_EXTERNE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i
const ADRESSES_DE_L_API = ['/api/v1/me', '/api/healthz']

/** Les problèmes d'un `sw.js` (vide : conforme). */
export function problemesDuServiceWorker(contenu) {
  let vu
  try {
    vu = lisLeServiceWorker(contenu)
  } catch {
    return ["sw.js ne s'exécute pas : un fichier qui ne s'exécute pas ne remplace ni ne sert rien"]
  }
  const problemes = []
  if (vu.skipWaiting) problemes.push("sw.js force l'activation au démarrage (skipWaiting) : la mise à jour doit attendre le clic de « Recharger » (registerType: 'prompt')")
  if (!vu.ecouteurs.includes('message')) problemes.push("sw.js n'écoute pas le message SKIP_WAITING : « Recharger » ne ferait rien")
  if (!vu.nettoie) problemes.push('sw.js ne nettoie pas les anciens caches (cleanupOutdatedCaches)')
  const urls = vu.precache.map((entree) => (typeof entree === 'string' ? entree : entree?.url))
  for (const url of urls) {
    if (typeof url !== 'string') problemes.push(`un précache sans adresse lisible : ${String(url)}`)
    else if (URL_EXTERNE.test(url)) problemes.push(`un précache hors de notre origine : ${url.slice(0, 80)}`)
    else if (/^\/?api(?:\/|$)/i.test(url)) problemes.push(`l'API dans le précache : ${url.slice(0, 80)}`)
    else if (/^\/?mail\//i.test(url)) problemes.push(`une image de mail dans le précache (elle sert les mails, pas l'appli) : ${url.slice(0, 80)}`)
  }
  if (!urls.includes('index.html')) problemes.push("index.html n'est pas dans le précache : hors ligne, la page ne s'ouvrirait pas")
  const polices = urls.filter((url) => typeof url === 'string' && url.endsWith('.woff2'))
  if (polices.length < 4) problemes.push(`seulement ${polices.length} police(s) woff2 dans le précache (il en faut quatre : hors ligne la page s'ouvrirait sans ses polices)`)
  if (vu.navigations.length === 0) problemes.push("aucun repli de navigation : hors ligne, une adresse de l'appli ne s'ouvrirait pas")
  for (const options of vu.navigations) {
    const refus = Array.isArray(options.denylist) ? options.denylist.filter(estRegExp) : []
    for (const adresse of [...ADRESSES_DE_L_API, '/mail/lasagnes.png']) {
      if (!refus.some((motif) => motif.test(adresse))) problemes.push(`le repli de navigation ne refuse pas ${adresse} : il rendrait la page de l'appli à la place`)
    }
  }
  for (const matcher of vu.routes) {
    for (const adresse of ADRESSES_DE_L_API) {
      let reconnue = false
      try {
        const url = new URL(adresse, 'https://exemple.test')
        if (estRegExp(matcher)) reconnue = matcher.test(url.href) || matcher.test(adresse)
        else if (typeof matcher === 'function') reconnue = Boolean(matcher({ url, sameOrigin: true, request: { mode: 'cors', destination: '' } }))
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
export function verifiePwa(dist, { jetons }) {
  const couleur = creme(jetons)
  if (couleur === undefined) return ['--color-creme introuvable dans les jetons']
  const existe = (src) => existsSync(join(dist, src.replace(/[?#].*$/, '').replace(/^\//, '')))
  const problemes = []
  const lis = (nom) => (existsSync(join(dist, nom)) ? readFileSync(join(dist, nom), 'utf8') : undefined)
  const sw = lis('sw.js')
  if (sw === undefined) problemes.push('sw.js manque')
  else problemes.push(...problemesDuServiceWorker(sw).map((p) => `sw.js : ${p}`))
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
    console.error('Usage : node scripts/verifie-pwa.mjs <dist> [--jetons src/styles/jetons.css] (dossier ou fichier absent)')
    process.exit(1)
  }
  const problemes = verifiePwa(dist, { jetons: readFileSync(fichierJetons, 'utf8') })
  for (const probleme of problemes) console.error(process.env.GITHUB_ACTIONS ? `::error::${probleme}` : probleme)
  if (problemes.length === 0) console.log(`${dist} : service worker en attente du clic, rien de l'API en cache, manifeste et icônes conformes.`)
  process.exit(problemes.length === 0 ? 0 : 1)
}
