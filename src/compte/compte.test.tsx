import 'fake-indexeddb/auto'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { Appareil } from '../api/ressources/appareils'
import type { Empreinte } from '../api/ressources/cles'
import { keepKitchen, keptKitchenOf } from '../cooking/kitchen-store'
import { cleConnueIci, oublieLaCle, retiensLaCle } from '../entrer/empreinte'
import { oublieLaSession, retiensLaSession, sessionVueIci } from '../etats/session-vue'
import { creeRouteur } from '../router'
import { compte as textes } from '../textes/compte'
import { entrer } from '../textes/entrer'
import { session } from '../textes/session'
import { dureeLisible } from '../etats/duree-lisible'
import { erreurs } from '../textes/erreurs'
import { limite } from '../textes/limite'
import { navigation } from '../textes/navigation'
import { verifieAxe } from '../test/axe'
import { keptKitchen } from '../test/kitchen'
import { navigateurAvecCles, navigateurRefuse, OPTIONS_DE_CONNEXION, OPTIONS_DE_CREATION } from '../test/navigateur-cles'
import { plain } from '../test/plain'
import { MotionProvider } from '../ui/MotionProvider'

// Le routeur réel, l'arbre de routes réel et le client réel : seul le réseau est simulé.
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
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam' } }
const FOYER_DE_SAM = {
  id: 'f1',
  name: 'Foyer de Sam',
  custom_name: null,
  name_version: 0,
  seats: 2,
  members: [{ id: 'p1', first_name: 'Sam', role: 'owner', is_me: true, color_slot: 4 }],
}
const IL_Y_A = (jours: number) => new Date(Date.now() - jours * 86_400_000).toISOString()
const ICI: Appareil = { id: 's-ici', browser: 'chrome', os: 'android', created_at: IL_Y_A(30), last_seen_at: IL_Y_A(0), opened_with: 'cle', current: true }
const PC: Appareil = { id: 's-pc', browser: 'chrome', os: 'windows', created_at: IL_Y_A(30), last_seen_at: IL_Y_A(1), opened_with: 'code', current: false }
const IPHONE: Appareil = { id: 's-iphone', browser: 'safari', os: 'ios', created_at: IL_Y_A(30), last_seen_at: IL_Y_A(12), opened_with: 'code', current: false }
const CLE_TEL: Empreinte = {
  id: 'k-tel',
  name: 'Téléphone de Sam',
  created_at: IL_Y_A(30),
  last_used_at: IL_Y_A(1),
  device_type: 'multi_device',
  backed_up: true,
  transports: ['internal'],
  opened_this_session: false,
}
const CLE_PC: Empreinte = {
  id: 'k-pc',
  name: 'Clé du 12/11/2026',
  created_at: IL_Y_A(10),
  last_used_at: null,
  device_type: 'single_device',
  backed_up: false,
  transports: ['internal'],
  opened_this_session: false,
}
/** La clé avec laquelle Sam est entré sur cet appareil : la retirer ferme sa session. */
const CLE_D_ICI: Empreinte = { ...CLE_TEL, opened_this_session: true }

const refuse = (statut: number, code: string) => HttpResponse.json({ title: 'x', code }, { status: statut, headers: PROBLEME })
const ferme = () => new HttpResponse(null, { status: 204 })

