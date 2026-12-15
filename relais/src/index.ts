/**
 * Le relais de notre-popote.fr (spec § 2) : sert les fichiers du front avec les en-têtes de sécurité, et
 * transmet /api/* au conteneur de l'API avec l'en-tête secret et l'adresse IP vue par Cloudflare.
 */
export interface Env {
  ASSETS: Fetcher
  API_ORIGIN: string
  RELAY_SECRET: string
  /** `prod` seulement sur le domaine racine : `preload` n'a de sens que pour lui (voir `securite`). */
  ENVIRONNEMENT: 'essai' | 'prod'
  /** `enforce` sur l'essai comme sur la prod : la garde du banc (F8) a prouvé l'absence de violation. `report-only` n'est qu'un repli. */
  CSP_MODE: 'enforce' | 'report-only'
  CSP: string
  /**
   * The Sentry DSN of the front (D4), a secret of the Worker (`wrangler secret put SENTRY_DSN`), never in `wrangler.jsonc`: the repository is
   * public. Absent, nothing is sent (`docs/exploitation-front.md`).
   */
  SENTRY_DSN?: string
}

/**
 * Au-delà, l'amont est tenu pour injoignable : un Worker n'a sinon aucune borne à ses appels. Le délai ne borne que l'attente des en-têtes,
 * parce que le relais rend le corps sans le lire (`relais/workerd.test.ts`).
 */
const DELAI_AMONT_MS = 30_000
/**
 * Une lecture ou une invention de recette attend le modèle en une seule requête, que l'API borne à 75 s : le relais l'attend 90 s, sous
 * les 100 s après lesquelles Cloudflare coupe. Ce sont les routes que l'API laisse durer (`LONG_READING_PATHS` de `limites.py`), sauf
 * les tours de l'assistant : diffusés en flux, ils envoient leurs en-têtes avant 30 s.
 */
const DELAI_LECTURE_MS = 90_000
const LECTURES = /^\/api\/v1\/(recipe-readings|receipt-readings|recipe-inventions|recipe-drafts\/[^/]+\/adjustments)$/

const HSTS = 'max-age=63072000; includeSubDomains'

/**
 * `preload` demande l'inscription du domaine racine à la liste des navigateurs, et vaut pour tous ses
 * sous-domaines : il ne se pose que sur la prod, jamais sur le sous-domaine d'essai. Échec fermé : tout
 * ce qui n'est pas exactement `prod` n'a pas `preload`.
 */
function hsts(env: Env): string {
  return env.ENVIRONNEMENT === 'prod' ? `${HSTS}; preload` : HSTS
}

/** Ce que Workers Static Assets pose seul sur chaque fichier : le relais le remplace par sa politique. */
const CACHE_PAR_DEFAUT_DES_ASSETS = 'public, max-age=0, must-revalidate'
const IMMUABLE = 'public, max-age=31536000, immutable'
/** Les fichiers qui doivent se revalider à chaque visite : un `sw.js` ou un manifeste immuable ne se mettrait plus jamais à jour. */
const A_REVALIDER = new Set(['/sw.js', '/manifest.webmanifest', '/index.html'])

/**
 * Le `Cache-Control` d'un fichier du front, ou `undefined` pour laisser celui des fichiers. Un fichier haché de `/assets/` est immuable ;
 * le service worker, le manifeste et TOUTE page HTML se revalident. Un `Cache-Control` posé exprès (autre que le défaut des fichiers)
 * n'est pas écrasé.
 */
function cacheDuFichier(chemin: string, reponse: Response): string | undefined {
  // Une 304 ne remplace pas ce que le navigateur a gardé au 200 (elle met ses en-têtes à jour) : on n'y pose rien, et `index.ts` retire celui
  // des fichiers, sans quoi le défaut des fichiers effacerait `immutable` ou `no-cache`.
  if (reponse.status === 304) return undefined
  const pose = reponse.headers.get('Cache-Control')
  if (pose !== null && pose !== CACHE_PAR_DEFAUT_DES_ASSETS) return undefined
  const type = (reponse.headers.get('Content-Type') ?? '').toLowerCase()
  if (type.startsWith('text/html') || A_REVALIDER.has(chemin)) return 'no-cache'
  if (reponse.status === 200 && chemin.startsWith('/assets/') && type !== '') return IMMUABLE
  return undefined
}

