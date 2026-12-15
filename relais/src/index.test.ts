import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import relais, { type Env } from './index'

const SECRET = 'secret-de-test-pas-un-vrai'
const ORIGINE = 'https://api.exemple.test'

function environnement(surcharge: Partial<Env> = {}) {
  const assets = vi.fn<() => Promise<Response>>(async () => new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }))
  const env = {
    ASSETS: { fetch: assets } as unknown as Fetcher,
    API_ORIGIN: ORIGINE,
    RELAY_SECRET: SECRET,
    ENVIRONNEMENT: 'essai',
    CSP_MODE: 'report-only',
    CSP: "default-src 'self'",
    ...surcharge,
  } satisfies Env
  return { env, assets }
}

function appelle(env: Env, chemin: string, init?: RequestInit) {
  return relais.fetch(new Request(`https://essai.notre-popote.fr${chemin}`, init), env)
}

describe('relais — les fichiers du front', () => {
  it('pose les en-têtes de sécurité sur un fichier', async () => {
    const { env } = environnement()

    const r = await appelle(env, '/')

    expect(r.status).toBe(200)
    expect(r.headers.get('Strict-Transport-Security')).toBe('max-age=63072000; includeSubDomains')
    expect(r.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(r.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin')
    expect(r.headers.get('Permissions-Policy')).toBe('camera=(self), microphone=(self), geolocation=(), payment=()')
    expect(r.headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin')
  })

  it('pose preload sur la prod seulement', async () => {
    const { env } = environnement({ ENVIRONNEMENT: 'prod' })

    const r = await appelle(env, '/')

    expect(r.headers.get('Strict-Transport-Security')).toBe('max-age=63072000; includeSubDomains; preload')
  })

  it.each([
    ['essai', 'essai'],
    ['absent', undefined],
    ['inconnu', 'Prod'],
  ])('ne pose pas preload quand l’environnement est %s (échec fermé)', async (_cas, valeur) => {
    const { env } = environnement({ ENVIRONNEMENT: valeur as Env['ENVIRONNEMENT'] })

    const r = await appelle(env, '/')

    expect(r.headers.get('Strict-Transport-Security')).not.toContain('preload')
  })

  it('envoie la CSP en rapport seul tant que le mode est report-only', async () => {
    const { env } = environnement({ CSP_MODE: 'report-only' })

    const r = await appelle(env, '/')

    expect(r.headers.get('Content-Security-Policy-Report-Only')).toBe("default-src 'self'")
    expect(r.headers.has('Content-Security-Policy')).toBe(false)
  })

  it('applique la CSP en mode enforce, sans la version en rapport', async () => {
    const { env } = environnement({ CSP_MODE: 'enforce' })

    const r = await appelle(env, '/')

    expect(r.headers.get('Content-Security-Policy')).toBe("default-src 'self'")
    expect(r.headers.has('Content-Security-Policy-Report-Only')).toBe(false)
  })

  it('garde les en-têtes de sécurité même quand le fichier est introuvable', async () => {
    const { env, assets } = environnement()
    assets.mockResolvedValueOnce(new Response('absent', { status: 404 }))

    const r = await appelle(env, '/inconnu.js')

    expect(r.status).toBe(404)
    expect(r.headers.get('Strict-Transport-Security')).toContain('max-age=')
  })
})

const IMMUABLE = 'public, max-age=31536000, immutable'
// Ce que Workers Static Assets pose seul sur chaque fichier : le relais le remplace par sa politique.
const PAR_DEFAUT_DES_ASSETS = 'public, max-age=0, must-revalidate'

function fichier(type: string, corps = 'x', entetes: Record<string, string> = {}, statut = 200) {
  return new Response(corps, { status: statut, headers: { 'Content-Type': type, 'Cache-Control': PAR_DEFAUT_DES_ASSETS, ...entetes } })
}

describe('relais — le cache des fichiers', () => {
  async function cacheDe(chemin: string, reponse: Response) {
    const { env, assets } = environnement()
    assets.mockResolvedValueOnce(reponse)
    return (await appelle(env, chemin)).headers.get('Cache-Control')
  }

  it.each([
    ['/assets/index-abc123.js', 'text/javascript'],
    ['/assets/index-abc123.css', 'text/css'],
    ['/assets/fredoka-latin-abc123.woff2', 'font/woff2'],
  ])('un fichier haché de %s est immuable un an', async (chemin, type) => {
    expect(await cacheDe(chemin, fichier(type))).toBe(IMMUABLE)
  })

  it('une adresse inconnue sous /assets/, qui retombe sur index.html (repli SPA), rend 404 et ne se garde nulle part', async () => {
    const { env, assets } = environnement({ CSP_MODE: 'enforce' })
    assets.mockResolvedValueOnce(fichier('text/html; charset=utf-8', '<html></html>'))

    const r = await appelle(env, '/assets/entrer-ancien.js')

    // Safari lirait la page comme un module (« 'text/html' is not a valid JavaScript MIME type ») : un vrai 404 lui fait dire
    // « Importing a module script failed », que le routeur et `chargement-module.ts` reconnaissent.
    expect(r.status).toBe(404)
    expect(r.headers.get('Content-Type')).toBe('text/plain; charset=utf-8')
    expect(r.headers.get('Cache-Control')).toBe('no-store')
    expect(await r.text()).not.toContain('<html')
    expect(r.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(r.headers.get('Content-Security-Policy')).toBe("default-src 'self'")
  })

  it('une adresse inconnue hors de /assets/ retombe toujours sur la page (les routes de l’appli)', async () => {
    const { env, assets } = environnement()
    assets.mockResolvedValueOnce(fichier('text/html', '<html></html>'))

    const r = await appelle(env, '/semaine/jour/2026-12-14')

    expect(r.status).toBe(200)
    expect(await r.text()).toBe('<html></html>')
  })

  it.each([
    ['/sw.js', 'text/javascript'],
    ['/manifest.webmanifest', 'application/manifest+json'],
    ['/index.html', 'text/html'],
    ['/', 'text/html'],
    ['/accueil', 'text/html'],
  ])('%s se revalide à chaque visite (no-cache)', async (chemin, type) => {
    expect(await cacheDe(chemin, fichier(type))).toBe('no-cache')
  })

  it('une erreur ou une redirection sous /assets/ n’est pas immuable : elle garde ce que les fichiers ont posé', async () => {
    expect(await cacheDe('/assets/absent.js', fichier('text/plain', 'absent', {}, 404))).toBe(PAR_DEFAUT_DES_ASSETS)
    expect(await cacheDe('/assets/x.js', fichier('text/javascript', '', { Location: '/' }, 307))).toBe(PAR_DEFAUT_DES_ASSETS)
  })

  it('une 304 ne remplace pas ce que le navigateur a gardé : le Cache-Control des fichiers est retiré, aucun n’est posé', async () => {
    const { env, assets } = environnement()
    assets.mockResolvedValueOnce(new Response(null, { status: 304, headers: { 'Cache-Control': PAR_DEFAUT_DES_ASSETS } }))
    const r = await appelle(env, '/assets/index-abc123.js')
    expect(r.status).toBe(304)
    expect(r.headers.has('Cache-Control')).toBe(false)
  })

  it('/sw.js n’est jamais immuable (un service worker immuable ne se mettrait plus jamais à jour)', async () => {
    expect(await cacheDe('/sw.js', fichier('text/javascript'))).not.toContain('immutable')
  })

  it('un Cache-Control que les fichiers ont posé exprès (autre que celui par défaut) n’est pas écrasé', async () => {
    expect(await cacheDe('/assets/index-abc123.js', fichier('text/javascript', 'x', { 'Cache-Control': 'private, max-age=60' }))).toBe('private, max-age=60')
  })

  it('un fichier hors de /assets/ (une icône) garde ce que les fichiers ont posé', async () => {
    expect(await cacheDe('/icone-192.png', fichier('image/png'))).toBe(PAR_DEFAUT_DES_ASSETS)
  })
})

describe('relais — /api/*', () => {
  const amont = vi.fn<typeof fetch>()

  beforeEach(() => {
    amont.mockReset()
    amont.mockResolvedValue(new Response('{"status":"ok"}', { headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', amont)
  })
  afterEach(() => vi.unstubAllGlobals())

  function requeteAmont(): { cible: URL, entetes: Headers, init: RequestInit } {
    const [cible, init] = amont.mock.calls[0] as [URL, RequestInit]
    return { cible, entetes: init.headers as Headers, init }
  }

  it('relaie vers l’origine configurée avec le chemin et la requête, sans passer par les fichiers', async () => {
    const { env, assets } = environnement()

    const r = await appelle(env, '/api/healthz?verbeux=1')

    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ status: 'ok' })
    expect(requeteAmont().cible.href).toBe(`${ORIGINE}/api/healthz?verbeux=1`)
    expect(assets).not.toHaveBeenCalled()
  })

  it('pose le secret et l’IP vue par Cloudflare', async () => {
    const { env } = environnement()

    await appelle(env, '/api/healthz', { headers: { 'CF-Connecting-IP': '203.0.113.7' } })

    const { entetes } = requeteAmont()
    expect(entetes.get('X-Popote-Relais')).toBe(SECRET)
    expect(entetes.get('X-Popote-IP')).toBe('203.0.113.7')
  })

  it('écrase le secret et l’IP envoyés par le client', async () => {
    const { env } = environnement()

    await appelle(env, '/api/healthz', {
      headers: {
        'CF-Connecting-IP': '203.0.113.7',
        'X-Popote-Relais': 'secret-forge-par-le-client',
        'X-Popote-IP': '10.0.0.1',
      },
    })

    const { entetes } = requeteAmont()
    expect(entetes.get('X-Popote-Relais')).toBe(SECRET)
    expect(entetes.get('X-Popote-IP')).toBe('203.0.113.7')
  })

  it('n’accorde pas une IP forgée par le client quand Cloudflare n’en donne aucune', async () => {
    const { env } = environnement()

    await appelle(env, '/api/healthz', { headers: { 'X-Popote-IP': '10.0.0.1' } })

    expect(requeteAmont().entetes.get('X-Popote-IP')).toBe('')
  })

  it('transmet la méthode, le corps et les cookies, sans l’hôte d’origine', async () => {
    const { env } = environnement()

    await appelle(env, '/api/recettes', {
      method: 'POST',
      body: '{"nom":"soupe"}',
      headers: { 'Content-Type': 'application/json', Cookie: 'a=1' },
    })

    const { entetes, init } = requeteAmont()
    expect(init.method).toBe('POST')
    expect(init.redirect).toBe('manual')
    expect(await new Response(init.body as BodyInit).text()).toBe('{"nom":"soupe"}')
    expect(entetes.get('Cookie')).toBe('a=1')
    expect(entetes.has('host')).toBe(false)
  })

  it('n’envoie pas de corps pour un GET', async () => {
    const { env } = environnement()

    await appelle(env, '/api/healthz')

    expect(requeteAmont().init.body).toBeUndefined()
  })

  it.each([
    ['/api', 'le préfixe seul'],
    ['/apis/x', 'un préfixe voisin'],
    ['/API/healthz', 'une autre casse'],
    ['/api/../index.html', 'un chemin qui remonte hors de /api/'],
    ['/api/%2e%2e/index.html', 'un point encodé qui remonte hors de /api/'],
    ['/connexion', 'une route du front'],
  ])('ne relaie pas %s (%s) : le front le sert', async (chemin) => {
    const { env, assets } = environnement()

    const r = await appelle(env, chemin)

    expect(amont).not.toHaveBeenCalled()
    expect(assets).toHaveBeenCalledOnce()
    expect(r.headers.get('Strict-Transport-Security')).toContain('max-age=')
  })

  it('pose Cache-Control: no-store quand l’amont ne dit rien', async () => {
    const { env } = environnement()

    const r = await appelle(env, '/api/healthz')

    expect(r.headers.get('Cache-Control')).toBe('no-store')
  })

  it('interdit le cache de Cloudflare pour le sous-appel, quel que soit le statut', async () => {
    const { env } = environnement()

    await appelle(env, '/api/photos/x.png')

    const init = requeteAmont().init as RequestInit & { cf?: { cacheTtlByStatus?: Record<string, number> } }
    expect(init.cache).toBe('no-store')
    expect(init.cf?.cacheTtlByStatus).toEqual({ '100-599': -1 })
  })

  it('pose les en-têtes de sécurité d’une réponse JSON', async () => {
    const { env } = environnement()

    const r = await appelle(env, '/api/healthz')

    expect(r.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(r.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin')
    expect(r.headers.get('Strict-Transport-Security')).toBe('max-age=63072000; includeSubDomains')
    expect(r.headers.get('Cache-Control')).toBe('no-store')
  })

  it('pose preload sur les réponses de l’API en prod seulement', async () => {
    const { env } = environnement({ ENVIRONNEMENT: 'prod' })

    const r = await appelle(env, '/api/healthz')

    expect(r.headers.get('Strict-Transport-Security')).toContain('preload')
  })

  it('n’écrase pas les en-têtes de sécurité posés par l’API', async () => {
    amont.mockResolvedValue(new Response('{}', {
      headers: {
        'X-Content-Type-Options': 'nosniff, autre',
        'Referrer-Policy': 'no-referrer',
        'Strict-Transport-Security': 'max-age=1',
        'Cache-Control': 'private, no-cache',
      },
    }))
    const { env } = environnement()

    const r = await appelle(env, '/api/semaine')

    expect(r.headers.get('X-Content-Type-Options')).toBe('nosniff, autre')
    expect(r.headers.get('Referrer-Policy')).toBe('no-referrer')
    expect(r.headers.get('Strict-Transport-Security')).toBe('max-age=1')
    expect(r.headers.get('Cache-Control')).toBe('private, no-cache')
  })

  it('respecte le Cache-Control de l’amont', async () => {
    amont.mockResolvedValue(new Response('{}', { headers: { 'Cache-Control': 'private, max-age=60' } }))
    const { env } = environnement()

    const r = await appelle(env, '/api/semaine')

    expect(r.headers.get('Cache-Control')).toBe('private, max-age=60')
  })

  it('rend tel quel le statut et le Set-Cookie de l’amont', async () => {
    const reponse = new Response('{}', { status: 409 })
    reponse.headers.append('Set-Cookie', '__Host-session=x; HttpOnly; Secure; Path=/')
    amont.mockResolvedValue(reponse)
    const { env } = environnement()

    const r = await appelle(env, '/api/session', { method: 'POST' })

    expect(r.status).toBe(409)
    expect(r.headers.get('Set-Cookie')).toBe('__Host-session=x; HttpOnly; Secure; Path=/')
  })

  it('ne suit pas une redirection de l’amont : le client la reçoit', async () => {
    amont.mockResolvedValue(new Response(null, { status: 302, headers: { Location: '/api/ailleurs' } }))
    const { env } = environnement()

    const r = await appelle(env, '/api/ancien')

    expect(r.status).toBe(302)
    expect(r.headers.get('Location')).toBe('/api/ailleurs')
  })
})

describe('relais — l’amont est en panne', () => {
  const amont = vi.fn<typeof fetch>()

  beforeEach(() => {
    amont.mockReset()
    vi.stubGlobal('fetch', amont)
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it.each([
    ['la connexion échoue', new TypeError('fetch failed: connect ECONNREFUSED 10.1.2.3:443')],
    ['le délai est dépassé', new DOMException('The operation timed out', 'TimeoutError')],
  ])('rend une 502 problem+json quand %s', async (_cas, erreur) => {
    amont.mockRejectedValue(erreur)
    const { env } = environnement()

    const r = await appelle(env, '/api/healthz')

    expect(r.status).toBe(502)
    expect(r.headers.get('Content-Type')).toBe('application/problem+json')
    expect(r.headers.get('Cache-Control')).toBe('no-store')
    const corps = await r.json() as Record<string, unknown>
    expect(corps).toMatchObject({ status: 502, code: 'api_indisponible' })
    expect(corps.title).toEqual(expect.stringContaining('Réessaie'))
  })

  it.each([520, 522, 526, 530])(
    'remplace la page d’erreur Cloudflare %i, qui nomme l’hôte, par la 502 problem+json', async (statut) => {
      amont.mockResolvedValue(new Response(`<title>Origin DNS error | api.exemple.test</title>`, {
        status: statut, headers: { 'Content-Type': 'text/html' },
      }))
      const { env } = environnement()

      const r = await appelle(env, '/api/healthz')

      expect(r.status).toBe(502)
      expect(r.headers.get('Content-Type')).toBe('application/problem+json')
      expect(r.headers.get('Cache-Control')).toBe('no-store')
      expect(await r.text()).not.toContain('api.exemple.test')
    })

  it.each([500, 502, 503, 504])('laisse passer l’erreur %i émise par l’API elle-même', async (statut) => {
    amont.mockResolvedValue(new Response('{"code":"autre"}', { status: statut }))
    const { env } = environnement()

    const r = await appelle(env, '/api/healthz')

    expect(r.status).toBe(statut)
    expect(await r.json()).toEqual({ code: 'autre' })
  })

  it('ne laisse filtrer ni le secret, ni l’origine, ni le message de l’erreur', async () => {
    amont.mockRejectedValue(new TypeError(`fetch failed: ${ORIGINE} ${SECRET} ECONNREFUSED`))
    const { env } = environnement()

    const r = await appelle(env, '/api/healthz')

    const texte = await r.text()
    expect(texte).not.toContain(SECRET)
    expect(texte).not.toContain('api.exemple.test')
    expect(texte).not.toContain('ECONNREFUSED')
    expect(Object.keys(JSON.parse(texte)).sort()).toEqual(['code', 'status', 'title', 'type'])
  })

  it('n’écrit pas le secret dans les journaux', async () => {
    amont.mockRejectedValue(new TypeError(`fetch failed ${SECRET}`))
    const { env } = environnement()

    await appelle(env, '/api/healthz')

    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(SECRET)
  })

  it('borne l’appel à l’amont par un délai', async () => {
    amont.mockResolvedValue(new Response('{}'))
    const { env } = environnement()

    await appelle(env, '/api/healthz')

    const init = amont.mock.calls[0]![1] as RequestInit
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it.each([
    ['/api/healthz', 30_000],
    ['/api/v1/recipe-drafts/b1c2d3e4-0000-4000-8000-000000000001', 30_000],
    ['/api/v1/recipe-readings', 90_000],
    ['/api/v1/receipt-readings', 90_000],
    ['/api/v1/recipe-inventions', 90_000],
    ['/api/v1/recipe-drafts/b1c2d3e4-0000-4000-8000-000000000001/adjustments', 90_000],
    ['/api/v1/recipe-drafts/a/b/adjustments', 30_000],
  ])('attend l’amont le temps de sa route : %s, %i ms', async (chemin, attente) => {
    amont.mockResolvedValue(new Response('{}'))
    const delai = vi.spyOn(AbortSignal, 'timeout')
    const { env } = environnement()

    await appelle(env, chemin, { method: 'POST', body: '{}' })

    expect(delai).toHaveBeenCalledWith(attente)
  })

  it.each(['', undefined as unknown as string])('refuse de relayer sans secret configuré (%s)', async (secret) => {
    const { env } = environnement({ RELAY_SECRET: secret })

    const r = await appelle(env, '/api/healthz')

    expect(amont).not.toHaveBeenCalled()
    expect(r.status).toBe(502)
    expect(await r.json()).toMatchObject({ code: 'api_indisponible' })
  })

  // La prod n'a pas d'adresse dans `wrangler.jsonc` : un `wrangler deploy --env prod` sans `--var API_ORIGIN:…` la laisse absente.
  it.each(['', undefined as unknown as string])('refuse de relayer sans adresse de l’API configurée (%s)', async (origine) => {
    const { env } = environnement({ API_ORIGIN: origine })

    const r = await appelle(env, '/api/healthz')

    expect(amont).not.toHaveBeenCalled()
    expect(r.status).toBe(502)
    expect(await r.json()).toMatchObject({ code: 'api_indisponible' })
  })
})

describe('relais — le suivi des erreurs (Sentry, D4)', () => {
  // A made-up key and made-up numbers: never the real project's.
  const DSN = 'https://0123456789abcdef0123456789abcdef@o1.ingest.de.sentry.io/2'
  const CSP = "default-src 'self'; connect-src 'self'; object-src 'none'"

  afterEach(() => vi.restoreAllMocks())

  it.each([
    ['absent', undefined],
    ['vide', ''],
  ])('sans DSN (%s), la CSP reste telle quelle et la configuration est vide (204) : rien ne part, sans bruit', async (_cas, dsn) => {
    const erreur = vi.spyOn(console, 'error')
    const { env, assets } = environnement({ CSP, SENTRY_DSN: dsn })

    const page = await appelle(env, '/')
    const configuration = await appelle(env, '/suivi-des-erreurs.json')

    expect(page.headers.get('Content-Security-Policy-Report-Only')).toBe(CSP)
    expect(configuration.status).toBe(204)
    expect(await configuration.text()).toBe('')
    expect(configuration.headers.get('Cache-Control')).toBe('no-store')
    expect(assets).toHaveBeenCalledTimes(1)
    expect(erreur).not.toHaveBeenCalled()
  })

  it('avec un DSN, connect-src admet l’hôte d’ingestion exact, et lui seul', async () => {
    const { env } = environnement({ CSP, SENTRY_DSN: DSN, CSP_MODE: 'enforce' })

    const r = await appelle(env, '/')

    expect(r.headers.get('Content-Security-Policy')).toBe(
      "default-src 'self'; connect-src 'self' https://o1.ingest.de.sentry.io; object-src 'none'",
    )
  })

  it('avec un DSN, la configuration donne le DSN et l’environnement, jamais gardée en cache, avec les en-têtes de sécurité', async () => {
    const { env, assets } = environnement({ CSP, SENTRY_DSN: DSN, ENVIRONNEMENT: 'prod' })

    const r = await appelle(env, '/suivi-des-erreurs.json')

    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ dsn: DSN, environment: 'prod' })
    expect(r.headers.get('Content-Type')).toBe('application/json')
    expect(r.headers.get('Cache-Control')).toBe('no-store')
    expect(r.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(r.headers.get('Strict-Transport-Security')).toContain('max-age=63072000')
    expect(assets).not.toHaveBeenCalled()
  })

  it('la configuration ne répond qu’au GET : une autre méthode va aux fichiers', async () => {
    const { env, assets } = environnement({ CSP, SENTRY_DSN: DSN })

    await appelle(env, '/suivi-des-erreurs.json', { method: 'POST' })

    expect(assets).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['hors de l’Union européenne', 'https://0123456789abcdef0123456789abcdef@o1.ingest.us.sentry.io/2'],
    ['sans région', 'https://0123456789abcdef0123456789abcdef@o1.ingest.sentry.io/2'],
    ['en clair', 'http://0123456789abcdef0123456789abcdef@o1.ingest.de.sentry.io/2'],
    ['vers un autre hôte', 'https://0123456789abcdef0123456789abcdef@o1.ingest.de.sentry.io.exemple.test/2'],
    ['avec un mot de passe', 'https://0123456789abcdef0123456789abcdef:secret@o1.ingest.de.sentry.io/2'],
    ['avec un port', 'https://0123456789abcdef0123456789abcdef@o1.ingest.de.sentry.io:8443/2'],
    ['avec un chemin de plus', 'https://0123456789abcdef0123456789abcdef@o1.ingest.de.sentry.io/2/x'],
    ['avec une requête', 'https://0123456789abcdef0123456789abcdef@o1.ingest.de.sentry.io/2?a=b'],
    ['avec une clé trop courte', 'https://0123456789abcdef@o1.ingest.de.sentry.io/2'],
    ['avec une espace', ` ${DSN}`],
    ['qui glisse une directive', `${DSN}; script-src *`],
  ])('un DSN %s est ignoré : ni CSP élargie, ni configuration', async (_cas, dsn) => {
    const erreur = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { env } = environnement({ CSP, SENTRY_DSN: dsn })

    const page = await appelle(env, '/')
    const configuration = await appelle(env, '/suivi-des-erreurs.json')

    expect(page.headers.get('Content-Security-Policy-Report-Only')).toBe(CSP)
    expect(configuration.status).toBe(204)
    expect(erreur).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(erreur.mock.calls)).not.toContain('0123456789abcdef')
  })

  it('sans directive connect-src, la CSP n’est pas élargie et rien ne part (le navigateur refuserait l’envoi)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { env } = environnement({ CSP: "default-src 'self'", SENTRY_DSN: DSN })

    const page = await appelle(env, '/')
    const configuration = await appelle(env, '/suivi-des-erreurs.json')

    expect(page.headers.get('Content-Security-Policy-Report-Only')).toBe("default-src 'self'")
    expect(configuration.status).toBe(204)
  })

  it('un environnement inconnu ne donne aucune configuration (échec fermé)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { env } = environnement({ CSP, SENTRY_DSN: DSN, ENVIRONNEMENT: 'Prod' as Env['ENVIRONNEMENT'] })

    const r = await appelle(env, '/suivi-des-erreurs.json')

    expect(r.status).toBe(204)
  })
})