/** L'API d'un compte ; chaque essai remplace la route qu'il fait échouer. Le relevé garde l'adresse de chaque fermeture demandée. */
function apiDuCompte({ moi = SAM as object, appareils = [PC, ICI, IPHONE], empreintes = [CLE_TEL, CLE_PC] } = {}) {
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
    http.get(`${API}/me/passkeys`, () => HttpResponse.json({ items: empreintes, next_cursor: null })),
    http.get(`${API}/household`, () => HttpResponse.json(FOYER_DE_SAM)),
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
/** Le bouton d'une ligne, par le nom de l'appareil ; son nom complet cite aussi la ligne d'activité. */
const deconnecter = (nom: string) => screen.getByRole('button', { name: (complet) => complet.startsWith(`${textes.deconnecter} ${nom},`) })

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
    expect(deconnecter('Chrome sur Windows')).toHaveAccessibleName(/^Déconnecter Chrome sur Windows, hier à \d+\u00a0h\u00a0\d{2}$/)
    await verifieAxe(container)
  })

  it('deux appareils du même nom : leurs boutons se distinguent par la ligne d’activité, dans leur nom même', async () => {
    const AUTRE_PC: Appareil = { ...PC, id: 's-pc-2', last_seen_at: IL_Y_A(3), opened_with: 'cle' }
    apiDuCompte({ appareils: [ICI, PC, AUTRE_PC] })
    monte()
    await titre()
    const [hier, ilYATroisJours] = screen.getAllByRole('button', { name: /^Déconnecter Chrome sur Windows/ })
    expect(hier).toHaveAccessibleName(/^Déconnecter Chrome sur Windows, hier à /)
    expect(ilYATroisJours).toHaveAccessibleName('Déconnecter Chrome sur Windows, il y a 3 jours, empreinte activée')
  })

  it('l’avatar a la couleur choisie dans les réglages du foyer ; sans foyer, celle par défaut', async () => {
    apiDuCompte()
    const avecFoyer = monte()
    await titre()
    expect(screen.getByRole('img', { name: 'Sam' })).toHaveClass('avatar--rose')
    avecFoyer.unmount()

    apiDuCompte({ moi: { ...SAM, household: null } })
    monte()
    await titre()
    expect(screen.getByRole('img', { name: 'Sam' }).className).not.toMatch(/avatar--/)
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
  it('ferme la session de cet appareil, oublie tout ce qui a été lu, la cuisine gardée et la session vue ici, puis la porte', async () => {
    const fermetures = apiDuCompte()
    retiensLaSession()
    await keepKitchen(keptKitchen('s1'))
    const user = userEvent.setup()
    const { routeur, queryClient } = monte()
    await titre()
    await user.click(screen.getByRole('button', { name: textes.meDeconnecter }))

    await waitFor(() => expect(routeur.state.location.pathname).toBe('/entrer'))
    expect(fermetures).toEqual(['/api/v1/me/sessions/current'])
    // Le cache se vide une fois la page partie : vidé sous elle, il la ferait relire ses données sans session.
    await waitFor(() => expect(queryClient.getQueryData(['moi'])).toBeUndefined())
    expect(queryClient.getQueryData(['appareils'])).toBeUndefined()
    // La cuisine gardée sans réseau (§ 19) ne survit pas au compte qui la gardait.
    expect(await keptKitchenOf('s1')).toBeNull()
    // La porte ne relit pas `moi` : `GET /me` rendrait encore Sam ici, elle le renverrait dans l'appli.
    expect(sessionVueIci()).toBe(false)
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
    retiensLaSession()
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

const lignesDEmpreinte = () => within(screen.getByRole('list', { name: textes.mesEmpreintes })).getAllByRole('listitem')
const retirer = (nom: string) => screen.getByRole('button', { name: textes.retirerLEmpreinte(nom) })
const renommer = (nom: string) => screen.getByRole('button', { name: textes.renommerLEmpreinte(nom) })
const prouve = () => screen.getByRole('button', { name: textes.prouveQueCEstToi })
const reauthentificationRequise = () => refuse(403, 'reauthentification_requise')

/** La preuve par empreinte, qui passe : le défi, puis la preuve acceptée. */
const preuveAcceptee = () => [
  http.post(`${API}/me/passkey-challenges`, () => HttpResponse.json({ options: OPTIONS_DE_CONNEXION })),
  http.post(`${API}/me/reauthentication`, () => new HttpResponse(null, { status: 204 })),
]

/**
 * La preuve par empreinte acceptée, et la relecture des clés qu'elle lance retenue en route : elle ne revient, avec la liste d'avant
 * le geste, qu'à `revient()`. « Prouve que c'est toi » doit être à l'écran avant `lanceeParLaPreuve`.
 */
function relectureEnRetard() {
  let lectures = 0
  let rends = () => {}
  const retenue = new Promise<void>((resolve) => (rends = resolve))
  serveur.use(
    http.get(`${API}/me/passkeys`, async () => {
      if ((lectures += 1) > 1) await retenue
      return HttpResponse.json({ items: [CLE_TEL, CLE_PC], next_cursor: null })
    }),
    ...preuveAcceptee(),
  )
  return {
    async lanceeParLaPreuve(user: ReturnType<typeof userEvent.setup>) {
      await user.click(prouve())
      await screen.findByRole('button', { name: textes.cEstBienToi })
      await waitFor(() => expect(lectures).toBe(2))
    },
    async revient() {
      rends()
      await act(() => delay(50))
    },
  }
}

describe('Mes empreintes', () => {
  it('une ligne par clé, avec sa dernière utilisation, « Renommer » et « Retirer »', async () => {
    apiDuCompte()
    navigateurAvecCles()
    const { container } = monte()
    await titre()
    expect(screen.getByRole('heading', { name: textes.mesEmpreintes, level: 2 })).toBeInTheDocument()
    const [tel, pc] = lignesDEmpreinte()
    expect(tel).toHaveTextContent('Téléphone de Sam')
    expect(tel).toHaveTextContent(textes.utilisee(textes.hier('')).trim())
    expect(pc).toHaveTextContent(textes.pasEncoreUtilisee)
    expect(retirer('Clé du 12/11/2026')).toHaveAccessibleDescription(textes.pasEncoreUtilisee)
    expect(renommer('Téléphone de Sam')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: textes.enAjouterUne })).toBeInTheDocument()
    await verifieAxe(container)
  })

  it('aucune clé : « Aucune empreinte sur tes appareils. » et « En ajouter une »', async () => {
    apiDuCompte({ empreintes: [] })
    navigateurAvecCles()
    monte()
    await titre()
    expect(screen.getByText(textes.aucuneEmpreinte)).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: textes.mesEmpreintes })).toBeNull()
    expect(screen.getByRole('button', { name: textes.enAjouterUne })).toBeInTheDocument()
  })

  it('un navigateur qui ne sait pas les clés d’accès n’offre pas d’en ajouter', async () => {
    apiDuCompte({ empreintes: [] })
    monte()
    await titre()
    expect(screen.getByText(textes.aucuneEmpreinte)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: textes.enAjouterUne })).toBeNull()
  })

  it('dix clés, le maximum : plus de « En ajouter une »', async () => {
    apiDuCompte({ empreintes: Array.from({ length: 10 }, (_, rang) => ({ ...CLE_PC, id: `k-${rang}`, name: `Clé ${rang}` })) })
    navigateurAvecCles()
    monte()
    await titre()
    expect(lignesDEmpreinte()).toHaveLength(10)
    expect(screen.queryByRole('button', { name: textes.enAjouterUne })).toBeNull()
  })
})