const SECURITE: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  // Le micro sert au mode vocal d'« Aujourd'hui ».
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(), payment=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
}

/** Only an ingestion host of the EU region (D4): any other value is ignored, whatever its source. */
const EU_DSN = /^https:\/\/[0-9a-f]{32}@(o\d{1,20}\.ingest\.de\.sentry\.io)\/\d{1,20}$/
const CONNECT_SRC = /^\s*connect-src\s/
const ERROR_TRACKING_PATH = '/suivi-des-erreurs.json'

interface ErrorTracking {
  dsn: string
  ingestionOrigin: string
  environment: Env['ENVIRONNEMENT']
}

/**
 * What the front needs to send its errors, or `null` when nothing must leave: no DSN, a DSN outside the EU region, an unknown environment,
 * or a CSP without `connect-src` (the browser would refuse the sending under `default-src`).
 */
function errorTracking(env: Env): ErrorTracking | null {
  const dsn = env.SENTRY_DSN ?? ''
  const host = EU_DSN.exec(dsn)?.[1]
  if (host === undefined) return null
  if (env.ENVIRONNEMENT !== 'essai' && env.ENVIRONNEMENT !== 'prod') return null
  if (!env.CSP.split(';').some((directive) => CONNECT_SRC.test(directive))) return null
  return { dsn, ingestionOrigin: `https://${host}`, environment: env.ENVIRONNEMENT }
}

/** The CSP of the site, whose `connect-src` admits the exact ingestion host: never a wildcard. */
function contentSecurityPolicy(env: Env, tracking: ErrorTracking | null): string {
  if (tracking === null) return env.CSP
  return env.CSP.split(';')
    .map((directive) => (CONNECT_SRC.test(directive) ? `${directive.trimEnd()} ${tracking.ingestionOrigin}` : directive))
    .join(';')
}

/**
 * Read by the front at its first reportable error only (`src/error-tracking/report.ts`). `204` when nothing must be sent: no error in the
 * console of a browser, and nothing to parse. Never cached, so that removing the secret stops the sending at the next page.
 */
function errorTrackingSettings(env: Env, tracking: ErrorTracking | null): Response {
  if (tracking === null) {
    // Never the value: it holds the key of the project.
    if (env.SENTRY_DSN) console.error('relais : SENTRY_DSN ignoré (DSN hors de la région UE, environnement inconnu ou CSP sans connect-src)')
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })
  }
  return new Response(JSON.stringify({ dsn: tracking.dsn, environment: tracking.environment }), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/api/')) return relaie(request, url, env)
    const tracking = errorTracking(env)
    const fichier = url.pathname === ERROR_TRACKING_PATH && request.method === 'GET'
      ? errorTrackingSettings(env, tracking)
      : await env.ASSETS.fetch(request)
    const reponse = estLeRepliDUnFichierAbsent(url.pathname, fichier) ? await fichierAbsent(fichier) : new Response(fichier.body, fichier)
    reponse.headers.set('Strict-Transport-Security', hsts(env))
    for (const [k, v] of Object.entries(SECURITE)) reponse.headers.set(k, v)
    const cache = cacheDuFichier(url.pathname, reponse)
    if (cache !== undefined) reponse.headers.set('Cache-Control', cache)
    else if (reponse.status === 304) reponse.headers.delete('Cache-Control')
    reponse.headers.set(env.CSP_MODE === 'enforce' ? 'Content-Security-Policy'
      : 'Content-Security-Policy-Report-Only', contentSecurityPolicy(env, tracking))
    return reponse
  },
}

/**
 * Le build ne met aucune page HTML sous `/assets/` : du HTML là, c'est le repli SPA d'un fichier qui n'existe pas (un morceau de code
 * qu'un déploiement a retiré, demandé par une page ouverte avant lui). Rendu tel quel en 200, Safari le lirait comme un module et dirait
 * « 'text/html' is not a valid JavaScript MIME type », une erreur que personne ne reconnaît comme un échec de chargement.
 */
function estLeRepliDUnFichierAbsent(chemin: string, fichier: Response): boolean {
  return chemin.startsWith('/assets/') && (fichier.headers.get('Content-Type') ?? '').toLowerCase().startsWith('text/html')
}

