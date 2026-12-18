import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { oublieLaSession, retiensLaSession } from '../etats/session-vue'
import { creeRouteur } from '../router'
import { entrer } from '../textes/entrer'
import { legal } from '../textes/legal'
import { legalLinks } from '../textes/legal-links'
import { navigation } from '../textes/navigation'
import { session } from '../textes/session'
import { verifieAxe } from '../test/axe'
import { budgetState } from '../test/budget'
import { navigateurAvecCles, navigateurRefuse, OPTIONS_DE_CONNEXION, OPTIONS_DE_CREATION, PREUVE, PREUVE_ENVOYEE } from '../test/navigateur-cles'
import { plain } from '../test/plain'
import { todayState } from '../test/today'
import { DUREES } from '../ui/mouvement'
import { MotionProvider } from '../ui/MotionProvider'
import { oublieLaDemande } from './demande-de-code'
import { cleConnueIci, oublieLaCle, retiensLaCle } from './empreinte'
import { DEFI_RENOUVELE_MS } from './useEntreeParEmpreinte'

// Le routeur réel, l'arbre de routes réel et le client réel : seul le réseau est simulé.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  oublieLaDemande()
  serveur.use(http.get(`${API}/me/today`, () => HttpResponse.json(todayState())))
})
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const API = 'http://localhost:3000/api/v1'
const PROBLEME = { 'Content-Type': 'application/problem+json' }
const MOI = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const DEMANDE = { code_request_id: '8f0f3a52-5b0e-4a63-9a5c-0d4b9f0f6c11', expires_in_s: 600, resend_after_s: 60, message: 'x' }

const codeAccepte = (reponse: object = DEMANDE) => http.post(`${API}/login-codes`, () => HttpResponse.json(reponse, { status: 202 }))
const refuse = (statut: number, code: string, entetes: Record<string, string> = {}) =>
  HttpResponse.json({ title: 'x', code }, { status: statut, headers: { ...PROBLEME, ...entetes } })

function monte(adresse: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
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
  return { queryClient, routeur, history, ...rendu }
}

/** Entre l'adresse de Sam à la porte et passe à l'écran du code. */
async function versLeCode(user: ReturnType<typeof userEvent.setup>, adresse = '/entrer') {
  const monde = monte(adresse)
  await user.type(await screen.findByLabelText(entrer.email), 'sam@exemple.fr')
  await user.click(screen.getByRole('button', { name: entrer.continuer }))
  await screen.findByRole('heading', { name: entrer.codeTitre })
  return monde
}

const champDuCode = () => screen.getByLabelText(entrer.codeLibelle)