describe('retirer une empreinte', () => {
  it('la ligne se referme, l’annonce est faite, le focus va à la ligne suivante ; les appareils sont relus (ses sessions sont fermées)', async () => {
    apiDuCompte()
    const retraits: string[] = []
    let lecturesDesAppareils = 0
    serveur.use(
      http.delete(`${API}/me/passkeys/:id`, ({ params }) => (retraits.push(String(params.id)), ferme())),
      http.get(`${API}/me/sessions`, () => ((lecturesDesAppareils += 1), HttpResponse.json({ items: [ICI], next_cursor: null }))),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(retirer('Téléphone de Sam'))

    expect(await screen.findByText(plain(textes.estRetiree('Téléphone de Sam')))).toHaveRole('status')
    expect(retraits).toEqual(['k-tel'])
    await waitFor(() => expect(lignesDEmpreinte()).toHaveLength(1))
    expect(retirer('Clé du 12/11/2026')).toHaveFocus()
    await waitFor(() => expect(lecturesDesAppareils).toBe(2))
  })

  it('celle qui a ouvert cette session le dit avant, et « Retirer » le rappelle', async () => {
    apiDuCompte({ empreintes: [CLE_D_ICI, CLE_PC] })
    monte()
    await titre()
    const [ici, pc] = lignesDEmpreinte()
    expect(ici).toHaveTextContent(plain(textes.ouvreCetteSession))
    expect(pc).not.toHaveTextContent(plain(textes.ouvreCetteSession))
    expect(retirer(CLE_D_ICI.name)).toHaveAccessibleDescription(expect.stringContaining(textes.ouvreCetteSession))
    expect(retirer(CLE_PC.name)).toHaveAccessibleDescription(textes.pasEncoreUtilisee)
  })

  it('celle qui a ouvert cette session, retirée : « Entrer » dit pourquoi et demande l’adresse, et rien de la session ne reste', async () => {
    apiDuCompte({ empreintes: [CLE_D_ICI, CLE_PC] })
    navigateurAvecCles()
    retiensLaCle()
    retiensLaSession()
    await keepKitchen(keptKitchen('s1'))
    let lecturesDesAppareils = 0
    serveur.use(
      http.delete(`${API}/me/passkeys/:id`, () => ferme()),
      http.get(`${API}/me/sessions`, () => ((lecturesDesAppareils += 1), HttpResponse.json({ items: [ICI, PC], next_cursor: null }))),
    )
    const user = userEvent.setup()
    const { routeur, queryClient } = monte()
    await titre()
    await user.click(retirer(CLE_D_ICI.name))

    // La porte dit la raison, puis la retire de l'adresse ; entré à nouveau, on revient ici.
    expect(await screen.findByText(session.retiree)).toHaveRole('status')
    expect(routeur.state.location.pathname).toBe('/entrer')
    expect(routeur.state.location.search).toEqual({ retour: '/compte' })
    // La porte de l'adresse, et non celle de l'empreinte retenue, que l'API refuserait maintenant.
    expect(screen.getByRole('textbox', { name: entrer.email })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: entrer.recevoirUnCodeParMail })).toBeNull()
    expect(cleConnueIci()).toBe(false)
    expect(sessionVueIci()).toBe(false)
    // La session est fermée : rien n'est relu avec elle, et ce qui a été lu s'en va.
    expect(lecturesDesAppareils).toBe(1)
    await waitFor(() => expect(queryClient.getQueryData(['moi'])).toBeUndefined())
    expect(await keptKitchenOf('s1')).toBeNull()
  })

  it('la dernière : « Aucune empreinte sur tes appareils. », le focus au titre du bloc', async () => {
    apiDuCompte({ empreintes: [CLE_PC] })
    serveur.use(http.delete(`${API}/me/passkeys/:id`, () => ferme()))
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(retirer('Clé du 12/11/2026'))
    await waitFor(() => expect(screen.getByRole('heading', { name: textes.mesEmpreintes })).toHaveFocus())
    expect(await screen.findByText(textes.aucuneEmpreinte)).toBeInTheDocument()
  })

  it('sans preuve récente (`403 reauthentification_requise`) : la ligne reste, « Prouve que c’est toi » prend le focus ; prouvée, retirer passe', async () => {
    apiDuCompte()
    navigateurAvecCles()
    let essais = 0
    serveur.use(
      http.delete(`${API}/me/passkeys/:id`, () => ((essais += 1) === 1 ? reauthentificationRequise() : ferme())),
      ...preuveAcceptee(),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(retirer('Téléphone de Sam'))

    await waitFor(() => expect(prouve()).toHaveFocus())
    expect(prouve()).toHaveAccessibleDescription(textes.preuveDemandee)
    expect(lignesDEmpreinte()).toHaveLength(2)
    expect(screen.queryByRole('alert')).toBeNull()

    await user.click(prouve())
    await screen.findByRole('button', { name: textes.cEstBienToi })
    await user.click(retirer('Téléphone de Sam'))
    await waitFor(() => expect(lignesDEmpreinte()).toHaveLength(1))
    expect(essais).toBe(2)
  })

  it('les clés relues après la preuve, revenues après le retrait, ne font pas revenir la ligne', async () => {
    apiDuCompte()
    navigateurAvecCles()
    const relecture = relectureEnRetard()
    let essais = 0
    serveur.use(http.delete(`${API}/me/passkeys/:id`, () => ((essais += 1) === 1 ? reauthentificationRequise() : ferme())))
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(retirer('Téléphone de Sam'))
    await relecture.lanceeParLaPreuve(user)

    await user.click(retirer('Téléphone de Sam'))
    await waitFor(() => expect(lignesDEmpreinte()).toHaveLength(1))
    await relecture.revient()
    expect(lignesDEmpreinte()).toHaveLength(1)
  })

  it('une clé que l’API ne connaît plus (`404`) n’est plus là : la ligne se referme aussi', async () => {
    apiDuCompte()
    serveur.use(http.delete(`${API}/me/passkeys/:id`, () => refuse(404, 'introuvable')))
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(retirer('Téléphone de Sam'))
    await waitFor(() => expect(lignesDEmpreinte()).toHaveLength(1))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('le réseau coupé : la ligne reste, l’alerte le dit', async () => {
    apiDuCompte()
    serveur.use(http.delete(`${API}/me/passkeys/:id`, () => HttpResponse.error()))
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(retirer('Téléphone de Sam'))
    expect(await screen.findByRole('alert')).toHaveTextContent(erreurs.reseau)
    expect(lignesDEmpreinte()).toHaveLength(2)
  })

  it('une panne après un renommage : l’alerte remplace l’annonce du renommage, rien ne reste côte à côte', async () => {
    apiDuCompte()
    serveur.use(
      http.patch(`${API}/me/passkeys/:id`, () => HttpResponse.json({ ...CLE_TEL, name: 'Tablette' })),
      http.delete(`${API}/me/passkeys/:id`, () => refuse(500, 'erreur_interne')),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(renommer('Téléphone de Sam'))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: textes.enregistrer }))
    const annonce = await screen.findByText(textes.estRenommee('Tablette'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    await user.click(retirer('Tablette'))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(annonce).toBeEmptyDOMElement()
  })

  it('deux appuis du même instant ne la retirent qu’une fois', async () => {
    apiDuCompte()
    const retraits: string[] = []
    serveur.use(http.delete(`${API}/me/passkeys/:id`, async ({ params }) => (retraits.push(String(params.id)), await delay(50), ferme())))
    monte()
    await titre()
    const bouton = retirer('Téléphone de Sam')
    act(() => {
      bouton.click()
      bouton.click()
    })
    await screen.findByText(plain(textes.estRetiree('Téléphone de Sam')))
    expect(retraits).toEqual(['k-tel'])
  })
})

describe('renommer une empreinte', () => {
  it('la feuille porte son nom ; le nouveau part (sans espaces autour) avec une clé d’idempotence ; la ligne et l’annonce suivent', async () => {
    apiDuCompte()
    const vu = { corps: undefined as unknown, cle: null as string | null }
    serveur.use(
      http.patch(`${API}/me/passkeys/:id`, async ({ request }) => {
        vu.corps = await request.json()
        vu.cle = request.headers.get('Idempotency-Key')
        return HttpResponse.json({ ...CLE_TEL, name: 'Mon téléphone' })
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(renommer('Téléphone de Sam'))
    const feuille = await screen.findByRole('dialog', { name: textes.renommerLEmpreinte('Téléphone de Sam') })
    const champ = within(feuille).getByRole('textbox', { name: textes.nomDeLEmpreinte })
    expect(champ).toHaveValue('Téléphone de Sam')
    await user.clear(champ)
    await user.type(champ, '  Mon téléphone ')
    await user.click(within(feuille).getByRole('button', { name: textes.enregistrer }))

    expect(await screen.findByText(textes.estRenommee('Mon téléphone'))).toHaveRole('status')
    expect(vu.corps).toEqual({ name: 'Mon téléphone' })
    expect(vu.cle).toMatch(/^"[0-9a-f-]{36}"$/)
    expect(lignesDEmpreinte()[0]).toHaveTextContent('Mon téléphone')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('les clés relues après une preuve, revenues après le renommage, ne remettent pas l’ancien nom', async () => {
    apiDuCompte()
    navigateurAvecCles()
    const relecture = relectureEnRetard()
    serveur.use(
      http.delete(`${API}/me/passkeys/:id`, () => reauthentificationRequise()),
      http.patch(`${API}/me/passkeys/:id`, () => HttpResponse.json({ ...CLE_TEL, name: 'Mon téléphone' })),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(retirer('Clé du 12/11/2026'))
    await relecture.lanceeParLaPreuve(user)

    await user.click(renommer('Téléphone de Sam'))
    const feuille = await screen.findByRole('dialog', { name: textes.renommerLEmpreinte('Téléphone de Sam') })
    const champ = within(feuille).getByRole('textbox', { name: textes.nomDeLEmpreinte })
    await user.clear(champ)
    await user.type(champ, 'Mon téléphone')
    await user.click(within(feuille).getByRole('button', { name: textes.enregistrer }))
    await screen.findByText(textes.estRenommee('Mon téléphone'))
    await relecture.revient()
    expect(lignesDEmpreinte()[0]).toHaveTextContent('Mon téléphone')
  })

  it.each([
    ['vide', '   '],
    ['de plus de 40 caractères', 'x'.repeat(41)],
  ])('un nom %s ne part pas : le champ dit pourquoi', async (_cas, nom) => {
    apiDuCompte()
    let renommages = 0
    serveur.use(http.patch(`${API}/me/passkeys/:id`, () => ((renommages += 1), HttpResponse.json(CLE_TEL))))
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(renommer('Téléphone de Sam'))
    const feuille = await screen.findByRole('dialog')
    const champ = within(feuille).getByRole('textbox', { name: textes.nomDeLEmpreinte })
    await user.clear(champ)
    await user.type(champ, nom)
    await user.click(within(feuille).getByRole('button', { name: textes.enregistrer }))
    expect(await within(feuille).findByRole('alert')).toHaveTextContent(textes.nomInvalide)
    expect(champ).toHaveAttribute('aria-invalid', 'true')
    expect(renommages).toBe(0)
  })

  it('un nom que l’API refuse (`422`) : le champ le dit, la feuille reste', async () => {
    apiDuCompte()
    serveur.use(http.patch(`${API}/me/passkeys/:id`, () => refuse(422, 'validation')))
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(renommer('Téléphone de Sam'))
    const feuille = await screen.findByRole('dialog')
    await user.click(within(feuille).getByRole('button', { name: textes.enregistrer }))
    expect(await within(feuille).findByRole('alert')).toHaveTextContent(textes.nomInvalide)
  })
})

describe('ajouter une empreinte', () => {
  it('le défi, l’empreinte, la clé enregistrée : la liste est relue, l’annonce est faite, l’appareil la retient', async () => {
    apiDuCompte({ empreintes: [] })
    const { create } = navigateurAvecCles()
    const vu = { defi: undefined as unknown, cle: null as string | null }
    let empreintes: Empreinte[] = []
    serveur.use(
      http.get(`${API}/me/passkeys`, () => HttpResponse.json({ items: empreintes, next_cursor: null })),
      http.post(`${API}/me/passkey-challenges`, async ({ request }) => ((vu.defi = await request.json()), HttpResponse.json({ options: OPTIONS_DE_CREATION }))),
      http.post(`${API}/me/passkeys`, ({ request }) => {
        vu.cle = request.headers.get('Idempotency-Key')
        empreintes = [CLE_TEL]
        return HttpResponse.json({ id: 'k-tel', name: CLE_TEL.name }, { status: 201 })
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(screen.getByRole('button', { name: textes.enAjouterUne }))

    expect(await screen.findByText(textes.empreinteAjoutee)).toHaveRole('status')
    expect(vu.defi).toEqual({ purpose: 'registration' })
    expect(create).toHaveBeenCalledOnce()
    expect(vu.cle).toMatch(/^"[0-9a-f-]{36}"$/)
    await waitFor(() => expect(lignesDEmpreinte()).toHaveLength(1))
    expect(cleConnueIci()).toBe(true)
  })

  it('sans preuve récente (`403 reauthentification_requise` au défi) : « Prouve que c’est toi », et rien n’est créé', async () => {
    apiDuCompte()
    const { create } = navigateurAvecCles()
    serveur.use(http.post(`${API}/me/passkey-challenges`, () => reauthentificationRequise()))
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(screen.getByRole('button', { name: textes.enAjouterUne }))
    await waitFor(() => expect(prouve()).toHaveFocus())
    expect(create).not.toHaveBeenCalled()
  })

  it('prouvée, puis une panne à l’ajout : l’alerte le dit, le bloc de la preuve s’en va', async () => {
    apiDuCompte()
    navigateurAvecCles()
    let defis = 0
    serveur.use(
      http.post(`${API}/me/passkey-challenges`, async ({ request }) => {
        const { purpose } = (await request.json()) as { purpose: string }
        if (purpose !== 'registration') return HttpResponse.json({ options: OPTIONS_DE_CONNEXION })
        return (defis += 1) === 1 ? reauthentificationRequise() : HttpResponse.json({ options: OPTIONS_DE_CREATION })
      }),
      http.post(`${API}/me/passkeys`, () => refuse(500, 'erreur_interne')),
      http.post(`${API}/me/reauthentication`, () => new HttpResponse(null, { status: 204 })),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(screen.getByRole('button', { name: textes.enAjouterUne }))
    await user.click(await waitFor(() => prouve()))
    await screen.findByRole('button', { name: textes.cEstBienToi })

    await user.click(screen.getByRole('button', { name: textes.enAjouterUne }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: textes.cEstBienToi })).toBeNull()
    expect(screen.queryByText(textes.preuveDemandee)).toBeNull()
  })

  it('l’empreinte annulée : rien ne part, rien ne s’affiche', async () => {
    apiDuCompte()
    const { create } = navigateurAvecCles()
    create.mockImplementation(() => navigateurRefuse('NotAllowedError'))
    let enregistrements = 0
    serveur.use(
      http.post(`${API}/me/passkey-challenges`, () => HttpResponse.json({ options: OPTIONS_DE_CREATION })),
      http.post(`${API}/me/passkeys`, () => ((enregistrements += 1), HttpResponse.json({}, { status: 201 }))),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(screen.getByRole('button', { name: textes.enAjouterUne }))
    await waitFor(() => expect(create).toHaveBeenCalledOnce())
    expect(screen.getByRole('button', { name: textes.enAjouterUne })).not.toHaveAttribute('aria-busy')
    expect(enregistrements).toBe(0)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it.each([
    ['le navigateur l’a déjà (InvalidStateError)', 'navigateur', textes.dejaEnregistree],
    ['l’API l’a déjà (409 cle_deja_enregistree)', 'cle_deja_enregistree', textes.dejaEnregistree],
    ['dix clés déjà (409 trop_de_cles)', 'trop_de_cles', textes.tropDEmpreintes],
  ])('%s : la phrase le dit', async (_cas, refus, phrase) => {
    apiDuCompte()
    const { create } = navigateurAvecCles()
    if (refus === 'navigateur') create.mockImplementation(() => navigateurRefuse('InvalidStateError'))
    serveur.use(
      http.post(`${API}/me/passkey-challenges`, () => HttpResponse.json({ options: OPTIONS_DE_CREATION })),
      http.post(`${API}/me/passkeys`, () => refuse(409, refus)),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(screen.getByRole('button', { name: textes.enAjouterUne }))
    expect(await screen.findByRole('alert')).toHaveTextContent(plain(phrase))
  })
})

const modifier = () => screen.getByRole('button', { name: textes.modifierTonPrenom })

describe('modifier son prénom', () => {
  it('la feuille porte le prénom ; le nouveau part (sans espaces autour) avec une clé d’idempotence ; le bloc et l’annonce suivent', async () => {
    apiDuCompte()
    const vu = { corps: undefined as unknown, cle: null as string | null }
    serveur.use(
      http.patch(`${API}/me`, async ({ request }) => {
        vu.corps = await request.json()
        vu.cle = request.headers.get('Idempotency-Key')
        return HttpResponse.json({ ...SAM, display_name: 'Sam-Léo' })
      }),
    )
    const user = userEvent.setup()
    const { container } = monte()
    await titre()
    expect(modifier()).toHaveTextContent(textes.modifier)
    await user.click(modifier())
    const feuille = await screen.findByRole('dialog', { name: textes.modifierTonPrenom })
    const champ = within(feuille).getByRole('textbox', { name: textes.tonPrenom })
    expect(champ).toHaveValue('Sam')
    expect(champ).toHaveAttribute('autocomplete', 'given-name')
    await verifieAxe(container)
    await user.clear(champ)
    await user.type(champ, '  Sam-Léo ')
    await user.click(within(feuille).getByRole('button', { name: textes.enregistrer }))

    expect(await screen.findByText(textes.prenomChange('Sam-Léo'))).toHaveRole('status')
    expect(vu.corps).toEqual({ display_name: 'Sam-Léo' })
    expect(vu.cle).toMatch(/^"[0-9a-f-]{36}"$/)
    expect(screen.getByRole('img', { name: 'Sam-Léo' })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('un prénom vide ne part pas (il ne se retire pas) : le champ dit pourquoi', async () => {
    apiDuCompte()
    let changements = 0
    serveur.use(http.patch(`${API}/me`, () => ((changements += 1), HttpResponse.json(SAM))))
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(modifier())
    const feuille = await screen.findByRole('dialog')
    const champ = within(feuille).getByRole('textbox', { name: textes.tonPrenom })
    await user.clear(champ)
    await user.type(champ, '   ')
    await user.click(within(feuille).getByRole('button', { name: textes.enregistrer }))
    expect(await within(feuille).findByRole('alert')).toHaveTextContent(plain(textes.prenomRefuse))
    expect(champ).toHaveAttribute('aria-invalid', 'true')
    expect(champ).toHaveFocus()
    expect(changements).toBe(0)
  })

  it('un prénom collé de plus de 30 caractères n’est pas coupé : il ne part pas et le champ le dit ; 30, accents décomposés compris, partent', async () => {
    apiDuCompte()
    const corps: unknown[] = []
    serveur.use(
      http.patch(`${API}/me`, async ({ request }) => {
        corps.push(await request.json())
        return HttpResponse.json(SAM)
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(modifier())
    const feuille = await screen.findByRole('dialog')
    const champ = within(feuille).getByRole('textbox', { name: textes.tonPrenom })
    await user.clear(champ)
    await user.paste("Marie-Bénédicte de La Tour-d'Auvergne")
    expect(champ).toHaveValue("Marie-Bénédicte de La Tour-d'Auvergne")
    await user.click(within(feuille).getByRole('button', { name: textes.enregistrer }))
    expect(await within(feuille).findByRole('alert')).toHaveTextContent(plain(textes.prenomRefuse))
    expect(champ).toHaveFocus()
    expect(corps).toEqual([])

    // L'API compte après NFC : « é » décomposé (e + accent) est un caractère, et ce prénom en a 30.
    const trente = 'Bénédicte-Éléonore de La Croix'.normalize('NFD')
    await user.clear(champ)
    await user.paste(trente)
    await user.click(within(feuille).getByRole('button', { name: textes.enregistrer }))
    await waitFor(() => expect(corps).toEqual([{ display_name: trente }]))
  })

  it('« -\' » n’a que des signes permis mais aucune lettre : la phrase du refus (`422`) dit la règle manquée', async () => {
    apiDuCompte()
    serveur.use(http.patch(`${API}/me`, () => refuse(422, 'donnees_invalides')))
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(modifier())
    const feuille = await screen.findByRole('dialog')
    const champ = within(feuille).getByRole('textbox', { name: textes.tonPrenom })
    await user.clear(champ)
    await user.type(champ, "-'")
    await user.click(within(feuille).getByRole('button', { name: textes.enregistrer }))
    expect(await within(feuille).findByRole('alert')).toHaveTextContent(/au moins une lettre/i)
  })

  it('un prénom que l’API refuse (`422`) : le champ le dit, la feuille reste ; une panne : l’alerte, et le prénom tapé reste', async () => {
    apiDuCompte()
    let reponse = () => refuse(422, 'validation')
    serveur.use(http.patch(`${API}/me`, () => reponse()))
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(modifier())
    const feuille = await screen.findByRole('dialog')
    const champ = within(feuille).getByRole('textbox', { name: textes.tonPrenom })
    await user.clear(champ)
    await user.type(champ, 'Sam2')
    await user.click(within(feuille).getByRole('button', { name: textes.enregistrer }))
    expect(await within(feuille).findByRole('alert')).toHaveTextContent(plain(textes.prenomRefuse))
    expect(champ).toHaveAttribute('aria-invalid', 'true')

    reponse = () => refuse(500, 'erreur_interne')
    await user.click(within(feuille).getByRole('button', { name: textes.enregistrer }))
    expect(await within(feuille).findByRole('alert')).toHaveTextContent(erreurs.serveur)
    expect(champ).toHaveValue('Sam2')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('deux envois du même instant (avant tout rendu) ne changent le prénom qu’une fois', async () => {
    apiDuCompte()
    let changements = 0
    serveur.use(http.patch(`${API}/me`, async () => ((changements += 1), await delay(50), HttpResponse.json(SAM))))
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(modifier())
    const enregistrer = within(await screen.findByRole('dialog')).getByRole('button', { name: textes.enregistrer })
    act(() => {
      enregistrer.click()
      enregistrer.click()
    })
    await screen.findByText(textes.prenomChange('Sam'))
    expect(changements).toBe(1)
  })

  it('sans foyer, l’API refuse de changer le prénom : pas de « Modifier »', async () => {
    apiDuCompte({ moi: { ...SAM, household: null } })
    monte()
    await titre()
    expect(screen.queryByRole('button', { name: textes.modifierTonPrenom })).toBeNull()
  })
})

const INDEX = {
  exported_at: '2026-11-14T23:30:00Z',
  format_version: 1,
  sections: [
    { name: 'donnees', count: 3, href: '/api/v1/me/export/donnees' },
    { name: 'compte', count: 1, href: '/api/v1/me/export/compte' },
  ],
}
const REPAS = (id: number) => ({ table: 'repas', data: { id } })

/** L'export : l'index, puis deux sections, la première en deux pages. Le relevé garde l'adresse de chaque lecture. */
function apiDeLExport() {
  const lectures: string[] = []
  serveur.use(
    http.get(`${API}/me/export`, ({ request }) => (lectures.push(new URL(request.url).pathname), HttpResponse.json(INDEX))),
    http.get(`${API}/me/export/:section`, ({ request, params }) => {
      const { pathname, search } = new URL(request.url)
      lectures.push(pathname + search)
      if (params.section === 'compte') return HttpResponse.json({ section: 'compte', items: [{ email: 'sam@exemple.fr' }], next_cursor: null })
      return new URL(request.url).searchParams.get('cursor') === 'c2'
        ? HttpResponse.json({ section: 'donnees', items: [REPAS(3)], next_cursor: null })
        : HttpResponse.json({ section: 'donnees', items: [REPAS(1), REPAS(2)], next_cursor: 'c2' })
    }),
  )
  return lectures
}

const LECTURE_COMPLETE = ['/api/v1/me/export', '/api/v1/me/export/donnees?limit=500', '/api/v1/me/export/donnees?limit=500&cursor=c2', '/api/v1/me/export/compte?limit=500']

/** Les fichiers que la page fait télécharger (le navigateur de jsdom n'en télécharge aucun) : leur nom et leur contenu. */
function surveilleLesTelechargements() {
  const contenus = new Map<string, Blob>()
  const fichiers: { nom: string; contenu: Blob }[] = []
  let suivant = 0
  Object.assign(URL, {
    createObjectURL: (contenu: Blob) => {
      const adresse = `blob:essai/${(suivant += 1)}`
      contenus.set(adresse, contenu)
      return adresse
    },
    revokeObjectURL: (adresse: string) => contenus.delete(adresse),
  })
  const clic = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    const contenu = contenus.get(this.href)
    if (contenu) fichiers.push({ nom: this.download, contenu })
  })
  onTestFinished(() => {
    clic.mockRestore()
    Reflect.deleteProperty(URL, 'createObjectURL')
    Reflect.deleteProperty(URL, 'revokeObjectURL')
  })
  return fichiers
}

const telecharger = () => screen.getByRole('button', { name: textes.telechargerMesDonnees })

describe('télécharger mes données', () => {
  it('lit l’index, puis chaque section page après page, et en fait un seul fichier JSON, nommé du jour à Paris ; l’annonce le dit', async () => {
    apiDuCompte()
    const lectures = apiDeLExport()
    const fichiers = surveilleLesTelechargements()
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(telecharger())

    expect(await screen.findByText(textes.donneesTelechargees)).toHaveRole('status')
    expect(lectures).toEqual(LECTURE_COMPLETE)
    expect(fichiers.map(({ nom }) => nom)).toEqual(['popote-mes-donnees-2026-11-15.json'])
    expect(fichiers[0]!.contenu.type).toBe('application/json')
    expect(JSON.parse(await fichiers[0]!.contenu.text())).toEqual({
      format_version: 1,
      exported_at: '2026-11-14T23:30:00Z',
      sections: { donnees: [REPAS(1), REPAS(2), REPAS(3)], compte: [{ email: 'sam@exemple.fr' }] },
    })
  })

  it('deux appuis du même instant (avant tout rendu) ne lisent les données qu’une fois ; un second téléchargement relit tout', async () => {
    apiDuCompte()
    const lectures = apiDeLExport()
    const fichiers = surveilleLesTelechargements()
    const user = userEvent.setup()
    monte()
    await titre()
    const bouton = telecharger()
    act(() => {
      bouton.click()
      bouton.click()
    })
    await screen.findByText(textes.donneesTelechargees)
    expect(lectures).toEqual(LECTURE_COMPLETE)
    await user.click(telecharger())
    await waitFor(() => expect(fichiers).toHaveLength(2))
    expect(lectures).toEqual([...LECTURE_COMPLETE, ...LECTURE_COMPLETE])
  })

  it('sans preuve récente : « Prouve que c’est toi » prend le focus ; prouvée, la lecture reprend seule à la page refusée, sans relire le reste, et le focus revient au bouton', async () => {
    apiDuCompte()
    navigateurAvecCles()
    const lectures = apiDeLExport()
    const fichiers = surveilleLesTelechargements()
    let refusee = false
    serveur.use(
      http.get(`${API}/me/export/donnees`, ({ request }) => {
        if (refusee || !new URL(request.url).searchParams.has('cursor')) return
        refusee = true
        lectures.push('refusée')
        return reauthentificationRequise()
      }),
      ...preuveAcceptee(),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(telecharger())

    await waitFor(() => expect(prouve()).toHaveFocus())
    expect(prouve()).toHaveAccessibleDescription(textes.preuvePuisReprise)
    expect(fichiers).toEqual([])
    expect(screen.queryByRole('alert')).toBeNull()

    await user.click(prouve())
    await screen.findByText(textes.donneesTelechargees)
    expect(lectures).toEqual([...LECTURE_COMPLETE.slice(0, 2), 'refusée', ...LECTURE_COMPLETE.slice(2)])
    expect(JSON.parse(await fichiers[0]!.contenu.text()).sections.donnees).toEqual([REPAS(1), REPAS(2), REPAS(3)])
    // La preuve a servi : le bloc s'en va, rien ne dit de recommencer, et le focus qu'il avait ne tombe pas sur la page.
    expect(screen.queryByRole('button', { name: textes.cEstBienToi })).toBeNull()
    expect(screen.queryByText(textes.preuvePuisReprise)).toBeNull()
    expect(telecharger()).toHaveFocus()
  })

  it('prouvée par une clé : Mes empreintes relit les clés, celle qui a servi dit qu’elle vient d’être utilisée', async () => {
    apiDuCompte()
    navigateurAvecCles()
    apiDeLExport()
    surveilleLesTelechargements()
    let prouvee = false
    serveur.use(
      http.get(`${API}/me/export`, () => reauthentificationRequise(), { once: true }),
      http.get(`${API}/me/passkeys`, () => HttpResponse.json({ items: [CLE_TEL, prouvee ? { ...CLE_PC, last_used_at: IL_Y_A(0) } : CLE_PC], next_cursor: null })),
      http.post(`${API}/me/passkey-challenges`, () => HttpResponse.json({ options: OPTIONS_DE_CONNEXION })),
      http.post(`${API}/me/reauthentication`, () => ((prouvee = true), new HttpResponse(null, { status: 204 }))),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(telecharger())
    await waitFor(() => expect(prouve()).toHaveFocus())
    expect(lignesDEmpreinte()[1]).toHaveTextContent(textes.pasEncoreUtilisee)

    await user.click(prouve())
    await screen.findByText(textes.donneesTelechargees)
    await waitFor(() => expect(lignesDEmpreinte()[1]).toHaveTextContent(textes.utilisee(textes.aujourdhui('')).trim()))
  })

  it('prouvée, puis une panne : l’alerte le dit, le bloc de la preuve s’en va, le focus revient au bouton', async () => {
    apiDuCompte()
    navigateurAvecCles()
    apiDeLExport()
    let refusee = false
    serveur.use(
      http.get(`${API}/me/export/compte`, () => {
        if (refusee) return refuse(500, 'erreur_interne')
        refusee = true
        return reauthentificationRequise()
      }),
      ...preuveAcceptee(),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(telecharger())
    await user.click(await waitFor(() => prouve()))

    expect(await screen.findByRole('alert')).toHaveTextContent(erreurs.serveur)
    expect(screen.queryByRole('button', { name: textes.cEstBienToi })).toBeNull()
    expect(screen.queryByText(textes.preuvePuisReprise)).toBeNull()
    expect(telecharger()).toHaveFocus()
  })

  it('prouvée par le code du mail : le téléchargement repris, fini avant que la feuille n’ait fini de descendre, rend le focus au bouton', async () => {
    apiDuCompte()
    apiDeLExport()
    const fichiers = surveilleLesTelechargements()
    serveur.use(
      http.get(`${API}/me/export`, () => reauthentificationRequise(), { once: true }),
      http.post(`${API}/me/reauthentication-codes`, () =>
        HttpResponse.json({ code_request_id: '8f0f3a52-5b0e-4a63-9a5c-0d4b9f0f6c11', expires_in_s: 600, resend_after_s: 60, message: 'x' }, { status: 202 }),
      ),
      http.post(`${API}/me/reauthentication`, () => new HttpResponse(null, { status: 204 })),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(telecharger())
    await user.click(await waitFor(() => prouve()))
    await user.type(await screen.findByRole('textbox', { name: entrer.codeLibelle }), '123456')

    await screen.findByText(textes.donneesTelechargees)
    expect(fichiers).toHaveLength(1)
    expect(telecharger()).toHaveFocus()
  })

  it('une panne : l’alerte le dit, rien n’est téléchargé ; un nouvel appui reprend au même curseur', async () => {
    apiDuCompte()
    const lectures = apiDeLExport()
    const fichiers = surveilleLesTelechargements()
    let pannes = 1
    serveur.use(
      http.get(`${API}/me/export/compte`, () => {
        if (pannes-- <= 0) return
        lectures.push('en panne')
        return refuse(500, 'erreur_interne')
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(telecharger())
    expect(await screen.findByRole('alert')).toHaveTextContent(erreurs.serveur)
    expect(fichiers).toEqual([])

    await user.click(telecharger())
    await screen.findByText(textes.donneesTelechargees)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(lectures).toEqual([...LECTURE_COMPLETE.slice(0, 3), 'en panne', ...LECTURE_COMPLETE.slice(3)])
    expect(fichiers).toHaveLength(1)
  })

  it('une section vide à l’index ne se lit pas : elle est dans le fichier, vide', async () => {
    apiDuCompte()
    const lectures = apiDeLExport()
    const fichiers = surveilleLesTelechargements()
    const vide = { name: 'cook_pause', count: 0, href: '/api/v1/me/export/cook_pause' }
    serveur.use(
      http.get(`${API}/me/export`, ({ request }) => (lectures.push(new URL(request.url).pathname), HttpResponse.json({ ...INDEX, sections: [...INDEX.sections, vide] }))),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(telecharger())

    await screen.findByText(textes.donneesTelechargees)
    expect(lectures).toEqual(LECTURE_COMPLETE)
    expect(JSON.parse(await fichiers[0]!.contenu.text()).sections.cook_pause).toEqual([])
  })

  /** La page `compte` refusée pour trop de demandes, `fois` fois de suite, une seconde à attendre. Le relevé garde l'instant de chaque refus. */
  function limiteLaPageCompte(lectures: string[], fois: number) {
    const instants: number[] = []
    serveur.use(
      http.get(`${API}/me/export/compte`, () => {
        if (fois-- <= 0) return
        lectures.push('limitée')
        instants.push(Date.now())
        return HttpResponse.json({ title: 'x', code: 'trop_de_requetes' }, { status: 429, headers: { ...PROBLEME, 'Retry-After': '1' } })
      }),
    )
    return instants
  }

  it('une page refusée pour trop de demandes se redemande seule, le délai de l’API écoulé : le fichier est complet, sans alerte', async () => {
    apiDuCompte()
    const lectures = apiDeLExport()
    const fichiers = surveilleLesTelechargements()
    const instants = limiteLaPageCompte(lectures, 1)
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(telecharger())

    await screen.findByText(textes.donneesTelechargees, undefined, { timeout: 3000 })
    expect(Date.now() - instants[0]!).toBeGreaterThanOrEqual(1000)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(lectures).toEqual([...LECTURE_COMPLETE.slice(0, 3), 'limitée', ...LECTURE_COMPLETE.slice(3)])
    expect(JSON.parse(await fichiers[0]!.contenu.text()).sections.compte).toEqual([{ email: 'sam@exemple.fr' }])
  })

  it('refusée deux fois de suite pour trop de demandes, la lecture s’arrête et l’alerte dit quand réessayer', async () => {
    apiDuCompte()
    const lectures = apiDeLExport()
    const fichiers = surveilleLesTelechargements()
    const instants = limiteLaPageCompte(lectures, 2)
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(telecharger())

    expect(await screen.findByRole('alert', undefined, { timeout: 3000 })).toHaveTextContent(limite.enUnePhrase(dureeLisible(1)))
    expect(instants[1]! - instants[0]!).toBeGreaterThanOrEqual(1000)
    expect(lectures).toEqual([...LECTURE_COMPLETE.slice(0, 3), 'limitée', 'limitée'])
    expect(fichiers).toEqual([])
  })
})
