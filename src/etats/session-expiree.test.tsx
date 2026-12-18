import { QueryClient } from '@tanstack/react-query'
import { createMemoryHistory } from '@tanstack/react-router'
import { delay, http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { creeEmetteur, type Emetteur } from '../api/evenements'
import { moiOptions } from '../api/ressources/moi'
import { routesProtegees } from '../api/routes-protegees'
import { creeRouteur } from '../router'
import { suitLaSession } from './session-expiree'
import { oublieLaSession, sessionVueIci } from './session-vue'

// Le routeur réel, l'arbre de routes réel : seul le réseau est simulé, et la dernière série passe par le client réel.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  serveur.resetHandlers()
  oublieLaSession()
})
afterAll(() => serveur.close())

const MOI = {
  id: 'p1',
  email: 'lea@exemple.fr',
  display_name: 'Léa',
  household: { id: 'f1', name: 'Foyer de Sam et Léa' },
  role: 'member' as const,
  left_household_at: null,
  left_reason: null,
  other_member_first_name: null,
  scheduled_deletion_at: null,
}

const reussit = (emetteur: Emetteur, methode: string, chemin: string, statut = 200) =>
  emetteur.emet('requete:fin', { id: `${methode} ${chemin}`, methode, chemin, issue: 'reponse', statut })

/** Un routeur chargé sur `adresse`, avec ou sans une session déjà vue (une route protégée a répondu avec succès dans cette page). */
async function monte(adresse: string, { avecSession = true }: { avecSession?: boolean } = {}) {
  const queryClient = new QueryClient()
  queryClient.setQueryData(moiOptions.queryKey, MOI)
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [adresse] }) })
  await routeur.load()
  const emetteur = creeEmetteur()
  const arrete = suitLaSession({ queryClient, routeur, emetteur })
  if (avecSession) reussit(emetteur, 'GET', '/api/v1/me')
  const expire = (methode: string, chemin: string, code: string | null = null) => emetteur.emet('non-authentifie', { methode, chemin, code })
  return { queryClient, routeur, emetteur, arrete, expire, reussit: (methode: string, chemin: string, statut?: number) => reussit(emetteur, methode, chemin, statut) }
}

const attendLaNavigation = (routeur: Awaited<ReturnType<typeof monte>>['routeur']) =>
  vi.waitFor(() => expect(routeur.state.location.pathname).toBe('/entrer'))

describe('la session vue sur cet appareil (que la porte relit)', () => {
  it('une route protégée qui répond la retient ; une 401 sur une route protégée l’oublie, même sur « Entrer »', async () => {
    const { expire, reussit } = await monte('/entrer', { avecSession: false })
    reussit('POST', '/api/v1/sessions', 201)
    expect(sessionVueIci()).toBe(false)
    reussit('GET', '/api/v1/me')
    expect(sessionVueIci()).toBe(true)
    // Des identifiants refusés ne disent rien de la session ouverte.
    expire('POST', '/api/v1/sessions', 'code_incorrect')
    expect(sessionVueIci()).toBe(true)
    expire('GET', '/api/v1/me')
    expect(sessionVueIci()).toBe(false)
  })
})