describe('la porte', () => {
  it('montre la marque, l’adresse, « Continuer » et la note, sans violation axe', async () => {
    const { container } = monte('/entrer')
    expect(await screen.findByRole('heading', { name: entrer.marque, level: 1 })).toBeInTheDocument()
    expect(screen.getByLabelText(entrer.email)).toHaveAttribute('type', 'email')
    expect(screen.getByRole('button', { name: entrer.continuer })).toBeInTheDocument()
    expect(screen.getByText(entrer.sansMotDePasse)).toBeInTheDocument()
    expect(await verifieAxe(container)).toEqual([])
  })

  it('une adresse mal formée ne part pas : l’erreur est sous le champ, annoncée, et le focus y revient', async () => {
    const user = userEvent.setup()
    let appels = 0
    serveur.use(http.post(`${API}/login-codes`, () => ((appels += 1), HttpResponse.json(DEMANDE, { status: 202 }))))
    monte('/entrer')
    const champ = await screen.findByLabelText(entrer.email)
    await user.type(champ, 'sam@')
    await user.click(screen.getByRole('button', { name: entrer.continuer }))
    expect(await screen.findByRole('alert')).toHaveTextContent(entrer.emailMalForme)
    expect(champ).toHaveAttribute('aria-invalid', 'true')
    expect(champ).toHaveFocus()
    expect(appels).toBe(0)
  })

  it('l’erreur disparaît dès qu’on corrige l’adresse', async () => {
    const user = userEvent.setup()
    monte('/entrer')
    const champ = await screen.findByLabelText(entrer.email)
    await user.type(champ, 'sam')
    await user.click(screen.getByRole('button', { name: entrer.continuer }))
    await screen.findByRole('alert')
    await user.type(champ, '@')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('demande le code, passe à l’écran du code, et ne met ni l’adresse ni le code dans l’adresse de la page', async () => {
    const user = userEvent.setup()
    let corps: unknown
    serveur.use(http.post(`${API}/login-codes`, async ({ request }) => ((corps = await request.json()), HttpResponse.json(DEMANDE, { status: 202 }))))
    const { routeur, history } = await versLeCode(user)
    expect(corps).toEqual({ email: 'sam@exemple.fr' })
    expect(routeur.state.location.pathname).toBe('/entrer/code')
    expect(history.location.href).not.toMatch(/sam|exemple|8f0f3a52/)
    expect(screen.getByText('sam@exemple.fr')).toBeInTheDocument()
  })

  it('garde l’adresse où retourner jusqu’à l’écran du code', async () => {
    const user = userEvent.setup()
    serveur.use(codeAccepte())
    const { routeur } = await versLeCode(user, '/entrer?retour=%2Fbudget%3Fmois%3D11')
    expect(routeur.state.location.search).toEqual({ retour: '/budget?mois=11' })
  })

  it('« Continuer » est occupé pendant l’envoi : un second appui ne redemande rien', async () => {
    const user = userEvent.setup()
    let appels = 0
    serveur.use(
      http.post(`${API}/login-codes`, async () => {
        appels += 1
        await new Promise((fin) => setTimeout(fin, 100))
        return HttpResponse.json(DEMANDE, { status: 202 })
      }),
    )
    monte('/entrer')
    await user.type(await screen.findByLabelText(entrer.email), 'sam@exemple.fr')
    const bouton = screen.getByRole('button', { name: entrer.continuer })
    await user.click(bouton)
    await user.click(bouton)
    await screen.findByRole('heading', { name: entrer.codeTitre })
    expect(appels).toBe(1)
  })

  it('« trop de demandes » : une note dit le temps qu’il reste, le champ reste juste, « Continuer » attend pour cette adresse', async () => {
    const user = userEvent.setup()
    let appels = 0
    serveur.use(http.post(`${API}/login-codes`, () => ((appels += 1), refuse(429, 'trop_de_demandes', { 'Retry-After': '900' }))))
    monte('/entrer')
    const champ = await screen.findByLabelText(entrer.email)
    await user.type(champ, 'sam@exemple.fr')
    const continuer = screen.getByRole('button', { name: entrer.continuer })
    await user.click(continuer)
    expect(await screen.findByText(entrer.tropDeDemandes('15 minutes'))).toHaveRole('status')
    expect(champ).not.toHaveAttribute('aria-invalid')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(continuer).toHaveAttribute('aria-disabled', 'true')
    expect(continuer).toHaveFocus()
    await user.click(continuer)
    expect(appels).toBe(1)
    // La pause est celle de cette adresse : une autre se demande (l'API dira si elle est en pause aussi).
    await user.type(champ, 'm')
    expect(continuer).not.toHaveAttribute('aria-disabled')
    expect(screen.getByText(entrer.sansMotDePasse)).toBeInTheDocument()
  })

  it('« trop de demandes » : la note décompte, à la minute au-dessus (jamais une attente plus courte que la vraie)', async () => {
    const user = userEvent.setup()
    serveur.use(http.post(`${API}/login-codes`, () => refuse(429, 'trop_de_demandes', { 'Retry-After': '61' })))
    monte('/entrer')
    await user.type(await screen.findByLabelText(entrer.email), 'sam@exemple.fr')
    await user.click(screen.getByRole('button', { name: entrer.continuer }))
    expect(await screen.findByText(entrer.tropDeDemandes('2 minutes'))).toHaveRole('status')
    expect(await screen.findByText(entrer.tropDeDemandes('1 minute'), {}, { timeout: 3000 })).toHaveRole('status')
  })

  it('« trop de demandes » : la pause finie, la note d’avant revient et « Continuer » redemande', async () => {
    const user = userEvent.setup()
    let appels = 0
    serveur.use(http.post(`${API}/login-codes`, () => ((appels += 1), refuse(429, 'trop_de_demandes', { 'Retry-After': '1' }))))
    monte('/entrer')
    await user.type(await screen.findByLabelText(entrer.email), 'sam@exemple.fr')
    await user.click(screen.getByRole('button', { name: entrer.continuer }))
    await screen.findByText(entrer.tropDeDemandes('1 minute'))
    await screen.findByText(entrer.sansMotDePasse, {}, { timeout: 3000 })
    await user.click(screen.getByRole('button', { name: entrer.continuer }))
    expect(appels).toBe(2)
  })

  it('un 422 dit que l’adresse est mal formée ; une panne dit la phrase commune, jamais celle du serveur', async () => {
    const user = userEvent.setup()
    serveur.use(http.post(`${API}/login-codes`, () => refuse(422, 'validation')))
    const { unmount } = monte('/entrer')
    await user.type(await screen.findByLabelText(entrer.email), 'sam@exemple.fr')
    await user.click(screen.getByRole('button', { name: entrer.continuer }))
    expect(await screen.findByRole('alert')).toHaveTextContent(entrer.emailMalForme)
    unmount()
    serveur.use(http.post(`${API}/login-codes`, () => HttpResponse.json({ title: 'secret-serveur', code: 'erreur_interne' }, { status: 500, headers: PROBLEME })))
    monte('/entrer')
    await user.type(await screen.findByLabelText(entrer.email), 'sam@exemple.fr')
    await user.click(screen.getByRole('button', { name: entrer.continuer }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Popote a un souci de son côté.')
    expect(document.body).not.toHaveTextContent('secret-serveur')
  })

  it('se remplit et s’envoie au clavier seul', async () => {
    const user = userEvent.setup()
    serveur.use(codeAccepte())
    monte('/entrer')
    await screen.findByLabelText(entrer.email)
    await user.tab()
    expect(screen.getByRole('link', { name: 'Aller au contenu' })).toHaveFocus()
    await user.tab()
    expect(screen.getByLabelText(entrer.email)).toHaveFocus()
    await user.keyboard('sam@exemple.fr{Enter}')
    expect(await screen.findByRole('heading', { name: entrer.codeTitre })).toBeInTheDocument()
  })

  it('mène à la confidentialité et aux conditions, avant toute connexion', async () => {
    const user = userEvent.setup()
    const { routeur } = monte('/entrer')
    const privacy = await screen.findByRole('link', { name: legalLinks.privacy })
    // Ils arrivent avec l'écran : un texte affiché avant le titre ferait de celui-ci un LCP tardif (docs/performance.md).
    expect(privacy.closest('[data-entree]')).not.toBeNull()
    await user.click(privacy)
    expect(await screen.findByRole('heading', { name: legal.privacy.title, level: 1 })).toBeInTheDocument()
    expect(routeur.state.location.pathname).toBe('/confidentialite')
    routeur.history.back()
    expect(await screen.findByLabelText(entrer.email)).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: legalLinks.terms }))
    expect(await screen.findByRole('heading', { name: legal.terms.title, level: 1 })).toBeInTheDocument()
  })
})

describe('la session expirée à la porte', () => {
  it('dit la phrase commune dans la seule région de l’écran, et retire la raison de l’adresse', async () => {
    const { history } = monte('/entrer?raison=expiree&retour=%2Fbudget')
    expect(await screen.findByText(/Ta session a expiré/, { selector: 'output' })).toBeInTheDocument()
    await waitFor(() => expect(history.location.search).toBe('?retour=%2Fbudget'))
    expect(screen.getByText(/Ta session a expiré/, { selector: 'output' })).toBeInTheDocument()
    // La coque porte la région du bandeau du réseau (vide) : on compte celles du contenu.
    expect(within(screen.getByRole('main')).getAllByRole('status')).toHaveLength(1)
  })
})

// L'empreinte (E3), avec le navigateur simulé de `src/test/navigateur-cles.ts`.

/** Le remplissage reste en attente comme dans un navigateur : `choisit()` y prend la clé, l'abandon de la page le rejette. */
function remplissageEnAttente(get: ReturnType<typeof navigateurAvecCles>['get']) {
  const attente = { choisit: (_preuve: unknown) => {}, signal: undefined as AbortSignal | undefined }
  get.mockImplementation((demande) => {
    if (demande.mediation !== 'conditional') return Promise.resolve(PREUVE)
    attente.signal = demande.signal ?? undefined
    return new Promise((choisit, rejette) => {
      attente.choisit = choisit
      demande.signal?.addEventListener('abort', () => rejette(new DOMException('', 'AbortError')))
    })
  })
  return attente
}

const defiDeConnexion = (corps: object = { options: OPTIONS_DE_CONNEXION }) => http.post(`${API}/passkey-challenges`, () => HttpResponse.json(corps, { status: 201 }))
const sessionParCle = (vu: { corps?: unknown } = {}) =>
  http.post(`${API}/sessions`, async ({ request }) => ((vu.corps = await request.json()), HttpResponse.json({ id: 's1' }, { status: 201 })))

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'credentials')
  oublieLaCle()
})