/** Un 404 que personne ne garde : le même nom peut revenir avec un retour arrière du déploiement. */
async function fichierAbsent(repli: Response): Promise<Response> {
  await repli.body?.cancel()
  return new Response('Fichier introuvable.', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

async function relaie(request: Request, url: URL, env: Env): Promise<Response> {
  // Sans secret, l'amont refuserait de toute façon : on ne l'appelle pas (échec fermé).
  if (!env.RELAY_SECRET) {
    console.error('relais : RELAY_SECRET absent de la configuration')
    return amontIndisponible()
  }
  // La prod n'a pas son adresse dans `wrangler.jsonc` : un déploiement qui ne la pose pas la laisse absente.
  if (!env.API_ORIGIN) {
    console.error('relais : API_ORIGIN absente de la configuration')
    return amontIndisponible()
  }
  // Le chemin déjà normalisé par `URL` (`..` résolus) est posé sur l'origine configurée : la cible ne
  // peut sortir ni de l'hôte ni du préfixe /api/.
  const cible = new URL(env.API_ORIGIN)
  cible.pathname = url.pathname
  cible.search = url.search
  const entetes = new Headers(request.headers)
  entetes.delete('host')
  // Écrasés quoi que le client ait envoyé : c'est ce qui les rend dignes de confiance côté API.
  entetes.set('X-Popote-Relais', env.RELAY_SECRET)
  entetes.set('X-Popote-IP', request.headers.get('CF-Connecting-IP') ?? '')
  let amont: Response
  try {
    amont = await fetch(cible, {
      method: request.method,
      headers: entetes,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
      redirect: 'manual',
      // Aucune réponse de l'API n'entre dans le cache de Cloudflare (une route servie par URL, un PNG par
      // exemple, irait sinon à un autre foyer). `cache: 'no-store'` contourne le cache vers l'origine et
      // rend la requête non cachable ; `cacheTtlByStatus` négatif « instruit Cloudflare de ne pas cacher du
      // tout », pour tout statut, et vaut aussi si l'option `cache` n'était pas prise en charge.
      cache: 'no-store',
      cf: { cacheTtlByStatus: { '100-599': -1 } },
      signal: AbortSignal.timeout(LECTURES.test(url.pathname) ? DELAI_LECTURE_MS : DELAI_AMONT_MS),
    })
  } catch (erreur) {
    // Seulement le type de l'erreur : jamais l'URL, ni l'en-tête secret, ni un message de l'amont.
    console.error('relais : amont injoignable', erreur instanceof Error ? erreur.name : 'inconnue')
    return amontIndisponible()
  }
  // Sur le réseau de Cloudflare, un amont injoignable (DNS, connexion refusée, délai) ne fait PAS échouer
  // `fetch` : il rend la page d'erreur de Cloudflare en 520-530, qui nomme l'hôte. L'API n'émet jamais ces
  // codes ; on les remplace par la même 502 que l'échec de `fetch`.
  if (amont.status >= 520 && amont.status <= 530) {
    await amont.body?.cancel()
    console.error('relais : amont refusé par Cloudflare', amont.status)
    return amontIndisponible()
  }
  // Le corps passe tel quel : le lire ou le transformer dans le Worker le soumettrait au délai, qui couperait un tour de l'assistant à 30 s.
  const reponse = new Response(amont.body, amont)
  // Seulement ce que l'API n'a pas dit : ses propres en-têtes priment (Cache-Control compris).
  const parDefaut: Record<string, string> = {
    'Cache-Control': 'no-store',
    'Strict-Transport-Security': hsts(env),
    'X-Content-Type-Options': SECURITE['X-Content-Type-Options']!,
    'Referrer-Policy': SECURITE['Referrer-Policy']!,
  }
  for (const [k, v] of Object.entries(parDefaut)) if (!reponse.headers.has(k)) reponse.headers.set(k, v)
  return reponse
}

/** La 502 rendue quand l'API ne répond pas : un corps `problem+json` sans détail technique. */
function amontIndisponible(): Response {
  const corps = {
    type: 'about:blank',
    title: 'Popote ne peut pas joindre son serveur pour le moment. Réessaie dans un instant.',
    status: 502,
    code: 'api_indisponible',
  }
  return new Response(JSON.stringify(corps), {
    status: 502,
    headers: {
      'Content-Type': 'application/problem+json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
