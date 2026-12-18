import 'fake-indexeddb/auto'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { keepKitchen, keptKitchenOf } from '../cooking/kitchen-store'
import { cleConnueIci, oublieLaCle, retiensLaCle } from '../entrer/empreinte'
import { oublieLaSession, retiensLaSession, sessionVueIci } from '../etats/session-vue'
import { creeRouteur } from '../router'
import { compte as textes } from '../textes/compte'
import { erreurs } from '../textes/erreurs'
import { etatsVisuels } from '../textes/etats-visuels'
import { maintien } from '../textes/maintien'
import { navigation } from '../textes/navigation'
import { verifieAxe } from '../test/axe'
import { keptKitchen } from '../test/kitchen'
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
  oublieLaSession()
})
afterAll(() => serveur.close())

const API = 'http://localhost:3000/api/v1'
const PROBLEME = { 'Content-Type': 'application/problem+json' }
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam' }, role: 'owner' }
const SAM_MEMBRE = { id: 'p1', first_name: 'Sam', role: 'owner', is_me: true }
const LEA_MEMBRE = { id: 'p2', first_name: 'Léa', role: 'member', is_me: false }
const invitation = (status: string) => ({ id: 'i1', first_name: 'Léa', email: 'lea@exemple.fr', status, expires_at: '2026-11-20T10:00:00Z' })
const refuse = (statut: number, code: string) => HttpResponse.json({ title: 'x', code }, { status: statut, headers: PROBLEME })

/**
 * L'API d'une personne qui prouve par sa clé, dans le foyer de `membres` (Sam et Léa par défaut) qui attend `invitations` ; le relevé
 * compte les suppressions demandées. `suppression` remplace la réponse du `DELETE`. Le compte supprimé (`204`, ou `503
 * suppression_incomplete`), le cookie est vidé : `/me` rend `401`.
 */