describe('l’empreinte à la porte', () => {
  it('sans remplissage : un lien « Entrer avec mon empreinte » demande la clé, ouvre la session, vide le cache et va à l’adresse demandée', async () => {
    const user = userEvent.setup()
    const { get } = navigateurAvecCles()
    const vu: { corps?: unknown } = {}
    serveur.use(defiDeConnexion(), sessionParCle(vu), http.get(`${API}/me`, () => HttpResponse.json(MOI)))
    const { queryClient, routeur } = monte('/entrer?retour=%2F%3Fmois%3D11')
    expect(await screen.findByLabelText(entrer.email)).toHaveAttribute('autocomplete', 'email')
    queryClient.setQueryData(['lecture-de-la-personne-d-avant'], { prive: 'oui' })
    await user.click(screen.getByRole('button', { name: entrer.entrerAvecEmpreinte }))
    await waitFor(() => expect(routeur.state.location.href).toBe('/?mois=11'))
    expect(get).toHaveBeenCalledOnce()
    expect(get.mock.calls[0]?.[0].mediation).toBeUndefined()
    expect(vu.corps).toEqual({ method: 'passkey', credential: PREUVE_ENVOYEE })
    expect(queryClient.getQueryData(['lecture-de-la-personne-d-avant'])).toBeUndefined()
    expect(cleConnueIci()).toBe(true)
  })

  it('annulée ou refusée par le navigateur : la marmite dit « Pas grave », sans alerte, et un nouvel essai le redit', async () => {
    const user = userEvent.setup()
    const { get } = navigateurAvecCles()
    let sessions = 0
    serveur.use(defiDeConnexion(), http.post(`${API}/sessions`, () => ((sessions += 1), HttpResponse.json({ id: 's1' }, { status: 201 }))))
    get.mockImplementation(() => navigateurRefuse('NotAllowedError'))
    monte('/entrer')
    const lien = await screen.findByRole('button', { name: entrer.entrerAvecEmpreinte })
    await user.click(lien)
    const voix = await screen.findByText(entrer.empreintePasGrave, { selector: 'output' })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(sessions).toBe(0)
    let annule = () => {}
    get.mockImplementation(() => new Promise((_choisit, rejette) => (annule = () => rejette(new DOMException('', 'NotAllowedError')))))
    await user.click(lien)
    // Vidée pendant l'essai : le même refus redevient un changement, donc une annonce.
    await waitFor(() => expect(voix).toBeEmptyDOMElement())
    act(() => annule())
    await waitFor(() => expect(voix).toHaveTextContent(entrer.empreintePasGrave))
  })

  it('une clé que l’API ne connaît plus (401) : « Pas grave », et l’appareil n’est plus tenu pour connu', async () => {
    const user = userEvent.setup()
    navigateurAvecCles()
    retiensLaCle()
    serveur.use(defiDeConnexion(), http.post(`${API}/sessions`, () => refuse(401, 'cle_refusee')))
    monte('/entrer')
    await user.click(await screen.findByRole('button', { name: entrer.entrerAvecEmpreinte }))
    expect(await screen.findByText(entrer.empreintePasGrave, { selector: 'output' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(cleConnueIci()).toBe(false)
  })

  it.each([
    ['une adresse qui n’admet pas les clés (403)', () => refuse(403, 'cle_origine_non_admise'), 'Popote ne joint pas le réseau'],
    ['trop de demandes (429)', () => refuse(429, 'trop_de_demandes', { 'Retry-After': '900' }), entrer.tropDeDemandes('15 minutes')],
    ['une panne (503)', () => new HttpResponse(null, { status: 503 }), 'Popote'],
  ])('%s : une alerte, jamais la bulle', async (_cas, reponse, phrase) => {
    const user = userEvent.setup()
    const { get } = navigateurAvecCles()
    serveur.use(http.post(`${API}/passkey-challenges`, reponse))
    monte('/entrer')
    await user.click(await screen.findByRole('button', { name: entrer.entrerAvecEmpreinte }))
    expect(await screen.findByRole('alert')).toHaveTextContent(phrase)
    expect(screen.queryByText(entrer.empreintePasGrave)).toBeNull()
    expect(get).not.toHaveBeenCalled()
  })

  it('un double appui ne lance qu’une demande', async () => {
    const user = userEvent.setup()
    navigateurAvecCles()
    let defis = 0
    serveur.use(
      http.post(`${API}/passkey-challenges`, async () => {
        defis += 1
        await new Promise((fin) => setTimeout(fin, 50))
        return HttpResponse.json({ options: OPTIONS_DE_CONNEXION }, { status: 201 })
      }),
      sessionParCle(),
      http.get(`${API}/me`, () => HttpResponse.json(MOI)),
    )
    const { routeur } = monte('/entrer')
    await user.dblClick(await screen.findByRole('button', { name: entrer.entrerAvecEmpreinte }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/'))
    expect(defis).toBe(1)
  })

  it('avec le remplissage : le champ propose les clés de l’appareil, sans lien ; en choisir une fait entrer', async () => {
    const { get } = navigateurAvecCles({ remplissage: true })
    const attente = remplissageEnAttente(get)
    const vu: { corps?: unknown } = {}
    serveur.use(defiDeConnexion(), sessionParCle(vu), http.get(`${API}/me`, () => HttpResponse.json(MOI)))
    const { routeur } = monte('/entrer')
    expect(await screen.findByLabelText(entrer.email)).toHaveAttribute('autocomplete', 'email webauthn')
    expect(screen.queryByRole('button', { name: entrer.entrerAvecEmpreinte })).toBeNull()
    await waitFor(() => expect(get).toHaveBeenCalledOnce())
    expect(get.mock.calls[0]?.[0].mediation).toBe('conditional')
    act(() => attente.choisit(PREUVE))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/'))
    expect(vu.corps).toEqual({ method: 'passkey', credential: PREUVE_ENVOYEE })
  })

  it('avec le remplissage : quitter la porte pour le code l’abandonne', async () => {
    const user = userEvent.setup()
    const { get } = navigateurAvecCles({ remplissage: true })
    const attente = remplissageEnAttente(get)
    serveur.use(defiDeConnexion(), codeAccepte())
    monte('/entrer')
    await waitFor(() => expect(attente.signal).toBeDefined())
    await user.type(screen.getByLabelText(entrer.email), 'sam@exemple.fr')
    await user.click(screen.getByRole('button', { name: entrer.continuer }))
    await screen.findByRole('heading', { name: entrer.codeTitre })
    expect(attente.signal?.aborted).toBe(true)
  })

  it('avec le remplissage : un défi refusé ne dit rien (la personne n’a rien demandé)', async () => {
    const { get } = navigateurAvecCles({ remplissage: true })
    let defis = 0
    serveur.use(http.post(`${API}/passkey-challenges`, () => ((defis += 1), new HttpResponse(null, { status: 503 }))))
    monte('/entrer')
    await screen.findByLabelText(entrer.email)
    await waitFor(() => expect(defis).toBeGreaterThan(0))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText(entrer.empreintePasGrave)).toBeNull()
    expect(get).not.toHaveBeenCalled()
  })

  it('avec le remplissage : le défi (10 minutes) est renouvelé avant de périmer, la demande en attente repart avec le neuf', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { get } = navigateurAvecCles({ remplissage: true })
    const attente = remplissageEnAttente(get)
    let defis = 0
    serveur.use(http.post(`${API}/passkey-challenges`, () => ((defis += 1), HttpResponse.json({ options: OPTIONS_DE_CONNEXION }, { status: 201 }))))
    monte('/entrer')
    await waitFor(() => expect(get).toHaveBeenCalledOnce())
    const premiere = attente.signal
    act(() => vi.advanceTimersByTime(DEFI_RENOUVELE_MS))
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2))
    expect(premiere?.aborted).toBe(true)
    expect(defis).toBe(2)
  })

  it('avec le remplissage : la porte retrouvée après une longue absence (appareil en veille, minuteurs arrêtés) renouvelle le défi, pas avant', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date'] })
    const { get } = navigateurAvecCles({ remplissage: true })
    remplissageEnAttente(get)
    serveur.use(defiDeConnexion())
    monte('/entrer')
    await waitFor(() => expect(get).toHaveBeenCalledOnce())
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    await new Promise((fin) => setTimeout(fin, 100))
    expect(get).toHaveBeenCalledOnce()
    vi.setSystemTime(Date.now() + DEFI_RENOUVELE_MS)
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2))
  })

  it('quitter la porte pendant que le navigateur demande la clé (bouton) : la demande est arrêtée', async () => {
    const user = userEvent.setup()
    const { get } = navigateurAvecCles()
    let signal: AbortSignal | undefined
    get.mockImplementation((demande) => ((signal = demande.signal ?? undefined), new Promise(() => {})))
    serveur.use(defiDeConnexion(), http.get(`${API}/me`, () => HttpResponse.json(MOI)))
    const { routeur } = monte('/entrer')
    await user.click(await screen.findByRole('button', { name: entrer.entrerAvecEmpreinte }))
    await waitFor(() => expect(get).toHaveBeenCalledOnce())
    await act(() => routeur.navigate({ to: '/' }))
    expect(signal?.aborted).toBe(true)
  })

  it('quitter la porte pendant que le défi du bouton arrive : le navigateur ne demande rien sur l’écran suivant', async () => {
    const user = userEvent.setup()
    const { get } = navigateurAvecCles()
    let rendLeDefi = () => {}
    serveur.use(
      http.post(`${API}/passkey-challenges`, () => new Promise<Response>((rend) => (rendLeDefi = () => rend(HttpResponse.json({ options: OPTIONS_DE_CONNEXION }, { status: 201 }))))),
      http.get(`${API}/me`, () => HttpResponse.json(MOI)),
    )
    const { routeur } = monte('/entrer')
    await user.click(await screen.findByRole('button', { name: entrer.entrerAvecEmpreinte }))
    await act(() => routeur.navigate({ to: '/' }))
    rendLeDefi()
    await new Promise((fin) => setTimeout(fin, 100))
    expect(get).not.toHaveBeenCalled()
  })

  it('une clé connue ici : « Content de te revoir », l’empreinte d’abord, sans affirmer qui entre, et le code en second', async () => {
    const user = userEvent.setup()
    const { get } = navigateurAvecCles({ remplissage: true })
    const attente = remplissageEnAttente(get)
    retiensLaCle()
    serveur.use(defiDeConnexion())
    const { container } = monte('/entrer')
    expect(await screen.findByRole('heading', { name: entrer.retourTitre, level: 1 })).toBeInTheDocument()
    expect(screen.getByText(plain(entrer.retourBulle))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: entrer.entrerAvecEmpreinte })).toBeInTheDocument()
    expect(screen.queryByLabelText(entrer.email)).toBeNull()
    expect(await verifieAxe(container)).toEqual([])
    // Le bouton y est déjà : le remplissage attend que le champ revienne.
    expect(get).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: entrer.recevoirUnCodeParMail }))
    expect(await screen.findByLabelText(entrer.email)).toHaveAttribute('autocomplete', 'email webauthn')
    await waitFor(() => expect(attente.signal).toBeDefined())
  })

  it('« Recevoir un code par mail » : le bouton s’en va, le focus va au champ de l’adresse', async () => {
    const user = userEvent.setup()
    navigateurAvecCles()
    retiensLaCle()
    monte('/entrer')
    const recevoir = await screen.findByRole('button', { name: entrer.recevoirUnCodeParMail })
    recevoir.focus()
    await user.keyboard('{Enter}')
    expect(await screen.findByLabelText(entrer.email)).toHaveFocus()
  })

  it('« Recevoir un code par mail » pendant que le navigateur demande la clé : la demande est arrêtée, l’adresse propose les clés au remplissage', async () => {
    const user = userEvent.setup()
    const { get } = navigateurAvecCles({ remplissage: true })
    const attente = remplissageEnAttente(get)
    let signalDuBouton: AbortSignal | undefined
    get.mockImplementationOnce((demande) => ((signalDuBouton = demande.signal ?? undefined), new Promise(() => {})))
    retiensLaCle()
    serveur.use(defiDeConnexion())
    monte('/entrer')
    await user.click(await screen.findByRole('button', { name: entrer.entrerAvecEmpreinte }))
    await waitFor(() => expect(get).toHaveBeenCalledOnce())
    await user.click(screen.getByRole('button', { name: entrer.recevoirUnCodeParMail }))
    expect(signalDuBouton?.aborted).toBe(true)
    await waitFor(() => expect(attente.signal).toBeDefined())
  })

  it('une clé connue ici mais un navigateur qui ne sait plus les clés : l’adresse seule', async () => {
    retiensLaCle()
    monte('/entrer')
    expect(await screen.findByLabelText(entrer.email)).toHaveAttribute('autocomplete', 'email')
    // Seul le passage d'une porte à l'autre porte le focus au champ : arrivé tout droit sur l'adresse, rien ne le prend.
    expect(screen.getByLabelText(entrer.email)).not.toHaveFocus()
    expect(screen.queryByRole('heading', { name: entrer.retourTitre })).toBeNull()
    expect(screen.queryByRole('button', { name: entrer.entrerAvecEmpreinte })).toBeNull()
  })

  it('« Content de te revoir » mène aussi à la confidentialité et aux conditions', async () => {
    navigateurAvecCles()
    retiensLaCle()
    monte('/entrer')
    expect(await screen.findByRole('heading', { name: entrer.retourTitre, level: 1 })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: legalLinks.privacy })).toHaveAttribute('href', '/confidentialite')
    expect(screen.getByRole('link', { name: legalLinks.terms })).toHaveAttribute('href', '/conditions')
    expect(screen.getByRole('link', { name: legalLinks.terms }).closest('[data-entree]')).not.toBeNull()
  })
})

