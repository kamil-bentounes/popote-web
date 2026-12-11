import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Appareil } from '../api/ressources/appareils'
import { creeRouteur } from '../router'
import { compte as textes } from '../textes/compte'
import { erreurs } from '../textes/erreurs'
import { navigation } from '../textes/navigation'
import { verifieAxe } from '../test/axe'
import { MotionProvider } from '../ui/MotionProvider'

// Le routeur réel, l'arbre de routes réel et le client réel : seul le réseau est simulé.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const API = 'http://localhost:3000/api/v1'
const PROBLEME = { 'Content-Type': 'application/problem+json' }
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam' } }
const IL_Y_A = (jours: number) => new Date(Date.now() - jours * 86_400_000).toISOString()
const ICI: Appareil = { id: 's-ici', browser: 'chrome', os: 'android', created_at: IL_Y_A(30), last_seen_at: IL_Y_A(0), opened_with: 'cle', current: true }
const PC: Appareil = { id: 's-pc', browser: 'chrome', os: 'windows', created_at: IL_Y_A(30), last_seen_at: IL_Y_A(1), opened_with: 'code', current: false }
const IPHONE: Appareil = { id: 's-iphone', browser: 'safari', os: 'ios', created_at: IL_Y_A(30), last_seen_at: IL_Y_A(12), opened_with: 'code', current: false }

const refuse = (statut: number, code: string) => HttpResponse.json({ title: 'x', code }, { status: statut, headers: PROBLEME })
const ferme = () => new HttpResponse(null, { status: 204 })

/** L'API d'un compte ; chaque essai remplace la route qu'il fait échouer. Le relevé garde l'adresse de chaque fermeture demandée. */
function apiDuCompte({ moi = SAM as object, appareils = [PC, ICI, IPHONE] } = {}) {
  const fermetures: string[] = []
  const releve = (request: Request) => {
    const { pathname, search } = new URL(request.url)
    fermetures.push(pathname + search)
  }
  serveur.use(
    http.get(`${API}/me`, () => HttpResponse.json(moi)),
    http.get(`${API}/me/sessions`, () => HttpResponse.json({ items: appareils, next_cursor: null })),
    http.delete(`${API}/me/sessions/:id`, ({ request }) => (releve(request), ferme())),
    http.delete(`${API}/me/sessions`, ({ request }) => (releve(request), ferme())),
  )
  return fermetures
}

function monte(adresse = '/compte') {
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
  return { queryClient, routeur, ...rendu }
}

const titre = () => screen.findByRole('heading', { name: textes.titre, level: 1 })
const lignes = () => within(screen.getByRole('list', { name: textes.mesAppareils })).getAllByRole('listitem')
const deconnecter = (nom: string) => screen.getByRole('button', { name: textes.deconnecterLAppareil(nom) })