describe('la session expirée', () => {
  it('une 401 sur une route protégée vide le cache et mène à « Entrer » avec la raison et la page à retrouver', async () => {
    const { queryClient, routeur, expire } = await monte('/?mois=11')
    queryClient.setQueryData(['autre'], { prive: 'oui' })
    expire('GET', '/api/v1/me/sessions')
    await attendLaNavigation(routeur)
    expect(routeur.state.location.search).toEqual({ raison: 'expiree', retour: '/?mois=11' })
    expect(queryClient.getQueryCache().getAll()).toEqual([])
  })

  it.each([
    ['session_fermee', 'une session fermée ailleurs : la raison `fermee`', { raison: 'fermee', retour: '/?mois=11' }],
    ['pas_de_session', 'une session échue ou inconnue : la raison `expiree`', { raison: 'expiree', retour: '/?mois=11' }],
    ['compte_supprime', 'la réponse de la suppression perdue : la raison `supprime`, et plus de page à retrouver', { raison: 'supprime' }],
  ])('`401 %s` mène à « Entrer » (%s)', async (code, _cas, recherche) => {
    const { routeur, expire } = await monte('/?mois=11')
    expire('GET', '/api/v1/me/budget', code)
    await attendLaNavigation(routeur)
    expect(routeur.state.location.search).toEqual(recherche)
  })

  describe('une fin voulue dans un autre onglet (la session que les deux partagent)', () => {
    /** La fin annoncée par l'autre onglet, arrivée ici : les messages d'un canal vont à ses écouteurs dans l'ordre de leur création. */
    async function finAnnoncee(raison: Parameters<typeof oublieLaSession>[0]) {
      const temoin = new BroadcastChannel('popote:fin-de-session')
      const recue = new Promise((recois) => (temoin.onmessage = recois))
      oublieLaSession(raison)
      await recue
      temoin.close()
    }

    it.each([
      ['fermee', '« Me déconnecter »', { raison: 'fermee', retour: '/?mois=11' }],
      ['supprime', 'la suppression du compte', { raison: 'supprime' }],
      ['retiree', 'l’empreinte de la session retirée', { raison: 'retiree', retour: '/?mois=11' }],
    ] as const)('sa `401 pas_de_session` dit la raison `%s` (%s), et non `expiree`', async (raison, _cas, recherche) => {
      const { routeur, expire, arrete } = await monte('/?mois=11')
      await finAnnoncee(raison)
      expire('GET', '/api/v1/me/budget', 'pas_de_session')
      await attendLaNavigation(routeur)
      expect(routeur.state.location.search).toEqual(recherche)
      arrete()
    })

    it('une session rouverte depuis : sa vraie expiration redit `expiree`', async () => {
      const { routeur, expire, reussit, arrete } = await monte('/?mois=11')
      await finAnnoncee('fermee')
      reussit('GET', '/api/v1/me')
      expire('GET', '/api/v1/me/budget', 'pas_de_session')
      await attendLaNavigation(routeur)
      expect(routeur.state.location.search).toEqual({ raison: 'expiree', retour: '/?mois=11' })
      arrete()
    })
  })

  it('trois 401 d’un coup ne font QU’UNE navigation', async () => {
    const { routeur, expire } = await monte('/')
    const navigue = vi.spyOn(routeur, 'navigate')
    expire('GET', '/api/v1/me')
    expire('GET', '/api/v1/me/sessions')
    expire('GET', '/api/v1/me/invitations')
    await attendLaNavigation(routeur)
    await vi.waitFor(() => expect(routeur.state.status).toBe('idle'))
    expect(navigue).toHaveBeenCalledOnce()
  })

  it.each([
    ['POST', '/api/v1/sessions', 'des identifiants refusés : l’écran du formulaire en parle'],
    ['GET', '/api/v1/healthz', 'une route sans session'],
    ['GET', '/api/v1/inconnue', 'une route que le contrat ne connaît pas'],
    ['DELETE', '/api/v1/me/sessions/', 'une route qui ressemble à une route protégée mais n’en est pas une'],
  ])('une 401 sur %s %s (%s) ne change rien', async (methode, chemin) => {
    const { queryClient, routeur, expire } = await monte('/')
    expire(methode, chemin)
    await new Promise((fin) => setTimeout(fin, 20))
    expect(routeur.state.location.pathname).toBe('/')
    expect(queryClient.getQueryData(moiOptions.queryKey)).toEqual(MOI)
  })

  it('traite chaque route protégée du contrat, sans liste écrite à la main', async () => {
    let menees = 0
    const attendues = routesProtegees
    for (const operation of attendues) {
      const [methode, ...reste] = operation.split(' ')
      const { routeur, expire, arrete } = await monte('/')
      expire(methode!, reste.join(' '))
      await attendLaNavigation(routeur)
      menees++
      arrete()
    }
    expect(menees).toBe(attendues.length)
  })

  it('personne n’était connecté dans cette page (aucune route protégée n’a répondu) : pas de « session expirée »', async () => {
    const { routeur, expire } = await monte('/', { avecSession: false })
    const navigue = vi.spyOn(routeur, 'navigate')
    expire('GET', '/api/v1/me')
    await new Promise((fin) => setTimeout(fin, 20))
    expect(navigue).not.toHaveBeenCalled()
  })

  it('une réponse d’échec (401, 500) d’une route protégée ne prouve pas une session ; un succès d’une route publique non plus', async () => {
    const { routeur, expire, reussit } = await monte('/', { avecSession: false })
    reussit('GET', '/api/v1/me', 401)
    reussit('GET', '/api/v1/me', 500)
    reussit('POST', '/api/v1/sessions', 201)
    const navigue = vi.spyOn(routeur, 'navigate')
    expire('GET', '/api/v1/me')
    await new Promise((fin) => setTimeout(fin, 20))
    expect(navigue).not.toHaveBeenCalled()
  })

  it('la session est reconnue même si `moi` a été collecté du cache (il l’est 5 minutes après sa lecture)', async () => {
    const { queryClient, routeur, expire } = await monte('/')
    queryClient.removeQueries({ queryKey: moiOptions.queryKey })
    expire('GET', '/api/v1/me/sessions')
    await attendLaNavigation(routeur)
    expect(routeur.state.location.search).toMatchObject({ raison: 'expiree' })
  })

  it('déjà sur « Entrer » : ne navigue pas de nouveau', async () => {
    const { routeur, expire } = await monte('/entrer')
    const navigue = vi.spyOn(routeur, 'navigate')
    expire('GET', '/api/v1/me/sessions')
    await new Promise((fin) => setTimeout(fin, 20))
    expect(navigue).not.toHaveBeenCalled()
  })

  it('sur un écran d’« Entrer » (le code, la clé) : ne navigue pas non plus', () => {
    const emetteur = creeEmetteur()
    const navigate = vi.fn<() => void>()
    const routeur = { latestLocation: { pathname: '/entrer/code', searchStr: '' }, navigate } as unknown as Parameters<typeof suitLaSession>[0]['routeur']
    suitLaSession({ queryClient: new QueryClient(), routeur, emetteur })
    reussit(emetteur, 'GET', '/api/v1/me')
    emetteur.emet('non-authentifie', { methode: 'GET', chemin: '/api/v1/me/sessions', code: null })
    expect(navigate).not.toHaveBeenCalled()
  })

  it('une seconde expiration, après une reconnexion, ramène de nouveau à « Entrer »', async () => {
    const { queryClient, routeur, expire, reussit } = await monte('/')
    expire('GET', '/api/v1/me')
    await attendLaNavigation(routeur)
    await vi.waitFor(() => expect(routeur.state.status).toBe('idle'))
    // Sans nouvelle réponse réussie (une reconnexion), la 401 suivante n'est plus une expiration.
    expire('GET', '/api/v1/me')
    await new Promise((fin) => setTimeout(fin, 20))
    reussit('GET', '/api/v1/me')
    queryClient.setQueryData(moiOptions.queryKey, MOI)
    await routeur.navigate({ to: '/' })
    expect(routeur.state.location.pathname).toBe('/')
    expire('GET', '/api/v1/me')
    await attendLaNavigation(routeur)
  })

  it('un retour qui n’est pas un chemin sûr est écarté : « Entrer » sans `retour`', async () => {
    const { routeur, expire } = await monte('/?x=%5C')
    expire('GET', '/api/v1/me')
    await attendLaNavigation(routeur)
    expect(routeur.state.location.search).toEqual({ raison: 'expiree' })
  })

  it('une fois arrêté, n’écoute plus', async () => {
    const { routeur, expire, arrete } = await monte('/')
    arrete()
    expire('GET', '/api/v1/me')
    await new Promise((fin) => setTimeout(fin, 20))
    expect(routeur.state.location.pathname).toBe('/')
  })
})