describe('le code', () => {
  it('sans demande en mémoire (page rechargée), renvoie à la porte', async () => {
    const { routeur } = monte('/entrer/code?retour=%2Fbudget')
    await screen.findByRole('heading', { name: entrer.marque, level: 1 })
    expect(routeur.state.location.pathname).toBe('/entrer')
    expect(routeur.state.location.search).toEqual({ retour: '/budget' })
  })

  it('montre le titre, l’adresse, six cases, la durée et « Recevoir un nouveau code », sans violation axe', async () => {
    const user = userEvent.setup()
    serveur.use(codeAccepte())
    const { container } = await versLeCode(user)
    expect(screen.getByText(entrer.codeDuree)).toBeInTheDocument()
    expect(champDuCode()).toHaveAttribute('autocomplete', 'one-time-code')
    expect(screen.getByRole('link', { name: entrer.codeRetour })).toHaveAttribute('href', '/entrer')
    expect(await verifieAxe(container)).toEqual([])
  })

  it('à six chiffres, l’envoi part seul avec la demande, l’adresse et le code ; juste : « C’est le bon ! », cache vidé, puis l’accueil', async () => {
    const user = userEvent.setup()
    let corps: unknown
    serveur.use(
      codeAccepte(),
      http.post(`${API}/sessions`, async ({ request }) => ((corps = await request.json()), HttpResponse.json({ id: 's1' }, { status: 201 }))),
      http.get(`${API}/me`, () => HttpResponse.json(MOI)),
    )
    const { queryClient, routeur } = await versLeCode(user)
    queryClient.setQueryData(['lecture-de-la-personne-d-avant'], { prive: 'oui' })
    await user.type(champDuCode(), '482913')
    expect(await screen.findByText(plain(entrer.codeJuste))).toBeInTheDocument()
    expect(corps).toEqual({ method: 'email_code', email: 'sam@exemple.fr', code_request_id: DEMANDE.code_request_id, code: '482913' })
    expect(queryClient.getQueryData(['lecture-de-la-personne-d-avant'])).toBeUndefined()
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/'), { timeout: 3000 })
  })

  it('un code collé part aussi, et l’écran retourne à l’adresse demandée', async () => {
    const user = userEvent.setup()
    serveur.use(
      codeAccepte(),
      http.post(`${API}/sessions`, () => HttpResponse.json({ id: 's1' }, { status: 201 })),
      http.get(`${API}/me`, () => HttpResponse.json(MOI)),
    )
    const { routeur } = await versLeCode(user, '/entrer?retour=%2F%3Fmois%3D11')
    await user.click(champDuCode())
    await user.paste('482 913')
    expect(await screen.findByText(plain(entrer.codeJuste))).toBeInTheDocument()
    await waitFor(() => expect(routeur.state.location.href).toBe('/?mois=11'), { timeout: 3000 })
  })

  it.each([
    ['sans `retour`', '/entrer'],
    ['avec `retour=/`', '/entrer?retour=%2F'],
    ['avec l’ancien `retour=/accueil`', '/entrer?retour=%2Faccueil'],
    ['en suivant un ancien lien « /accueil »', '/accueil'],
  ])('%s, l’URL finale après connexion est l’accueil « / »', async (_cas, adresse) => {
    const user = userEvent.setup()
    let connecte = false
    serveur.use(
      codeAccepte(),
      http.post(`${API}/sessions`, () => ((connecte = true), HttpResponse.json({ id: 's1' }, { status: 201 }))),
      http.get(`${API}/me`, () => (connecte ? HttpResponse.json(MOI) : HttpResponse.json({ title: 'x' }, { status: 401, headers: PROBLEME }))),
    )
    const { routeur } = await versLeCode(user, adresse)
    await user.type(champDuCode(), '482913')
    expect(await screen.findByRole('heading', { name: 'Aujourd’hui', level: 1 }, { timeout: 3000 })).toBeInTheDocument()
    expect(routeur.state.location.href).toBe('/')
  })

  it('refusé (401) : un seul état, les cases se vident, le texte est celui de la spec, le bouton jaune renvoie un code, aucun compteur', async () => {
    const user = userEvent.setup()
    serveur.use(codeAccepte(), http.post(`${API}/sessions`, () => refuse(401, 'code_incorrect')))
    await versLeCode(user)
    await user.type(champDuCode(), '135790')
    expect(await screen.findByText(entrer.codeRefuse)).toBeInTheDocument()
    expect(champDuCode()).toHaveValue('')
    expect(champDuCode()).toHaveAttribute('aria-invalid', 'true')
    expect(champDuCode()).toHaveFocus()
    expect(screen.getByRole('button', { name: new RegExp(`^(${entrer.nouveauCode}|Nouveau code dans \\d+ s)$`) })).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(/essai|tentative|reste/i)
    // Corriger efface l'erreur : un code qu'on retape n'est plus faux.
    serveur.use(http.post(`${API}/sessions`, () => HttpResponse.json({ id: 's1' }, { status: 201 })), http.get(`${API}/me`, () => HttpResponse.json(MOI)))
    await user.type(champDuCode(), '1')
    expect(screen.queryByText(entrer.codeRefuse)).toBeNull()
  })

  it('« Recevoir un nouveau code » est en pause tant que `resend_after_s` court : il garde le focus et n’envoie rien', async () => {
    const user = userEvent.setup()
    let demandes = 0
    serveur.use(http.post(`${API}/login-codes`, () => ((demandes += 1), HttpResponse.json(DEMANDE, { status: 202 }))))
    await versLeCode(user)
    const lien = screen.getByRole('button', { name: /Nouveau code dans \d+ s/ })
    expect(lien).toHaveAttribute('aria-disabled', 'true')
    await user.click(lien)
    expect(demandes).toBe(1)
  })

  it('un nouveau code : le mail repart, la note le dit, les cases se vident', async () => {
    const user = userEvent.setup()
    let demandes = 0
    serveur.use(http.post(`${API}/login-codes`, () => ((demandes += 1), HttpResponse.json({ ...DEMANDE, code_request_id: `id-${demandes}`, resend_after_s: 0 }, { status: 202 }))))
    await versLeCode(user)
    await user.type(champDuCode(), '123')
    await user.click(await screen.findByRole('button', { name: entrer.nouveauCode }))
    expect(await screen.findByText(entrer.nouveauCodeParti)).toBeInTheDocument()
    expect(demandes).toBe(2)
    expect(champDuCode()).toHaveValue('')
  })

  it('pause (429) : la note dit la durée, le décompte est une pastille, plus de bouton de renvoi, le champ ne reçoit plus rien', async () => {
    const user = userEvent.setup()
    serveur.use(codeAccepte(), http.post(`${API}/sessions`, () => refuse(429, 'trop_de_demandes', { 'Retry-After': '900' })))
    await versLeCode(user)
    await user.type(champDuCode(), '482913')
    expect(await screen.findByText(entrer.pause('15 minutes'))).toBeInTheDocument()
    expect(screen.getByText(/Nouveau code possible dans 1[45]:\d\d/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /nouveau code/i })).toBeNull()
    expect(champDuCode()).toHaveAttribute('readonly')
  })

  it('pause d’un nouveau code (429) : le code déjà reçu fait encore entrer ; le focus va aux cases, qui disent la pause à la minute', async () => {
    const user = userEvent.setup()
    let demandes = 0
    serveur.use(
      http.post(`${API}/login-codes`, () =>
        (demandes += 1) === 1 ? HttpResponse.json({ ...DEMANDE, resend_after_s: 0 }, { status: 202 }) : refuse(429, 'trop_de_demandes', { 'Retry-After': '665' }),
      ),
      http.post(`${API}/sessions`, () => HttpResponse.json({ id: 's1' }, { status: 201 })),
      http.get(`${API}/me`, () => HttpResponse.json(MOI)),
    )
    const { routeur } = await versLeCode(user)
    ;(await screen.findByRole('button', { name: entrer.nouveauCode })).focus()
    await user.keyboard('{Enter}')
    expect(await screen.findByText(entrer.pause('12 minutes'))).toBeInTheDocument()
    expect(champDuCode()).toHaveFocus()
    expect(champDuCode()).toHaveAccessibleDescription(entrer.pause('12 minutes'))
    expect(champDuCode()).not.toHaveAttribute('readonly')
    await user.type(champDuCode(), '482913')
    expect(await screen.findByText(plain(entrer.codeJuste))).toBeInTheDocument()
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/'), { timeout: 3000 })
  })

  it('la pause d’un nouveau code finie : le renvoi revient, et les chiffres déjà tapés restent', async () => {
    const user = userEvent.setup()
    let demandes = 0
    serveur.use(
      http.post(`${API}/login-codes`, () =>
        (demandes += 1) === 1 ? HttpResponse.json({ ...DEMANDE, resend_after_s: 0 }, { status: 202 }) : refuse(429, 'trop_de_demandes', { 'Retry-After': '1' }),
      ),
    )
    await versLeCode(user)
    await user.type(champDuCode(), '48')
    await user.click(await screen.findByRole('button', { name: entrer.nouveauCode }))
    await screen.findByText(entrer.pause('1 minute'))
    expect(await screen.findByRole('button', { name: entrer.nouveauCode }, { timeout: 3000 })).toBeInTheDocument()
    expect(champDuCode()).toHaveValue('48')
  })

  it('une panne (503) dit la phrase commune dans une alerte, et le code reste à retaper', async () => {
    const user = userEvent.setup()
    serveur.use(codeAccepte(), http.post(`${API}/sessions`, () => new HttpResponse(null, { status: 503 })))
    await versLeCode(user)
    await user.type(champDuCode(), '482913')
    expect(await screen.findByRole('alert')).toHaveTextContent('Popote')
    expect(screen.queryByText(entrer.codeRefuse)).toBeNull()
  })

  it('un nouveau code remet le renvoi en pause (la limite de l’API est de 3 demandes par 15 minutes)', async () => {
    const user = userEvent.setup()
    let demandes = 0
    serveur.use(http.post(`${API}/login-codes`, () => ((demandes += 1), HttpResponse.json({ ...DEMANDE, resend_after_s: demandes === 1 ? 0 : 60 }, { status: 202 }))))
    await versLeCode(user)
    await user.click(await screen.findByRole('button', { name: entrer.nouveauCode }))
    expect(await screen.findByText(entrer.nouveauCodeParti)).toBeInTheDocument()
    const lien = screen.getByRole('button', { name: /Nouveau code dans \d+ s/ })
    expect(lien).toHaveAttribute('aria-disabled', 'true')
    await user.click(lien)
    expect(demandes).toBe(2)
  })

  it('pendant « C’est le bon ! », le renvoi n’agit plus : la redirection n’est pas défaite', async () => {
    const user = userEvent.setup()
    let demandes = 0
    serveur.use(
      http.post(`${API}/login-codes`, () => ((demandes += 1), HttpResponse.json({ ...DEMANDE, resend_after_s: 0 }, { status: 202 }))),
      http.post(`${API}/sessions`, () => HttpResponse.json({ id: 's1' }, { status: 201 })),
      http.get(`${API}/me`, () => HttpResponse.json(MOI)),
    )
    const { routeur } = await versLeCode(user)
    await user.type(champDuCode(), '482913')
    await screen.findByText(plain(entrer.codeJuste))
    await user.click(screen.getByRole('button', { name: entrer.nouveauCode }))
    expect(demandes).toBe(1)
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/'), { timeout: 3000 })
  })

  it('« Retour » appuyé pendant l’envoi : la personne, une fois connectée, arrive tout de même à l’accueil', async () => {
    const user = userEvent.setup()
    serveur.use(
      codeAccepte(),
      http.post(`${API}/sessions`, async () => {
        await new Promise((fin) => setTimeout(fin, 150))
        return HttpResponse.json({ id: 's1' }, { status: 201 })
      }),
      http.get(`${API}/me`, () => HttpResponse.json(MOI)),
    )
    const { routeur } = await versLeCode(user)
    await user.type(champDuCode(), '482913')
    await user.click(screen.getByRole('link', { name: entrer.codeRetour }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/'), { timeout: 3000 })
  })

  it('« Retour » oublie la demande : /entrer/code rouvert renvoie à la porte', async () => {
    const user = userEvent.setup()
    serveur.use(codeAccepte())
    const { routeur, history } = await versLeCode(user)
    await user.click(screen.getByRole('link', { name: entrer.codeRetour }))
    await screen.findByRole('heading', { name: entrer.marque, level: 1 })
    await act(async () => history.push('/entrer/code'))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/entrer'))
    expect(screen.queryByText('sam@exemple.fr')).toBeNull()
  })

  it('coupure du réseau pendant l’envoi : si la session s’est ouverte, la personne entre ; sinon une alerte et des cases vides', async () => {
    const user = userEvent.setup()
    serveur.use(codeAccepte(), http.post(`${API}/sessions`, () => HttpResponse.error()), http.get(`${API}/me`, () => HttpResponse.json(MOI)))
    const { routeur, unmount } = await versLeCode(user)
    await user.type(champDuCode(), '482913')
    expect(await screen.findByText(plain(entrer.codeJuste))).toBeInTheDocument()
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/'), { timeout: 3000 })
    unmount()
    oublieLaDemande()
    serveur.use(http.get(`${API}/me`, () => refuse(401, 'non_authentifie')))
    await versLeCode(user)
    await user.type(champDuCode(), '482913')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(champDuCode()).toHaveValue('')
  })

  it('la pause finie, les cases se vident et reprennent le focus : un code tapé de nouveau repart', async () => {
    const user = userEvent.setup()
    const essais: unknown[] = []
    serveur.use(
      codeAccepte(),
      http.post(`${API}/sessions`, async ({ request }) => {
        essais.push(await request.json())
        return refuse(429, 'trop_de_demandes', { 'Retry-After': '1' })
      }),
    )
    await versLeCode(user)
    await user.type(champDuCode(), '482913')
    await screen.findByText(entrer.pause('1 minute'))
    await waitFor(() => expect(champDuCode()).not.toHaveAttribute('readonly'), { timeout: 3000 })
    expect(champDuCode()).toHaveValue('')
    expect(champDuCode()).toHaveFocus()
    await user.type(champDuCode(), '135790')
    await waitFor(() => expect(essais).toHaveLength(2))
  })

  it('un collage pendant la pause ne change rien', async () => {
    const user = userEvent.setup()
    serveur.use(codeAccepte(), http.post(`${API}/sessions`, () => refuse(429, 'trop_de_demandes', { 'Retry-After': '900' })))
    await versLeCode(user)
    await user.type(champDuCode(), '482913')
    await screen.findByText(entrer.pause('15 minutes'))
    await user.click(champDuCode())
    await user.paste('135790')
    expect(champDuCode()).toHaveValue('482913')
  })

  it('le retour mène à la porte', async () => {
    const user = userEvent.setup()
    serveur.use(codeAccepte())
    const { routeur } = await versLeCode(user)
    await user.click(screen.getByRole('link', { name: entrer.codeRetour }))
    await screen.findByRole('heading', { name: entrer.marque, level: 1 })
    expect(routeur.state.location.pathname).toBe('/entrer')
  })
})

describe('l’empreinte après le code', () => {
  it('un code juste, sur un navigateur qui sait les clés : la proposition d’empreinte, puis l’adresse demandée', async () => {
    const user = userEvent.setup()
    navigateurAvecCles()
    serveur.use(codeAccepte(), http.post(`${API}/sessions`, () => HttpResponse.json({ id: 's1' }, { status: 201 })), http.get(`${API}/me`, () => HttpResponse.json(MOI)))
    const { routeur } = await versLeCode(user, '/entrer?retour=%2Fbudget')
    await user.type(champDuCode(), '482913')
    expect(await screen.findByRole('heading', { name: entrer.cleTitre.join(' '), level: 1 }, { timeout: 3000 })).toBeInTheDocument()
    expect(routeur.state.location.pathname).toBe('/entrer/cle')
    expect(routeur.state.location.search).toEqual({ retour: '/budget' })
  })

  it('en pause (429), une empreinte proposée reste une porte : « Entrer avec mon empreinte » fait entrer', async () => {
    const user = userEvent.setup()
    navigateurAvecCles()
    retiensLaCle()
    serveur.use(
      codeAccepte(),
      defiDeConnexion(),
      http.post(`${API}/sessions`, async ({ request }) => {
        const corps = (await request.json()) as { method: string }
        return corps.method === 'passkey' ? HttpResponse.json({ id: 's1' }, { status: 201 }) : refuse(429, 'trop_de_demandes', { 'Retry-After': '900' })
      }),
      http.get(`${API}/me`, () => HttpResponse.json(MOI)),
    )
    const { routeur } = monte('/entrer')
    await user.click(await screen.findByRole('button', { name: entrer.recevoirUnCodeParMail }))
    await user.type(await screen.findByLabelText(entrer.email), 'sam@exemple.fr')
    await user.click(screen.getByRole('button', { name: entrer.continuer }))
    await user.type(await screen.findByLabelText(entrer.codeLibelle), '482913')
    await screen.findByText(entrer.pause('15 minutes'))
    await user.click(screen.getByRole('button', { name: entrer.entrerAvecEmpreinte }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/'))
  })

  it('en pause, sans empreinte proposée : pas de bouton d’empreinte', async () => {
    const user = userEvent.setup()
    navigateurAvecCles()
    serveur.use(codeAccepte(), http.post(`${API}/sessions`, () => refuse(429, 'trop_de_demandes', { 'Retry-After': '900' })))
    await versLeCode(user)
    await user.type(champDuCode(), '482913')
    await screen.findByText(entrer.pause('15 minutes'))
    expect(screen.queryByRole('button', { name: entrer.entrerAvecEmpreinte })).toBeNull()
  })
})

describe('la porte, une session vue sur cet appareil', () => {
  beforeEach(() => {
    retiensLaSession()
    serveur.use(http.get(`${API}/me/budget`, () => HttpResponse.json(budgetState())))
  })
  afterEach(() => oublieLaSession())

  it('ouverte : mène à l’adresse demandée, sans laisser la porte dans l’historique', async () => {
    serveur.use(http.get(`${API}/me`, () => HttpResponse.json(MOI)))
    const { routeur, history } = monte('/entrer?retour=%2Fbudget')
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/budget'))
    expect(screen.queryByLabelText(entrer.email)).toBeNull()
    expect(history.length).toBe(1)
  })

  it('ouverte, sans adresse demandée : l’accueil', async () => {
    serveur.use(http.get(`${API}/me`, () => HttpResponse.json(MOI)))
    const { routeur } = monte('/entrer')
    expect(await screen.findByRole('heading', { name: 'Aujourd’hui', level: 1 })).toBeInTheDocument()
    expect(routeur.state.location.href).toBe('/')
  })

  it('fermée depuis, `moi` encore en cache (« Me déconnecter » part avant de vider le cache) : la porte relit `moi` et reste', async () => {
    serveur.use(http.get(`${API}/me`, () => HttpResponse.json(MOI)))
    const { routeur } = monte('/')
    await screen.findByRole('heading', { name: 'Aujourd’hui', level: 1 })
    serveur.use(http.get(`${API}/me`, () => refuse(401, 'session_fermee')))
    await act(() => routeur.navigate({ to: '/entrer' }))
    expect(await screen.findByLabelText(entrer.email)).toBeInTheDocument()
    expect(routeur.state.location.pathname).toBe('/entrer')
  })

  it.each([
    ['fermée (401)', () => refuse(401, 'non_authentifie')],
    ['l’API en panne (503)', () => refuse(503, 'indisponible')],
    ['sans réseau', () => HttpResponse.error()],
  ])('%s : la porte, d’une seule lecture, l’adresse demandée gardée', async (_cas, reponse) => {
    let lectures = 0
    serveur.use(http.get(`${API}/me`, () => ((lectures += 1), reponse())))
    const { routeur } = monte('/entrer?retour=%2Fbudget')
    expect(await screen.findByLabelText(entrer.email)).toBeInTheDocument()
    expect(routeur.state.location.search).toEqual({ retour: '/budget' })
    expect(lectures).toBe(1)
  })
})

describe('la porte, une session ouverte dans un autre onglet', () => {
  afterEach(() => oublieLaSession())

  /** Ce que voit cet onglet quand un autre onglet de l'appareil écrit (ou efface) le drapeau de la session : l'évènement `storage`. */
  const autreOngletEcrit = (cle: string, valeur: string | null) => {
    if (valeur === null) localStorage.removeItem(cle)
    else localStorage.setItem(cle, valeur)
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: cle, newValue: valeur, storageArea: localStorage }))
    })
  }

  it('la porte, restée sur « Cet appareil a été déconnecté », la suit : elle relit `moi` et mène à l’adresse demandée', async () => {
    serveur.use(
      http.get(`${API}/me`, () => HttpResponse.json(MOI)),
      http.get(`${API}/me/budget`, () => HttpResponse.json(budgetState())),
    )
    const { routeur, history } = monte('/entrer?retour=%2Fbudget&raison=fermee')
    expect(await screen.findByText(session.fermee)).toBeInTheDocument()

    autreOngletEcrit('popote:session-vue', '1')
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/budget'))
    expect(history.length).toBe(1)
  })

  it('une session finie ailleurs, ou une autre clé du stockage : la porte reste, sans relire `moi`', async () => {
    let lectures = 0
    serveur.use(http.get(`${API}/me`, () => ((lectures += 1), HttpResponse.json(MOI))))
    const { routeur } = monte('/entrer')
    expect(await screen.findByLabelText(entrer.email)).toBeInTheDocument()

    autreOngletEcrit('popote:session-vue', null)
    autreOngletEcrit('popote:autre-chose', '1')
    await act(() => new Promise((fin) => setTimeout(fin, 50)))
    expect(routeur.state.location.pathname).toBe('/entrer')
    expect(lectures).toBe(0)
  })
})

