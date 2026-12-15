import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const SCRIPT = fileURLToPath(new URL('./fumee-essai.sh', import.meta.url))
const POLICE = '/assets/fredoka-latin-abc.woff2'
const SECURITE = {
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(), payment=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
}
const CSP = { 'Content-Security-Policy': "default-src 'self'; script-src 'self'; object-src 'none'" }

/** Les réponses d'un site conforme ; chaque test en change une. `null` : 404. */
function siteConforme() {
  return {
    '/': { type: 'text/html', corps: `<html><head><link rel="preload" as="font" type="font/woff2" crossorigin href="${POLICE}"></head></html>`, entetes: { ...SECURITE, ...CSP, 'Cache-Control': 'no-cache' } },
    '/sw.js': { type: 'text/javascript', corps: 'x', entetes: { 'Cache-Control': 'no-cache' } },
    '/manifest.webmanifest': { type: 'application/manifest+json', corps: '{}', entetes: { 'Cache-Control': 'no-cache' } },
    '/assets/inexistant-fumee-00000000.js': null,
    [POLICE]: { type: 'font/woff2', corps: 'wOF2', entetes: { 'Cache-Control': 'public, max-age=31536000, immutable' } },
    '/api/healthz': { type: 'application/json', corps: '{"status":"ok"}', entetes: { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' } },
  }
}

let serveur
let reponses
beforeEach(async () => {
  reponses = siteConforme()
  serveur = createServer((requete, reponse) => {
    const r = reponses[requete.url ?? '']
    if (!r) return void reponse.writeHead(404).end()
    reponse.writeHead(200, { 'Content-Type': r.type, ...r.entetes }).end(r.corps)
  })
  await new Promise((fin) => serveur.listen(0, '127.0.0.1', fin))
})
afterEach(() => serveur.close())

// Le script tourne en processus séparé et asynchrone : un `spawnSync` bloquerait la boucle d'événements du faux site.
function fumee(surcharge = {}) {
  const { port } = serveur.address()
  return new Promise((fin) => {
    const env = { PATH: process.env.PATH, BASE_URL: `http://127.0.0.1:${port}`, ESSAIS: '1', PAUSE: '0', DELAI_REQUETE: '5', ...surcharge }
    const enfant = spawn('bash', [SCRIPT], { env })
    let stdout = ''
    let stderr = ''
    enfant.stdout.on('data', (morceau) => (stdout += morceau))
    enfant.stderr.on('data', (morceau) => (stderr += morceau))
    enfant.on('close', (status) => fin({ status, stdout, stderr }))
  })
}

describe('fumee-essai.sh', () => {
  it('est verte sur un site conforme', async () => {
    const r = await fumee()
    expect(r.stdout).toContain('Fumée verte')
    expect(r.status).toBe(0)
  })

  it.each([
    ['la CSP part seulement en rapport (report-only)', () => (reponses['/'].entetes = { ...SECURITE, 'Content-Security-Policy-Report-Only': "default-src 'self'", 'Cache-Control': 'no-cache' }), 'Content-Security-Policy'],
    ['aucune CSP', () => (reponses['/'].entetes = { ...SECURITE, 'Cache-Control': 'no-cache' }), 'Content-Security-Policy'],
    ['/sw.js manque', () => (reponses['/sw.js'] = null), '/sw.js'],
    ['/sw.js sans no-cache', () => (reponses['/sw.js'].entetes = { 'Cache-Control': 'public, max-age=31536000, immutable' }), 'no-cache'],
    ['/manifest.webmanifest manque', () => (reponses['/manifest.webmanifest'] = null), '/manifest.webmanifest'],
    ['la police du préchargement manque', () => (reponses[POLICE] = null), 'woff2'],
    ['la police n’est pas immuable', () => (reponses[POLICE].entetes = { 'Cache-Control': 'no-cache' }), 'immutable'],
    ['la police n’a pas le type font/woff2', () => (reponses[POLICE].type = 'text/html'), 'font/woff2'],
    ['l’accueil n’a aucun préchargement de police', () => (reponses['/'].corps = '<html></html>'), 'préchargement'],
    ['une adresse inconnue sous /assets/ retombe sur la page (Safari la lirait comme un module)', () => (reponses['/assets/inexistant-fumee-00000000.js'] = { type: 'text/html', corps: '<html></html>', entetes: { 'Cache-Control': 'no-cache' } }), 'statut 200 au lieu de 404'],
    ['la CSP n’a plus object-src', () => (reponses['/'].entetes = { ...SECURITE, 'Content-Security-Policy': "default-src 'self'; script-src 'self'", 'Cache-Control': 'no-cache' }), "object-src 'none'"],
    ['la CSP est vidée', () => (reponses['/'].entetes = { ...SECURITE, 'Content-Security-Policy': "default-src *", 'Cache-Control': 'no-cache' }), "script-src 'self'"],
    ['le micro n’est pas ouvert à l’appli', () => (reponses['/'].entetes = { ...SECURITE, ...CSP, 'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=()', 'Cache-Control': 'no-cache' }), 'Permissions-Policy'],
    ['la localisation est ouverte en plus du micro', () => (reponses['/'].entetes = { ...SECURITE, ...CSP, 'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(self), payment=()', 'Cache-Control': 'no-cache' }), 'Permissions-Policy'],
    ['Permissions-Policy manque', () => (reponses['/'].entetes = { ...CSP, ...Object.fromEntries(Object.entries(SECURITE).filter(([nom]) => nom !== 'Permissions-Policy')), 'Cache-Control': 'no-cache' }), 'Permissions-Policy'],
    ['l’API ne répond pas', () => (reponses['/api/healthz'] = null), '/api/healthz'],
    ['l’accueil est immuable (un HTML immuable ne se mettrait plus jamais à jour)', () => (reponses['/'].entetes = { ...SECURITE, ...CSP, 'Cache-Control': 'public, max-age=31536000, immutable' }), 'no-cache'],
  ])('est rouge quand %s', async (_nom, change, extrait) => {
    change()
    const r = await fumee()
    expect(r.status).toBe(1)
    expect(r.stdout + r.stderr).toContain(extrait)
  })

  describe('la prod (ENVIRONNEMENT=prod)', () => {
    const avecPreload = () => (reponses['/'].entetes['Strict-Transport-Security'] = 'max-age=63072000; includeSubDomains; preload')

    it('est verte quand HSTS porte preload', async () => {
      avecPreload()
      const r = await fumee({ ENVIRONNEMENT: 'prod' })
      expect(r.stdout).toContain('Fumée verte')
      expect(r.status).toBe(0)
    })

    it('est rouge quand HSTS n’a pas preload (le relais ne se croit pas en prod)', async () => {
      const r = await fumee({ ENVIRONNEMENT: 'prod' })
      expect(r.status).toBe(1)
      expect(r.stdout).toContain('sans preload')
    })

    it('laisse l’essai rouge sur preload (il ne vaut que pour la prod)', async () => {
      avecPreload()
      const r = await fumee()
      expect(r.status).toBe(1)
      expect(r.stdout).toContain("preload sur l'essai")
    })

    it('refuse un environnement inconnu sans rien appeler', async () => {
      const r = await fumee({ ENVIRONNEMENT: 'production' })
      expect(r.status).toBe(2)
      expect(r.stderr).toContain('ENVIRONNEMENT')
      expect(r.stdout).not.toContain('Essai')
    })
  })
})
