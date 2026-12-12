import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleConnueIci, oublieLaCle, retiensLaCle } from '../entrer/empreinte'
import { creeRouteur } from '../router'
import { compte as textes } from '../textes/compte'
import { erreurs } from '../textes/erreurs'
import { maintien } from '../textes/maintien'
import { navigation } from '../textes/navigation'
import { verifieAxe } from '../test/axe'
import { navigateurAvecCles, OPTIONS_DE_CONNEXION } from '../test/navigateur-cles'
import { DELAI_CONFIRMATION_MS } from '../ui/HoldButton'
import { MotionProvider } from '../ui/MotionProvider'

// Le routeur réel, l'arbre de routes réel et le client réel : seul le réseau (et le navigateur des clés) est simulé.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  serveur.resetHandlers()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'credentials')
  oublieLaCle()
})
afterAll(() => serveur.close())

const API = 'http://localhost:3000/api/v1'
const PROBLEME = { 'Content-Type': 'application/problem+json' }
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam' } }
const refuse = (statut: number, code: string) => HttpResponse.json({ title: 'x', code }, { status: statut, headers: PROBLEME })

/**
 * L'API d'une personne qui prouve par sa clé ; le relevé compte les suppressions demandées. `suppression` remplace la réponse du `DELETE`.
 * Le compte supprimé (`204`, ou `503 suppression_incomplete`), le cookie est vidé : `/me` rend `401`.
 */
function apiDeLaSuppression({ moi = SAM as object, suppression = (): Response | Promise<Response> => new HttpResponse(null, { status: 204 }) } = {}) {
  const vu = { suppressions: 0, supprime: false }
  serveur.use(
    http.get(`${API}/me`, () => (vu.supprime ? refuse(401, 'non_authentifie') : HttpResponse.json(moi))),
    http.get(`${API}/me/sessions`, () => HttpResponse.json({ items: [], next_cursor: null })),
    http.get(`${API}/me/passkeys`, () => HttpResponse.json({ items: [], next_cursor: null })),
    http.post(`${API}/me/passkey-challenges`, () => HttpResponse.json({ options: OPTIONS_DE_CONNEXION })),
    http.post(`${API}/me/reauthentication`, () => new HttpResponse(null, { status: 204 })),
    http.delete(`${API}/me`, async () => {
      vu.suppressions += 1
      const reponse = await suppression()
      vu.supprime = reponse.status === 204 || reponse.status === 503
      return reponse
    }),
  )
  navigateurAvecCles()
  return vu
}

function monte(adresse = '/compte/supprimer') {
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

const titre = () => screen.findByRole('heading', { name: textes.supprimerTonCompte, level: 1 })
const effets = () => within(screen.getByRole('list')).getAllByRole('listitem')
const lu = (ligne: readonly string[]) => ligne.join('')
const maintenir = () => screen.getByRole('button', { name: textes.maintiensPourSupprimer })

async function prouve(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: textes.prouveQueCEstToi }))
  await screen.findByRole('button', { name: textes.cEstBienToi })
}

/** L'alternative au maintien (WCAG 2.5.1) : deux activations espacées, comme celles d'un lecteur d'écran. */
async function confirme(bouton: HTMLElement) {
  fireEvent.click(bouton)
  await new Promise((fin) => setTimeout(fin, DELAI_CONFIRMATION_MS + 50))
  fireEvent.click(bouton)
}