describe('/compte : la personne et ses appareils', () => {
  it('montre le prénom et l’adresse, puis les appareils : celui-ci d’abord, marqué « ici » et sans bouton', async () => {
    apiDuCompte()
    const { container } = monte()
    await titre()
    await waitFor(() => expect(document.title).toBe(navigation.titreCompte))
    expect(screen.getByText('Sam')).toBeInTheDocument()
    expect(screen.getByText('sam@exemple.fr')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Sam' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: textes.mesAppareils, level: 2 })).toBeInTheDocument()

    const [ici, pc, iphone] = lignes()
    expect(ici).toHaveTextContent(textes.ceTelephone)
    expect(ici).toHaveTextContent('Android, empreinte activée')
    expect(within(ici!).getByText(textes.ici)).toBeInTheDocument()
    expect(within(ici!).queryByRole('button')).toBeNull()
    expect(pc).toHaveTextContent('Chrome sur Windows')
    expect(iphone).toHaveTextContent('Safari sur iPhone')
    // Deux appareils du même nom se distinguent par leur ligne d'activité, que le bouton cite.
    expect(deconnecter('Chrome sur Windows')).toHaveAccessibleDescription(/hier/)
    await verifieAxe(container)
  })

  it('lit toutes les pages des appareils, cent par cent', async () => {
    apiDuCompte()
    const demandes: string[] = []
    serveur.use(
      http.get(`${API}/me/sessions`, ({ request }) => {
        const { searchParams } = new URL(request.url)
        demandes.push(searchParams.toString())
        return searchParams.get('cursor') === 'c2' ? HttpResponse.json({ items: [PC], next_cursor: null }) : HttpResponse.json({ items: [ICI], next_cursor: 'c2' })
      }),
    )
    monte()
    await titre()
    expect(lignes()).toHaveLength(2)
    expect(demandes).toEqual(['limit=100', 'limit=100&cursor=c2'])
  })

  it('sans prénom : l’adresse nomme la personne', async () => {
    apiDuCompte({ moi: { ...SAM, display_name: null } })
    monte()
    await titre()
    expect(screen.getByRole('img', { name: 'sam@exemple.fr' })).toBeInTheDocument()
    expect(screen.queryByText('Sam')).toBeNull()
  })

  it('s’ouvre à une personne sans foyer (elle y télécharge ses données, ou supprime son compte)', async () => {
    apiDuCompte({ moi: { ...SAM, household: null } })
    const { routeur } = monte()
    await titre()
    expect(routeur.state.location.pathname).toBe('/compte')
  })

  it('sans session : la porte, qui ramènera au compte', async () => {
    serveur.use(http.get(`${API}/me`, () => refuse(401, 'non_authentifie')))
    const { routeur } = monte()
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/entrer'))
    expect(routeur.state.location.search).toEqual({ retour: '/compte' })
  })
})

describe('déconnecter un appareil', () => {
  it('ferme sa session : la ligne se referme, l’annonce est faite, le focus va à la ligne suivante', async () => {
    const fermetures = apiDuCompte()
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(deconnecter('Chrome sur Windows'))

    expect(await screen.findByText(textes.estDeconnecte('Chrome sur Windows'))).toHaveRole('status')
    expect(fermetures).toEqual(['/api/v1/me/sessions/s-pc'])
    await waitFor(() => expect(lignes()).toHaveLength(2))
    expect(screen.queryByText('Chrome sur Windows')).toBeNull()
    expect(deconnecter('Safari sur iPhone')).toHaveFocus()
  })

  it('la dernière ligne : le focus va au titre du bloc', async () => {
    apiDuCompte()
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(deconnecter('Safari sur iPhone'))
    await waitFor(() => expect(screen.getByRole('heading', { name: textes.mesAppareils })).toHaveFocus())
    expect(screen.getByText(textes.estDeconnecte('Safari sur iPhone'))).toHaveRole('status')
  })

  it('deux appuis du même instant (avant tout rendu) ne ferment la session qu’une fois', async () => {
    const fermetures = apiDuCompte()
    serveur.use(http.delete(`${API}/me/sessions/:id`, async ({ request }) => (fermetures.push(new URL(request.url).pathname), await delay(50), ferme())))
    monte()
    await titre()
    const bouton = deconnecter('Chrome sur Windows')
    act(() => {
      bouton.click()
      bouton.click()
    })
    await screen.findByText(textes.estDeconnecte('Chrome sur Windows'))
    expect(fermetures).toEqual(['/api/v1/me/sessions/s-pc'])
  })

  it('une session que l’API ne connaît plus (`404`) n’est plus là : la ligne se referme aussi', async () => {
    apiDuCompte()
    serveur.use(http.delete(`${API}/me/sessions/:id`, () => refuse(404, 'introuvable')))
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(deconnecter('Chrome sur Windows'))
    await waitFor(() => expect(lignes()).toHaveLength(2))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('le réseau coupé : la ligne reste, l’alerte le dit, et on peut réessayer', async () => {
    const fermetures = apiDuCompte()
    serveur.use(http.delete(`${API}/me/sessions/:id`, () => HttpResponse.error(), { once: true }))
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(deconnecter('Chrome sur Windows'))
    expect(await screen.findByRole('alert')).toHaveTextContent(erreurs.reseau)
    expect(lignes()).toHaveLength(3)

    await user.click(deconnecter('Chrome sur Windows'))
    await waitFor(() => expect(lignes()).toHaveLength(2))
    expect(fermetures).toEqual(['/api/v1/me/sessions/s-pc'])
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('« Déconnecter tous les autres » : une seule demande, il ne reste que celui-ci, l’annonce, le focus au titre du bloc', async () => {
    const fermetures = apiDuCompte()
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(screen.getByRole('button', { name: textes.deconnecterLesAutres }))

    expect(await screen.findByText(textes.autresDeconnectes)).toHaveRole('status')
    expect(fermetures).toEqual(['/api/v1/me/sessions?scope=others'])
    await waitFor(() => expect(lignes()).toHaveLength(1))
    expect(screen.getByRole('heading', { name: textes.mesAppareils })).toHaveFocus()
    expect(screen.queryByRole('button', { name: textes.deconnecterLesAutres })).toBeNull()
  })

  it('seul appareil : rien à déconnecter', async () => {
    apiDuCompte({ appareils: [ICI] })
    monte()
    await titre()
    expect(screen.queryByRole('button', { name: /^Déconnecter/ })).toBeNull()
  })
})

describe('me déconnecter', () => {
  it('ferme la session de cet appareil, oublie tout ce qui a été lu, puis la porte', async () => {
    const fermetures = apiDuCompte()
    const user = userEvent.setup()
    const { routeur, queryClient } = monte()
    await titre()
    await user.click(screen.getByRole('button', { name: textes.meDeconnecter }))

    await waitFor(() => expect(routeur.state.location.pathname).toBe('/entrer'))
    expect(fermetures).toEqual(['/api/v1/me/sessions/current'])
    // Le cache se vide une fois la page partie : vidé sous elle, il la ferait relire ses données sans session.
    await waitFor(() => expect(queryClient.getQueryData(['moi'])).toBeUndefined())
    expect(queryClient.getQueryData(['appareils'])).toBeUndefined()
  })

  it('deux appuis du même instant ne ferment la session qu’une fois', async () => {
    const fermetures = apiDuCompte()
    const { routeur } = monte()
    await titre()
    const bouton = screen.getByRole('button', { name: textes.meDeconnecter })
    act(() => {
      bouton.click()
      bouton.click()
    })
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/entrer'))
    expect(fermetures).toEqual(['/api/v1/me/sessions/current'])
  })

  it('une session déjà finie (`401`) mène aussi à la porte', async () => {
    apiDuCompte()
    serveur.use(http.delete(`${API}/me/sessions/:id`, () => refuse(401, 'non_authentifie')))
    const user = userEvent.setup()
    const { routeur } = monte()
    await titre()
    await user.click(screen.getByRole('button', { name: textes.meDeconnecter }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/entrer'))
  })

  it('le réseau coupé : on reste, l’alerte le dit', async () => {
    apiDuCompte()
    serveur.use(http.delete(`${API}/me/sessions/:id`, () => HttpResponse.error()))
    const user = userEvent.setup()
    const { routeur } = monte()
    await titre()
    await user.click(screen.getByRole('button', { name: textes.meDeconnecter }))
    expect(await screen.findByRole('alert')).toHaveTextContent(erreurs.reseau)
    expect(routeur.state.location.pathname).toBe('/compte')
  })
})