describe('la proposition d’empreinte (/entrer/cle)', () => {
  // L’adresse demandée, `/budget`, est un vrai écran qui lit le budget en arrivant.
  beforeEach(() => serveur.use(http.get(`${API}/me/budget`, () => HttpResponse.json(budgetState()))))
  const moiConnu = () => http.get(`${API}/me`, () => HttpResponse.json(MOI))
  const defiDEnregistrement = (vu: { corps?: unknown } = {}) =>
    http.post(`${API}/me/passkey-challenges`, async ({ request }) => ((vu.corps = await request.json()), HttpResponse.json({ options: OPTIONS_DE_CREATION }, { status: 201 })))

  it('dit la promesse, propose « Activer » et « Plus tard », sans violation axe', async () => {
    navigateurAvecCles()
    serveur.use(moiConnu())
    const { container } = monte('/entrer/cle')
    expect(await screen.findByRole('heading', { name: entrer.cleTitre.join(' '), level: 1 })).toBeInTheDocument()
    expect(screen.getByText(entrer.cleTexteTelephone)).toBeInTheDocument()
    expect(screen.getByText(entrer.cleTextePc)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: entrer.activer })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: entrer.plusTard })).toBeInTheDocument()
    expect(document.title).toBe(navigation.titreCle)
    expect(await verifieAxe(container)).toEqual([])
  })

  it('« Activer » : le défi, l’empreinte, la clé enregistrée une seule fois ; « C’est activé ! », puis l’adresse demandée', async () => {
    const user = userEvent.setup()
    const { create } = navigateurAvecCles()
    const defi: { corps?: unknown } = {}
    const enregistrements: Array<{ corps: unknown; cle: string | null }> = []
    serveur.use(
      moiConnu(),
      defiDEnregistrement(defi),
      http.post(`${API}/me/passkeys`, async ({ request }) => {
        enregistrements.push({ corps: await request.json(), cle: request.headers.get('Idempotency-Key') })
        return HttpResponse.json({ id: 'k1', name: 'Clé du 12/11/2026', created_at: '2026-11-12T08:00:00Z', last_used_at: null }, { status: 201 })
      }),
    )
    const { routeur } = monte('/entrer/cle?retour=%2Fbudget')
    await user.click(await screen.findByRole('button', { name: entrer.activer }))
    expect(await screen.findByText(plain(entrer.cleActivee), { selector: 'output' })).toBeInTheDocument()
    expect(defi.corps).toEqual({ purpose: 'registration' })
    expect(create).toHaveBeenCalledOnce()
    expect(enregistrements).toHaveLength(1)
    expect(enregistrements[0]?.cle).toMatch(/^"[0-9a-f-]{36}"$/)
    expect(enregistrements[0]?.corps).toEqual({
      credential: {
        id: 'Y2xl',
        rawId: 'AQ',
        type: 'public-key',
        authenticatorAttachment: 'platform',
        clientExtensionResults: {},
        response: { attestationObject: 'Bg', clientDataJSON: 'Aw', transports: ['internal'] },
      },
    })
    expect(cleConnueIci()).toBe(true)
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/budget'), { timeout: 3000 })
  })

  it('une panne pendant l’enregistrement (503) : il repart seul, avec la même clé d’idempotence, et la clé n’est créée qu’une fois', async () => {
    const user = userEvent.setup()
    const { create } = navigateurAvecCles()
    const cles: Array<string | null> = []
    serveur.use(
      moiConnu(),
      defiDEnregistrement(),
      http.post(`${API}/me/passkeys`, ({ request }) => {
        cles.push(request.headers.get('Idempotency-Key'))
        if (cles.length === 1) return new HttpResponse(null, { status: 503 })
        return HttpResponse.json({ id: 'k1', name: 'Clé du 12/11/2026', created_at: '2026-11-12T08:00:00Z', last_used_at: null }, { status: 201 })
      }),
    )
    monte('/entrer/cle')
    await user.click(await screen.findByRole('button', { name: entrer.activer }))
    expect(await screen.findByText(plain(entrer.cleActivee), { selector: 'output' }, { timeout: 3000 })).toBeInTheDocument()
    expect(cles).toHaveLength(2)
    expect(cles[1]).toBe(cles[0])
    expect(create).toHaveBeenCalledOnce()
  })

  it('pendant l’empreinte, le bouton dit « Pose ton doigt… » et n’agit plus', async () => {
    const user = userEvent.setup()
    const { create } = navigateurAvecCles()
    create.mockImplementation(() => new Promise(() => {}))
    serveur.use(moiConnu(), defiDEnregistrement())
    monte('/entrer/cle')
    await user.click(await screen.findByRole('button', { name: entrer.activer }))
    const bouton = await screen.findByRole('button', { name: entrer.poseTonDoigt })
    expect(bouton).toHaveAttribute('aria-busy', 'true')
    await user.click(bouton)
    expect(create).toHaveBeenCalledOnce()
  })

  it.each<[string, (user: ReturnType<typeof userEvent.setup>, routeur: ReturnType<typeof creeRouteur>) => Promise<unknown>]>([
    ['« Plus tard »', (user) => user.click(screen.getByRole('button', { name: entrer.plusTard }))],
    ['quitter l’écran', (_user, routeur) => act(() => routeur.navigate({ to: '/' }))],
  ])('%s pendant que le défi arrive : le navigateur ne demande pas l’empreinte sur l’écran suivant', async (_cas, part) => {
    const user = userEvent.setup()
    const { create } = navigateurAvecCles()
    let rendLeDefi = () => {}
    serveur.use(
      moiConnu(),
      http.post(`${API}/me/passkey-challenges`, () => new Promise<Response>((rend) => (rendLeDefi = () => rend(HttpResponse.json({ options: OPTIONS_DE_CREATION }, { status: 201 }))))),
    )
    const { routeur } = monte('/entrer/cle')
    await user.click(await screen.findByRole('button', { name: entrer.activer }))
    await part(user, routeur)
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/'))
    rendLeDefi()
    await new Promise((fin) => setTimeout(fin, 100))
    expect(create).not.toHaveBeenCalled()
  })

  it('quitter l’écran pendant « C’est activé ! » : on n’y est pas ramené de force vers l’adresse demandée', async () => {
    const user = userEvent.setup()
    navigateurAvecCles()
    serveur.use(moiConnu(), defiDEnregistrement(), http.post(`${API}/me/passkeys`, () => HttpResponse.json({}, { status: 201 })))
    const { routeur } = monte('/entrer/cle?retour=%2Fbudget')
    await user.click(await screen.findByRole('button', { name: entrer.activer }))
    await screen.findByText(plain(entrer.cleActivee), { selector: 'output' })
    await act(() => routeur.navigate({ to: '/' }))
    await new Promise((fin) => setTimeout(fin, DUREES.anneau + 200))
    expect(routeur.state.location.pathname).toBe('/')
  })

  it('« Plus tard » : l’adresse demandée tout de suite, sans rien demander à l’API', async () => {
    const user = userEvent.setup()
    navigateurAvecCles()
    let defis = 0
    serveur.use(moiConnu(), http.post(`${API}/me/passkey-challenges`, () => ((defis += 1), HttpResponse.json({}, { status: 201 }))))
    const { routeur } = monte('/entrer/cle?retour=%2Fbudget')
    await user.click(await screen.findByRole('button', { name: entrer.plusTard }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/budget'))
    expect(defis).toBe(0)
    expect(cleConnueIci()).toBe(false)
  })

  it.each([
    ['annulée par la personne', 'NotAllowedError', false],
    ['déjà enregistrée sur cet appareil', 'InvalidStateError', true],
  ])('empreinte %s : on continue sans rien dire', async (_cas, nom, connue) => {
    const user = userEvent.setup()
    const { create } = navigateurAvecCles()
    create.mockImplementation(() => navigateurRefuse(nom))
    let enregistrements = 0
    serveur.use(moiConnu(), defiDEnregistrement(), http.post(`${API}/me/passkeys`, () => ((enregistrements += 1), HttpResponse.json({}, { status: 201 }))))
    const { routeur } = monte('/entrer/cle?retour=%2Fbudget')
    await user.click(await screen.findByRole('button', { name: entrer.activer }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/budget'))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(enregistrements).toBe(0)
    expect(cleConnueIci()).toBe(connue)
  })

  it.each([
    ['une preuve trop ancienne (403)', () => refuse(403, 'reauthentification_requise')],
    ['trop de clés (409)', () => refuse(409, 'trop_de_cles')],
  ])('%s : on continue sans rien dire', async (_cas, reponse) => {
    const user = userEvent.setup()
    const { create } = navigateurAvecCles()
    serveur.use(moiConnu(), http.post(`${API}/me/passkey-challenges`, reponse))
    const { routeur } = monte('/entrer/cle?retour=%2Fbudget')
    await user.click(await screen.findByRole('button', { name: entrer.activer }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/budget'))
    expect(create).not.toHaveBeenCalled()
  })

  it('une panne (503) : la phrase commune dans une alerte, et « Activer » se réessaie', async () => {
    const user = userEvent.setup()
    const { create } = navigateurAvecCles()
    let defis = 0
    serveur.use(
      moiConnu(),
      http.post(`${API}/me/passkey-challenges`, () =>
        (defis += 1) === 1 ? new HttpResponse(null, { status: 503 }) : HttpResponse.json({ options: OPTIONS_DE_CREATION }, { status: 201 }),
      ),
      http.post(`${API}/me/passkeys`, () => HttpResponse.json({}, { status: 201 })),
    )
    const { routeur } = monte('/entrer/cle?retour=%2Fbudget')
    await user.click(await screen.findByRole('button', { name: entrer.activer }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Popote')
    expect(create).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: entrer.activer }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/budget'), { timeout: 3000 })
    expect(create).toHaveBeenCalledOnce()
  })

  it('la session perdue en chemin (401) : retour à la porte, l’adresse demandée gardée', async () => {
    const user = userEvent.setup()
    navigateurAvecCles()
    serveur.use(moiConnu(), http.post(`${API}/me/passkey-challenges`, () => refuse(401, 'non_authentifie')))
    const { routeur } = monte('/entrer/cle?retour=%2Fbudget')
    await user.click(await screen.findByRole('button', { name: entrer.activer }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/entrer'))
    expect(routeur.state.location.search).toEqual({ retour: '/budget' })
  })

  it('sautée quand le navigateur ne sait pas les clés, ou qu’une clé est déjà connue ici', async () => {
    serveur.use(moiConnu())
    const { routeur, unmount } = monte('/entrer/cle?retour=%2Fbudget%3Fmois%3D11')
    await waitFor(() => expect(routeur.state.location.href).toBe('/budget?mois=11'))
    unmount()
    navigateurAvecCles()
    retiensLaCle()
    const deuxieme = monte('/entrer/cle')
    await waitFor(() => expect(deuxieme.routeur.state.location.pathname).toBe('/'))
  })

  it.each(['%2F%2Fevil.example', 'https%3A%2F%2Fevil.example', '%2F%252F%252Fevil.example'])(
    'une adresse de retour hors de Popote (%s) n’est jamais suivie : écran sauté ou « Plus tard », l’accueil',
    async (retour) => {
      serveur.use(moiConnu())
      const sautee = monte(`/entrer/cle?retour=${retour}`)
      await waitFor(() => expect(sautee.routeur.state.location.href).toBe('/'))
      sautee.unmount()
      const user = userEvent.setup()
      navigateurAvecCles()
      const { routeur } = monte(`/entrer/cle?retour=${retour}`)
      await user.click(await screen.findByRole('button', { name: entrer.plusTard }))
      await waitFor(() => expect(routeur.state.location.href).toBe('/'))
    },
  )

  it('sans session : la porte, l’adresse demandée gardée', async () => {
    navigateurAvecCles()
    serveur.use(http.get(`${API}/me`, () => refuse(401, 'non_authentifie')))
    const { routeur } = monte('/entrer/cle?retour=%2Fbudget')
    await screen.findByRole('heading', { name: entrer.marque, level: 1 })
    expect(routeur.state.location.pathname).toBe('/entrer')
    expect(routeur.state.location.search).toEqual({ retour: '/budget' })
  })
})
