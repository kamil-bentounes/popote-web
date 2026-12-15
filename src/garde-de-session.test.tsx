import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { creeQueryClient } from './api/query-client'
import { cleConnueIci, oublieLaCle, retiensLaCle } from './entrer/empreinte'
import { compte } from './textes/compte'
import { etats, problemes } from './textes/etats'
import { session } from './textes/session'
import { creeRouteur } from './router'
import { Route as RouteConnectee } from './routes/_connecte'
import { Route } from './routes/entrer'
import { verifieAxe } from './test/axe'
import { todayState } from './test/today'
import { MotionProvider } from './ui/MotionProvider'

// La garde de session, jouée sur le VRAI arbre de routes et le vrai client : seul le réseau est simulé.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => serveur.use(http.get('http://localhost:3000/api/v1/me/today', () => HttpResponse.json(todayState()))))
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const URL_MOI = 'http://localhost:3000/api/v1/me'
const MOI = { id: 'p1', email: 'lea@exemple.fr', display_name: 'Léa', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const PROBLEME = { 'Content-Type': 'application/problem+json' }

const sansSession = () => HttpResponse.json({ title: 'x' }, { status: 401, headers: PROBLEME })
const avecSession = () => HttpResponse.json(MOI)

function monte(adresse: string, queryClient: QueryClient = creeQueryClient()) {
  const history = createMemoryHistory({ initialEntries: [adresse] })
  const routeur = creeRouteur({ queryClient, history })
  const rendu = render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  return { routeur, history, ...rendu }
}

// Sans reprise, pour qu’un 503 n’attende pas : les reprises ont leurs propres tests (`query-client.test.ts`).
const sansAttente = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })

describe('la garde de session', () => {
  it('sans session, renvoie à « /entrer » en gardant la page demandée, requête comprise', async () => {
    serveur.use(http.get(URL_MOI, sansSession))
    const { routeur, history } = monte('/?mois=11')
    await screen.findByRole('heading', { name: 'Popote', level: 1 })
    expect(routeur.state.location.pathname).toBe('/entrer')
    expect(history.location.search).toBe('?retour=%2F%3Fmois%3D11')
    expect(routeur.state.location.search).toEqual({ retour: '/?mois=11' })
  })

  it('une session fermée ailleurs (`401 session_fermee`) : « /entrer » dit « Cet appareil a été déconnecté », même à la réouverture', async () => {
    serveur.use(http.get(URL_MOI, () => HttpResponse.json({ title: 'x', code: 'session_fermee' }, { status: 401, headers: PROBLEME })))
    const { routeur, history } = monte('/?mois=11')
    expect(await screen.findByText(session.fermee, { selector: 'output' })).toBeInTheDocument()
    expect(screen.queryByText(session.expiree, { selector: 'output' })).toBeNull()
    expect(routeur.state.location.pathname).toBe('/entrer')
    await waitFor(() => expect(history.location.search).toBe('?retour=%2F%3Fmois%3D11'))
  })

  it('un compte supprimé (`401 compte_supprime`, réponse de la suppression perdue) : « /entrer » le dit, sans page à retrouver, et oublie la clé connue ici', async () => {
    retiensLaCle()
    onTestFinished(oublieLaCle)
    serveur.use(http.get(URL_MOI, () => HttpResponse.json({ title: 'x', code: 'compte_supprime' }, { status: 401, headers: PROBLEME })))
    const { routeur, history } = monte('/?mois=11')
    expect(await screen.findByText('Ce compte a été supprimé.', { selector: 'output' })).toBeInTheDocument()
    expect(routeur.state.location.pathname).toBe('/entrer')
    await waitFor(() => expect(history.location.search).toBe(''))
    expect(cleConnueIci()).toBe(false)
  })

  it('une autre raison du retour garde la clé connue ici', async () => {
    retiensLaCle()
    onTestFinished(oublieLaCle)
    serveur.use(http.get(URL_MOI, () => HttpResponse.json({ title: 'x', code: 'session_fermee' }, { status: 401, headers: PROBLEME })))
    monte('/')
    await screen.findByText(session.fermee, { selector: 'output' })
    expect(cleConnueIci()).toBe(true)
  })

  it('sans session, vide le cache : rien de ce que la page d’avant avait lu ne reste pour la personne qui se connectera ensuite', async () => {
    serveur.use(http.get(URL_MOI, sansSession))
    const queryClient = creeQueryClient()
    queryClient.setQueryData(['ancienne-lecture'], { prive: 'oui' })
    monte('/', queryClient)
    await screen.findByRole('heading', { name: 'Popote', level: 1 })
    expect(queryClient.getQueryData(['ancienne-lecture'])).toBeUndefined()
  })

  it('sans session, ne garde pas le fragment (il ne part jamais au serveur et n’a rien à faire dans un retour)', async () => {
    serveur.use(http.get(URL_MOI, sansSession))
    const { history } = monte('/#ancre')
    await screen.findByRole('heading', { name: 'Popote', level: 1 })
    expect(history.location.search).toBe('?retour=%2F')
  })

  it('sans session, jette un retour qui contient une contre-barre encodée : « /entrer » sans `retour`', async () => {
    serveur.use(http.get(URL_MOI, sansSession))
    const { routeur } = monte('/?x=%5C%5Cevil')
    await screen.findByRole('heading', { name: 'Popote', level: 1 })
    expect(routeur.state.location.pathname).toBe('/entrer')
    expect(rechercheValidee(routeur)).not.toHaveProperty('retour', expect.anything())
  })

  it('avec `moi` déjà lue, ne rappelle pas l’API (la garde fait confiance au cache : voir « Constats de F5b-1 »)', async () => {
    let appels = 0
    serveur.use(
      http.get(URL_MOI, () => {
        appels += 1
        return avecSession()
      }),
    )
    const queryClient = creeQueryClient()
    // Vieille d'une heure : périmée, et pourtant rendue sans appel (`ensureQueryData` ; `fetchQuery` la relirait).
    queryClient.setQueryData(['moi'], MOI, { updatedAt: Date.now() - 3_600_000 })
    monte('/', queryClient)
    expect(await screen.findByRole('heading', { name: 'Aujourd’hui' })).toBeInTheDocument()
    expect(appels).toBe(0)
  })

  it('ne met dans le `retour` que ce que `cheminSur` accepte, avant même la validation de « /entrer »', async () => {
    serveur.use(http.get(URL_MOI, sansSession))
    const avantChargement = RouteConnectee.options.beforeLoad as (contexte: unknown) => Promise<void>
    const lance = (searchStr: string) => avantChargement({ context: { queryClient: creeQueryClient() }, location: { pathname: '/', searchStr } })
    const redirection = await lance('?x=%5C%5Cevil').catch((erreur: unknown) => erreur)
    expect(redirection).toMatchObject({ options: { to: '/entrer', search: { retour: undefined } } })
    const normale = await lance('?mois=11').catch((erreur: unknown) => erreur)
    expect(normale).toMatchObject({ options: { to: '/entrer', search: { retour: '/?mois=11' } } })
  })

  it('pendant que la garde lit la session, montre « Un instant… » après 400 ms au lieu d’une page blanche (constat de F5b-1)', async () => {
    serveur.use(
      http.get(URL_MOI, async () => {
        await delay(1200)
        return avecSession()
      }),
    )
    monte('/')
    expect(screen.queryByText(etats.chargement, { selector: 'output' })).toBeNull()
    expect(await screen.findByText(etats.chargement, { selector: 'output' }, { timeout: 2000 })).toHaveTextContent(etats.chargement)
    expect(await screen.findByRole('heading', { name: 'Aujourd’hui' }, { timeout: 4000 })).toBeInTheDocument()
  })

  it('avec une session, montre la page protégée et son titre', async () => {
    serveur.use(http.get(URL_MOI, avecSession))
    const { routeur } = monte('/')
    await screen.findByRole('heading', { name: 'Aujourd’hui' })
    expect(routeur.state.location.pathname).toBe('/')
    await waitFor(() => expect(document.title).toBe('Aujourd’hui · Popote'))
  })

  it('avec une session, montre l’écran des notifications sous son titre, une fois les lectures de son chargeur faites', async () => {
    const API = 'http://localhost:3000/api/v1'
    serveur.use(
      http.get(URL_MOI, avecSession),
      http.get(`${API}/push-config`, () => HttpResponse.json({ enabled: true, public_key: 'BA1H' })),
      http.get(`${API}/me/push-subscriptions`, () => HttpResponse.json({ items: [], next_cursor: null })),
      http.get(`${API}/me/push-settings`, () => HttpResponse.json({ items: [] })),
    )
    monte('/reglages/notifications')
    expect(await screen.findByRole('heading', { name: 'Notifications', level: 1 })).toBeInTheDocument()
    await waitFor(() => expect(document.title).toBe('Notifications · Popote'))
  })

  it('avec une session, réenregistre l’abonnement push de l’appareil quand les notifications sont accordées', async () => {
    const posted: unknown[] = []
    serveur.use(
      http.get(URL_MOI, avecSession),
      http.get('http://localhost:3000/api/v1/push-config', () => HttpResponse.json({ enabled: true, public_key: 'BA1H' })),
      http.post('http://localhost:3000/api/v1/me/push-subscriptions', async ({ request }) => {
        posted.push(await request.json())
        return HttpResponse.json({ id: '0b8f6a52-1c84-4a8e-9a43-3f7f8e0d2c11' }, { status: 201 })
      }),
    )
    const subscription = {
      options: { applicationServerKey: Uint8Array.from(atob('BA1H'), (c) => c.charCodeAt(0)).buffer },
      toJSON: () => ({ endpoint: 'https://push.exemple.fr/a', keys: { p256dh: 'BNc', auth: 'tBH' } }),
    }
    vi.stubGlobal('Notification', { permission: 'granted' })
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { getRegistration: async () => ({ pushManager: { getSubscription: async () => subscription } }) },
    })
    try {
      monte('/')
      await screen.findByRole('heading', { name: 'Aujourd’hui' })
      await waitFor(() => expect(posted).toEqual([{ endpoint: 'https://push.exemple.fr/a', keys: { p256dh: 'BNc', auth: 'tBH' } }]))
    } finally {
      vi.unstubAllGlobals()
      Reflect.deleteProperty(navigator, 'serviceWorker')
    }
  })

  it('avec une session, la page protégée n’a aucune violation axe', async () => {
    serveur.use(http.get(URL_MOI, avecSession))
    const { container } = monte('/')
    await screen.findByRole('heading', { name: 'Aujourd’hui' })
    expect(await verifieAxe(container)).toEqual([])
  })

  it('sur un 503, montre la frontière de la route sans rediriger et sans un mot du serveur', async () => {
    serveur.use(
      http.get(URL_MOI, () => HttpResponse.json({ title: 'secret-serveur', detail: 'secret-detail' }, { status: 503, headers: PROBLEME })),
    )
    const { routeur, container } = monte('/', sansAttente())
    await screen.findByRole('button', { name: 'Réessayer' })
    expect(routeur.state.location.pathname).toBe('/')
    expect(screen.getByRole('link', { name: 'Aller au contenu' })).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('secret')
    expect(await verifieAxe(container)).toEqual([])
  })

  it('sur une coupure du réseau, montre la frontière de la route sans rediriger', async () => {
    serveur.use(http.get(URL_MOI, () => HttpResponse.error()))
    const { routeur } = monte('/', sansAttente())
    await screen.findByRole('button', { name: 'Réessayer' })
    expect(routeur.state.location.pathname).toBe('/')
  })

  it('sur un 403, montre la frontière sans rediriger : seule une 401 dit « pas de session »', async () => {
    serveur.use(http.get(URL_MOI, () => HttpResponse.json({ title: 'x' }, { status: 403, headers: PROBLEME })))
    const { routeur } = monte('/', sansAttente())
    await screen.findByText(problemes.get('interdit')!.phrase)
    expect(screen.queryByRole('button', { name: etats.reessayer })).toBeNull()
    expect(routeur.state.location.pathname).toBe('/')
  })

  it('après un 503, « Réessayer » relit la session et mène à la page', async () => {
    const user = userEvent.setup()
    let appels = 0
    serveur.use(
      http.get(URL_MOI, () => {
        appels += 1
        return appels === 1 ? new HttpResponse(null, { status: 503 }) : HttpResponse.json(MOI)
      }),
    )
    const { routeur } = monte('/', sansAttente())
    await user.click(await screen.findByRole('button', { name: 'Réessayer' }))
    expect(await screen.findByRole('heading', { name: 'Aujourd’hui' })).toBeInTheDocument()
    expect(routeur.state.location.pathname).toBe('/')
  })
})