describe('/compte/supprimer : ce qui part, la preuve, puis le maintien', () => {
  it('« Tu pars ? » y mène, et son retour y ramène ; les lignes d’effet disent ce qui disparaît, et le foyer dans les deux cas', async () => {
    apiDeLaSuppression()
    serveur.use(http.get(`${API}/household`, () => HttpResponse.json({ id: 'f1', name: 'Foyer de Sam', seats: 2, members: [{ id: 'p1', first_name: 'Sam', role: 'owner', is_me: true }] })))
    const user = userEvent.setup()
    const { routeur, container } = monte('/compte/partir')
    await user.click(await screen.findByRole('link', { name: new RegExp(textes.supprimerMonCompte) }))
    await titre()
    expect(routeur.state.location.pathname).toBe('/compte/supprimer')
    await waitFor(() => expect(document.title).toBe(navigation.titreSupprimer))
    expect(effets().map((ligne) => ligne.textContent)).toEqual([
      expect.stringContaining(lu(textes.tesDonnees)),
      expect.stringContaining(lu(textes.tesCharges)),
      expect.stringContaining(lu(textes.siTuEsSeule)),
      expect.stringContaining(lu(textes.sinonLAutre)),
    ])
    expect(effets().map((ligne) => ligne.querySelector('b')?.textContent)).toEqual([textes.tesDonnees[1], textes.tesCharges[1], textes.siTuEsSeule[1], textes.sinonLAutre[1]])
    expect(screen.getByText(textes.gardeLeDoigt)).toBeInTheDocument()
    await verifieAxe(container)
    await user.click(screen.getByRole('link', { name: textes.retourEnArriere }))
    await screen.findByRole('heading', { name: textes.tuPars, level: 1 })
  })

  it('sans foyer, seules les lignes de la personne restent, et le retour mène à « Mon compte »', async () => {
    apiDeLaSuppression({ moi: { ...SAM, household: null } })
    monte()
    await titre()
    expect(effets().map((ligne) => ligne.textContent)).toEqual([expect.stringContaining(lu(textes.tesDonnees)), expect.stringContaining(lu(textes.tesCharges))])
    expect(screen.getByRole('link', { name: textes.retourEnArriere })).toHaveAttribute('href', '/compte')
  })

  it('avant la preuve, le bouton à maintenir est en pause : deux appuis ne suppriment rien', async () => {
    const vu = apiDeLaSuppression()
    monte()
    await titre()
    const bouton = screen.getByRole('button', { name: maintien.preuveRequise })
    expect(bouton).toHaveAttribute('aria-disabled', 'true')
    await confirme(bouton)
    expect(vu.suppressions).toBe(0)
  })

  it('la preuve faite, le geste supprime une fois et mène à l’adieu ; rien de lu ne reste, l’appareil oublie sa clé', async () => {
    retiensLaCle()
    const vu = apiDeLaSuppression()
    const user = userEvent.setup()
    const { routeur, queryClient } = monte()
    await titre()
    await prouve(user)
    await confirme(maintenir())

    expect(await screen.findByRole('heading', { name: textes.cEstSupprime, level: 1 })).toBeInTheDocument()
    expect(routeur.state.location.pathname).toBe('/adieu')
    await waitFor(() => expect(document.title).toBe(navigation.titreAdieu))
    expect(screen.getByText(textes.merci)).toBeInTheDocument()
    expect(vu.suppressions).toBe(1)
    expect(queryClient.getQueryCache().getAll()).toEqual([])
    expect(cleConnueIci()).toBe(false)
  })

  it('pendant la suppression, un second geste n’en demande pas une autre', async () => {
    const vu = apiDeLaSuppression({
      suppression: async () => {
        await delay(400)
        return new HttpResponse(null, { status: 204 })
      },
    })
    const user = userEvent.setup()
    monte()
    await titre()
    await prouve(user)
    await confirme(maintenir())
    await waitFor(() => expect(vu.suppressions).toBe(1))
    const enCours = screen.getByRole('button', { name: maintien.preuveRequise })
    expect(enCours).toHaveAttribute('aria-disabled', 'true')
    await confirme(enCours)
    await screen.findByRole('heading', { name: textes.cEstSupprime, level: 1 })
    expect(vu.suppressions).toBe(1)
  })

  it('une suppression que l’API finira seule (`503 suppression_incomplete`) mène aussi à l’adieu', async () => {
    apiDeLaSuppression({ suppression: () => refuse(503, 'suppression_incomplete') })
    const user = userEvent.setup()
    const { routeur } = monte()
    await titre()
    await prouve(user)
    await confirme(maintenir())
    await screen.findByRole('heading', { name: textes.cEstSupprime, level: 1 })
    expect(routeur.state.location.pathname).toBe('/adieu')
  })

  it('une preuve expirée (`403 reauthentification_requise`) : le maintien repasse en pause, la preuve se redemande et prend le focus', async () => {
    apiDeLaSuppression({ suppression: () => refuse(403, 'reauthentification_requise') })
    const user = userEvent.setup()
    const { routeur } = monte()
    await titre()
    await prouve(user)
    await confirme(maintenir())

    const preuve = await screen.findByRole('button', { name: textes.prouveQueCEstToi })
    await waitFor(() => expect(preuve).toHaveFocus())
    expect(preuve).toHaveAccessibleDescription(textes.preuveExpiree)
    expect(screen.getByRole('button', { name: maintien.preuveRequise })).toHaveAttribute('aria-disabled', 'true')
    expect(routeur.state.location.pathname).toBe('/compte/supprimer')
  })

  it('le réseau coupé : rien n’est supprimé, la page le dit et le geste reste possible', async () => {
    apiDeLaSuppression({ suppression: () => HttpResponse.error() })
    const user = userEvent.setup()
    const { routeur } = monte()
    await titre()
    await prouve(user)
    await confirme(maintenir())
    expect(await screen.findByRole('alert')).toHaveTextContent(erreurs.reseau)
    expect(routeur.state.location.pathname).toBe('/compte/supprimer')
    expect(maintenir()).not.toHaveAttribute('aria-disabled')
  })

  it('« Finalement, je reste » ramène à « Mon compte », sans rien demander', async () => {
    const vu = apiDeLaSuppression()
    const user = userEvent.setup()
    const { routeur } = monte()
    await titre()
    await user.click(screen.getByRole('link', { name: textes.finalementJeReste }))
    await screen.findByRole('heading', { name: textes.titre, level: 1 })
    expect(routeur.state.location.pathname).toBe('/compte')
    expect(vu.suppressions).toBe(0)
  })
})

describe('/adieu', () => {
  it('« Fermer » mène à la porte ; l’écran quitté ne se rouvre plus', async () => {
    apiDeLaSuppression()
    const user = userEvent.setup()
    const { routeur, container } = monte()
    await titre()
    await prouve(user)
    await confirme(maintenir())
    await screen.findByRole('heading', { name: textes.cEstSupprime, level: 1 })
    await verifieAxe(container)
    await user.click(screen.getByRole('link', { name: textes.fermer }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/entrer'))
    await routeur.navigate({ to: '/adieu' })
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/entrer'))
  })

  it('ouverte sans suppression (une adresse tapée, une page rechargée), elle mène à la porte : elle ne dit pas « C’est supprimé » à tort', async () => {
    serveur.use(http.get(`${API}/me`, () => refuse(401, 'non_authentifie')))
    const { routeur } = monte('/adieu')
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/entrer'))
    expect(screen.queryByRole('heading', { name: textes.cEstSupprime })).toBeNull()
  })
})
