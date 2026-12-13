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

  it('une adresse inconnue sous /assets/, qui retombe sur index.html (repli SPA), n’est JAMAIS immuable', async () => {
    expect(await cacheDe('/assets/inconnu.js', fichier('text/html; charset=utf-8', '<html></html>'))).toBe('no-cache')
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

  it('même sous /assets/, un fichier HTML n’est jamais immuable', async () => {
    expect(await cacheDe('/assets/page.html', fichier('text/html'))).toBe('no-cache')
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

  it.each(['', undefined as unknown as string])('refuse de relayer sans secret configuré (%s)', async (secret) => {
    const { env } = environnement({ RELAY_SECRET: secret })

    const r = await appelle(env, '/api/healthz')

    expect(amont).not.toHaveBeenCalled()
    expect(r.status).toBe(502)
    expect(await r.json()).toMatchObject({ code: 'api_indisponible' })
  })
})

describe('relais — le délai de l’amont', () => {
  const amont = vi.fn<typeof fetch>()
  const FIL = '/api/v1/threads/0b8f2c4e-9d1a-4f3b-8c6e-2a7d5e1f9b30/messages'

  beforeEach(() => {
    vi.useFakeTimers()
    // La minuterie d'`AbortSignal.timeout` est celle de la plateforme, hors de l'horloge simulée : on la rejoue sur elle.
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const controleur = new AbortController()
      setTimeout(() => controleur.abort(new DOMException('The operation timed out', 'TimeoutError')), ms)
      return controleur.signal
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    amont.mockReset()
    vi.stubGlobal('fetch', amont)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  /** Un flux SSE d'un événement toutes les 200 ms, qui s'arrête comme le vrai `fetch` quand son signal coupe. */
  function fluxDe(secondes: number, signal: AbortSignal): ReadableStream<Uint8Array> {
    const octets = new TextEncoder()
    return new ReadableStream({
      start(controleur) {
        let envoyes = 0
        const minuterie = setInterval(() => {
          controleur.enqueue(octets.encode(`event: texte\ndata: ${envoyes}\n\n`))
          envoyes += 1
          if (envoyes === secondes * 5) {
            clearInterval(minuterie)
            controleur.close()
          }
        }, 200)
        signal.addEventListener('abort', () => {
          clearInterval(minuterie)
          controleur.error(signal.reason)
        })
      },
    })
  }

  function amontEnFluxDe(secondes: number) {
    amont.mockImplementation(async (_cible, init) => new Response(fluxDe(secondes, init!.signal!), {
      headers: { 'Content-Type': 'text/event-stream' },
    }))
  }

  /** Un amont qui ne répond jamais : seul le signal du relais le fait lâcher. */
  function amontMuet() {
    amont.mockImplementation((_cible, init) => new Promise((_resolu, rejete) => {
      init!.signal!.addEventListener('abort', () => rejete(init!.signal!.reason))
    }))
  }

  async function lectureApres(reponse: Response, ms: number): Promise<PromiseSettledResult<string>> {
    const lecture = Promise.allSettled([reponse.text()])
    await vi.advanceTimersByTimeAsync(ms)
    return (await lecture)[0]
  }

  it('ne coupe pas un flux de l’assistant de 60 s à un événement par 200 ms', async () => {
    amontEnFluxDe(60)
    const { env } = environnement()

    const r = await appelle(env, FIL, { method: 'POST', body: '{}' })
    const lecture = await lectureApres(r, 60_000)

    expect(lecture.status).toBe('fulfilled')
    expect((lecture as PromiseFulfilledResult<string>).value.match(/^event: texte$/gm)).toHaveLength(300)
  })

  it('coupe toujours à 30 s un flux sur une autre route', async () => {
    amontEnFluxDe(60)
    const { env } = environnement()

    const r = await appelle(env, '/api/v1/me')
    const lecture = await lectureApres(r, 60_000)

    expect(lecture.status).toBe('rejected')
    expect((lecture as PromiseRejectedResult).reason).toMatchObject({ name: 'TimeoutError' })
  })

  it.each([
    ['/api/v1/me', 30_000],
    ['/api/v1/threads/0b8f2c4e-9d1a-4f3b-8c6e-2a7d5e1f9b30', 30_000],
    ['/api/v1/threads/0b8f2c4e-9d1a-4f3b-8c6e-2a7d5e1f9b30/messages/autre', 30_000],
    ['/api/v1/threads/0b8f2c4e/9d1a/messages', 30_000],
    ['/api/v1/threads//messages', 30_000],
    ['/api/v1/threads/0b8f2c4e-9d1a-4f3b-8c6e-2a7d5e1f9b30/messagesx', 30_000],
    [FIL, 90_000],
  ])('lâche un amont muet sur %s à %i ms, pas avant', async (chemin, delai) => {
    amontMuet()
    const { env } = environnement()

    const reponse = appelle(env, chemin, { method: 'POST', body: '{}' })
    const tot = Promise.race([reponse, new Promise((resolu) => setTimeout(() => resolu('en attente'), delai - 1))])
    await vi.advanceTimersByTimeAsync(delai - 1)
    expect(await tot).toBe('en attente')
    await vi.advanceTimersByTimeAsync(1)

    const r = await reponse
    expect(r.status).toBe(502)
    expect(await r.json()).toMatchObject({ code: 'api_indisponible' })
  })
})