describe('la garde « sans foyer »', () => {
  const SANS_FOYER = { ...MOI, household: null }
  const sansFoyer = () => HttpResponse.json(SANS_FOYER)

  it('conduit une personne sans foyer à « /sans-foyer » depuis une route protégée, sans garder la route demandée dans l’historique', async () => {
    serveur.use(http.get(URL_MOI, sansFoyer))
    const { routeur, history } = monte('/?mois=11')
    await screen.findByRole('heading', { name: compte.tuNAsPasDeFoyer })
    expect(routeur.state.location.pathname).toBe('/sans-foyer')
    expect(history.location.pathname).toBe('/sans-foyer')
    await waitFor(() => expect(document.title).toBe('Sans foyer · Popote'))
  })

  it('la conduit aussi depuis « / »', async () => {
    serveur.use(http.get(URL_MOI, sansFoyer))
    const { routeur } = monte('/')
    await screen.findByRole('heading', { name: compte.tuNAsPasDeFoyer })
    expect(routeur.state.location.pathname).toBe('/sans-foyer')
  })

  it('la laisse sur « /sans-foyer » : pas de boucle, une seule lecture de `moi`', async () => {
    let appels = 0
    serveur.use(
      http.get(URL_MOI, () => {
        appels += 1
        return sansFoyer()
      }),
    )
    const { routeur } = monte('/sans-foyer')
    await screen.findByRole('heading', { name: compte.tuNAsPasDeFoyer })
    expect(routeur.state.location.pathname).toBe('/sans-foyer')
    expect(appels).toBe(1)
  })

  it('ne touche pas à une personne qui a un foyer', async () => {
    serveur.use(http.get(URL_MOI, avecSession))
    const { routeur } = monte('/')
    await screen.findByRole('heading', { name: 'Aujourd’hui' })
    expect(routeur.state.location.pathname).toBe('/')
  })

  it('« /sans-foyer » n’a aucune violation axe', async () => {
    serveur.use(http.get(URL_MOI, sansFoyer))
    const { container } = monte('/sans-foyer')
    await screen.findByRole('heading', { name: compte.tuNAsPasDeFoyer })
    expect(await verifieAxe(container)).toEqual([])
  })

  it.each(['/compte', '/compte/appareils', '/invitation'])('laisse ouverte « %s » : la garde ne redirige pas, et dit aux écrans qu’il n’y a pas de foyer', async (pathname) => {
    const avantChargement = RouteConnectee.options.beforeLoad as (contexte: unknown) => Promise<unknown>
    const queryClient = creeQueryClient()
    queryClient.setQueryData(['moi'], SANS_FOYER)
    await expect(avantChargement({ context: { queryClient }, location: { pathname, searchStr: '' } })).resolves.toEqual({
      inHousehold: false,
      owner: null,
      reopenedKitchen: null,
    })
  })

  it('redirige une autre route vers « /sans-foyer » par la garde seule', async () => {
    const avantChargement = RouteConnectee.options.beforeLoad as (contexte: unknown) => Promise<void>
    const queryClient = creeQueryClient()
    queryClient.setQueryData(['moi'], SANS_FOYER)
    const redirection = await avantChargement({ context: { queryClient }, location: { pathname: '/foyer', searchStr: '' } }).catch((erreur: unknown) => erreur)
    expect(redirection).toMatchObject({ options: { to: '/sans-foyer', replace: true } })
  })
})