function apiDeLaSuppression({
  moi = SAM as object,
  membres = [SAM_MEMBRE, LEA_MEMBRE] as object[],
  invitations = [] as object[],
  suppression = (): Response | Promise<Response> => new HttpResponse(null, { status: 204 }),
} = {}) {
  const vu = { suppressions: 0, supprime: false }
  serveur.use(
    http.get(`${API}/me`, () => (vu.supprime ? refuse(401, 'non_authentifie') : HttpResponse.json(moi))),
    http.get(`${API}/household`, () => HttpResponse.json({ id: 'f1', name: 'Foyer de Sam', seats: 2, members: membres })),
    http.get(`${API}/me/invitations`, () => HttpResponse.json({ items: invitations, next_cursor: null })),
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
type Sens = keyof typeof etatsVisuels.effet
/** Les lignes d'effet telles qu'un lecteur d'écran les dit : le sens, puis la phrase. */
const dites = (...lignes: [Sens, readonly string[]][]) => lignes.map(([sens, ligne]) => etatsVisuels.effet[sens] + lu(ligne))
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
  it('« Tu pars ? » y mène, et son retour y ramène ; avec Léa, elle garde le foyer, en devient responsable et en est prévenue', async () => {
    apiDeLaSuppression()
    const user = userEvent.setup()
    const { routeur, container } = monte('/compte/partir')
    await user.click(await screen.findByRole('link', { name: new RegExp(textes.supprimerMonCompte) }))
    await titre()
    expect(routeur.state.location.pathname).toBe('/compte/supprimer')
    await waitFor(() => expect(document.title).toBe(navigation.titreSupprimer))
    const lignes: [Sens, readonly string[]][] = [
      ['perd', textes.tesDonnees],
      ['perd', textes.tesCharges],
      ['reste', textes.autreGarde('Léa')],
      ['change', textes.autrePaie('Léa', true)],
      ['change', textes.autreRecoitUnMail('Léa')],
    ]
    expect(effets().map((ligne) => ligne.textContent)).toEqual(dites(...lignes))
    expect(effets().map((ligne) => ligne.querySelector('b')?.textContent)).toEqual(lignes.map(([, [, gras]]) => gras))
    expect(screen.getByText(textes.gardeLeClic)).toBeInTheDocument()
    await verifieAxe(container)
    await user.click(screen.getByRole('link', { name: textes.retourEnArriere }))
    await screen.findByRole('heading', { name: textes.tuPars, level: 1 })
  })

  it('au toucher, la note du maintien parle du doigt, et non du clic ni de la touche Espace (le PC des autres tests)', async () => {
    apiDeLaSuppression()
    const original = window.matchMedia.bind(window)
    vi.stubGlobal('matchMedia', (query: string) =>
      query === '(pointer: coarse)' ? { media: query, matches: true, addEventListener: () => undefined, removeEventListener: () => undefined } : original(query),
    )
    monte()
    await titre()
    expect(screen.getByText(textes.gardeLeDoigt)).toBeInTheDocument()
    expect(screen.queryByText(textes.gardeLeClic)).toBeNull()
  })

  it('membre, l’autre est déjà responsable : elle paie les charges communes, sans le devenir ; sans prénom, « l’autre personne »', async () => {
    apiDeLaSuppression({ moi: { ...SAM, role: 'member' }, membres: [{ ...LEA_MEMBRE, role: 'owner', first_name: null }, { ...SAM_MEMBRE, role: 'member' }] })
    monte()
    await titre()
    expect(effets().map((ligne) => ligne.textContent)).toEqual(
      dites(['perd', textes.tesDonnees], ['perd', textes.tesCharges], ['reste', textes.autreGarde(null)], ['change', textes.autrePaie(null, false)], [
        'change',
        textes.autreRecoitUnMail(null),
      ]),
    )
    expect(effets()[2]).toHaveTextContent('L’autre personne garde le frigo')
    expect(effets()[3]).toHaveTextContent('L’autre personne paie les charges communes encore à régler en entier.')
  })

  it('sans foyer : rien n’est dit d’un foyer, ni lu, et le retour mène à « Mon compte »', async () => {
    const lus = { foyer: 0 }
    apiDeLaSuppression({ moi: { ...SAM, household: null, role: null } })
    serveur.use(
      http.get(`${API}/household`, () => {
        lus.foyer += 1
        return refuse(403, 'aucun_foyer')
      }),
    )
    const user = userEvent.setup()
    const { routeur } = monte()
    await titre()
    expect(effets().map((ligne) => ligne.textContent)).toEqual(dites(['perd', textes.tesDonnees], ['perd', textes.tesCharges]))
    expect(lus.foyer).toBe(0)
    await user.click(screen.getByRole('link', { name: textes.retourEnArriere }))
    await screen.findByRole('heading', { name: textes.titre, level: 1 })
    expect(routeur.state.location.pathname).toBe('/compte')
  })

  it.each([
    ['sent', true],
    ['opened', true],
    ['expired', false],
    ['accepted', false],
  ])('seule dans le foyer, il disparaît ; une invitation « %s » s’éteint avec lui : %s', async (statut, sEteint) => {
    apiDeLaSuppression({ membres: [SAM_MEMBRE], invitations: [invitation(statut)] })
    monte()
    await titre()
    expect(effets().map((ligne) => ligne.textContent)).toEqual(
      dites(['perd', textes.tesDonnees], ['perd', textes.tesCharges], ['perd', textes.leFoyerDisparait], ...(sEteint ? [['perd', textes.lInvitationSEteint] as [Sens, readonly string[]]] : [])),
    )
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

  it('la preuve faite, le geste supprime une fois et mène à l’adieu ; rien de lu ne reste, l’appareil oublie sa clé, sa session et sa cuisine gardée', async () => {
    retiensLaCle()
    retiensLaSession()
    await keepKitchen(keptKitchen('s1'))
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
    expect(sessionVueIci()).toBe(false)
    expect(await keptKitchenOf('s1')).toBeNull()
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
    const enCours = screen.getByRole('button', { name: textes.supprime })
    expect(enCours).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getAllByRole('status').map((region) => region.textContent)).toContain(maintien.fait)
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

  it('la réponse du premier essai perdue, le second rend `401 compte_supprime` : ni alerte ni adieu, le geste reste en cours (la porte le dira)', async () => {
    let essais = 0
    const vu = apiDeLaSuppression({ suppression: () => (++essais === 1 ? HttpResponse.error() : refuse(401, 'compte_supprime')) })
    const user = userEvent.setup()
    const { routeur } = monte()
    await titre()
    await prouve(user)
    await confirme(maintenir())
    expect(await screen.findByRole('alert')).toHaveTextContent(erreurs.reseau)

    await confirme(maintenir())
    await waitFor(() => expect(vu.suppressions).toBe(2))
    await new Promise((fin) => setTimeout(fin, 50))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: textes.supprime })).toHaveAttribute('aria-disabled', 'true')
    expect(routeur.state.location.pathname).toBe('/compte/supprimer')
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