describe('avec le vrai client', () => {
  beforeEach(() => vi.useRealTimers())

  it('trois lectures qui reçoivent une 401 ensemble : une seule navigation, le cache est vide', async () => {
    const problemes = { 'Content-Type': 'application/problem+json' }
    for (const chemin of ['me/sessions', 'me/invitations', 'me/sessions']) {
      serveur.use(http.get(`http://localhost:3000/api/v1/${chemin}`, async () => {
        await delay(5)
        return HttpResponse.json({ title: 'x' }, { status: 401, headers: problemes })
      }))
    }
    serveur.use(http.get('http://localhost:3000/api/v1/me', () => HttpResponse.json(MOI)))
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    queryClient.setQueryData(moiOptions.queryKey, MOI)
    const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: ['/'] }) })
    await routeur.load()
    const navigue = vi.spyOn(routeur, 'navigate')
    const arrete = suitLaSession({ queryClient, routeur })
    try {
      const { client } = await import('../api/client')
      // Une vraie réponse réussie d'une route protégée : c'est elle qui dit qu'il y avait une session.
      await client.GET('/api/v1/me')
      await Promise.all([
        client.GET('/api/v1/me/sessions').catch(() => undefined),
        client.GET('/api/v1/me/invitations').catch(() => undefined),
        client.GET('/api/v1/me/sessions').catch(() => undefined),
      ])
      await attendLaNavigation(routeur)
      expect(navigue).toHaveBeenCalledOnce()
      expect(queryClient.getQueryData(moiOptions.queryKey)).toBeUndefined()
    } finally {
      arrete()
    }
  })

  it('une route à paramètre (`DELETE /me/sessions/{id}`) est reconnue par son gabarit du contrat, tel que le client l’émet', async () => {
    serveur.use(
      http.get('http://localhost:3000/api/v1/me', () => HttpResponse.json(MOI)),
      http.delete('http://localhost:3000/api/v1/me/sessions/abc', () => HttpResponse.json({ title: 'x' }, { status: 401, headers: { 'Content-Type': 'application/problem+json' } })),
    )
    const queryClient = new QueryClient()
    const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: ['/'] }) })
    await routeur.load()
    const arrete = suitLaSession({ queryClient, routeur })
    try {
      const { client } = await import('../api/client')
      await client.GET('/api/v1/me')
      await client.DELETE('/api/v1/me/sessions/{id}', { params: { path: { id: 'abc' } } }).catch(() => undefined)
      await attendLaNavigation(routeur)
      expect(routeur.state.location.search).toMatchObject({ raison: 'expiree' })
    } finally {
      arrete()
    }
  })
})