describe('la porte d’entrée « / »', () => {
  it('est l’accueil d’une personne connectée', async () => {
    serveur.use(http.get(URL_MOI, avecSession))
    const { routeur } = monte('/')
    await screen.findByRole('heading', { name: 'Aujourd’hui' })
    expect(routeur.state.location.pathname).toBe('/')
  })

  it('mène une personne sans session à « /entrer »', async () => {
    serveur.use(http.get(URL_MOI, sansSession))
    const { routeur } = monte('/')
    await screen.findByRole('heading', { name: 'Popote', level: 1 })
    expect(routeur.state.location.pathname).toBe('/entrer')
  })
})

// Ce que la route reçoit après `validateSearch` : `location.search` garde, lui, les paramètres inconnus de l'adresse.
const rechercheValidee = (routeur: ReturnType<typeof creeRouteur>) => routeur.state.matches.at(-1)?.search

describe('« /entrer » : ce qu’elle accepte dans l’adresse', () => {
  it('est publique : elle n’appelle pas l’API', async () => {
    let appels = 0
    serveur.use(
      http.get(URL_MOI, () => {
        appels += 1
        return avecSession()
      }),
    )
    monte('/entrer')
    await screen.findByRole('heading', { name: 'Popote', level: 1 })
    expect(appels).toBe(0)
  })

  it('garde un `retour` qui est un chemin de l’appli ; `raison=expiree` est dite puis retirée de l’adresse', async () => {
    const { routeur, history } = monte('/entrer?retour=%2Fbudget%3Fmois%3D11&raison=expiree')
    await screen.findByRole('heading', { name: 'Popote', level: 1 })
    await waitFor(() => expect(history.location.search).toBe('?retour=%2Fbudget%3Fmois%3D11'))
    expect(rechercheValidee(routeur)).toEqual({ retour: '/budget?mois=11' })
    expect(screen.getByText(session.expiree, { selector: 'output' })).toBeInTheDocument()
  })

  it.each([
    ['//evil.fr', '%2F%2Fevil.fr'],
    ['https://evil.fr', 'https%3A%2F%2Fevil.fr'],
    ['/\\evil.fr', '%2F%5Cevil.fr'],
    ['javascript:alert(1)', 'javascript%3Aalert(1)'],
    ['/%2F%2Fevil.fr', '%2F%252F%252Fevil.fr'],
  ])('jette un `retour` hors de l’origine : %s', async (_valeur, encode) => {
    const { routeur } = monte(`/entrer?retour=${encode}`)
    await screen.findByRole('heading', { name: 'Popote', level: 1 })
    expect(rechercheValidee(routeur)).toEqual({})
  })

  it('dit `raison=fermee`, puis la retire de l’adresse', async () => {
    const { history } = monte('/entrer?retour=%2Fbudget&raison=fermee')
    expect(await screen.findByText(session.fermee, { selector: 'output' })).toBeInTheDocument()
    await waitFor(() => expect(history.location.search).toBe('?retour=%2Fbudget'))
  })

  it('jette une `raison` inconnue', async () => {
    const { routeur } = monte('/entrer?raison=autre&retour=%2Fbudget')
    await screen.findByRole('heading', { name: 'Popote', level: 1 })
    expect(rechercheValidee(routeur)).toEqual({ retour: '/budget' })
  })

  // Le routeur recopie dans `search` les paramètres inconnus de l'adresse : ce que `validateSearch` ne rend pas n'est pas lu.
  it('ne rend que `retour` et `raison`', () => {
    const valide = Route.options.validateSearch as (recherche: Record<string, unknown>) => unknown
    expect(valide(JSON.parse('{"x":1,"retour":"/budget","raison":"expiree","__proto__":{"y":2}}'))).toEqual({ retour: '/budget', raison: 'expiree' })
  })

  it('jette un `retour` qui n’est pas une chaîne (nombre, tableau, objet)', async () => {
    const { routeur } = monte('/entrer?retour=42')
    await screen.findByRole('heading', { name: 'Popote', level: 1 })
    expect(rechercheValidee(routeur)).toEqual({})
  })
})
