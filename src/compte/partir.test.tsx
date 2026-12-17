import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { oublieLaCle } from '../entrer/empreinte'
import { creeRouteur } from '../router'
import { compte as textes } from '../textes/compte'
import { erreurs } from '../textes/erreurs'
import { maintien } from '../textes/maintien'
import { navigation } from '../textes/navigation'
import { today } from '../textes/today'
import { verifieAxe } from '../test/axe'
import { todayState } from '../test/today'
import { navigateurAvecCles, OPTIONS_DE_CONNEXION } from '../test/navigateur-cles'
import { plain } from '../test/plain'
import { DELAI_CONFIRMATION_MS } from '../ui/HoldButton'
import { MotionProvider } from '../ui/MotionProvider'

// Le routeur réel, l'arbre de routes réel et le client réel : seul le réseau (et le navigateur des clés) est simulé.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  serveur.resetHandlers()
  vi.useRealTimers()
  Reflect.deleteProperty(navigator, 'credentials')
  oublieLaCle()
})
afterAll(() => serveur.close())

const API = 'http://localhost:3000/api/v1'
const PROBLEME = { 'Content-Type': 'application/problem+json' }
const refuse = (statut: number, code: string) => HttpResponse.json({ title: 'x', code }, { status: statut, headers: PROBLEME })

const DANS_LE_FOYER = { left_household_at: null, left_reason: null, other_member_first_name: null, scheduled_deletion_at: null }
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam' }, role: 'owner', ...DANS_LE_FOYER }
const MOI = { id: 'p1', first_name: 'Sam', role: 'owner', is_me: true }
const LEA = { id: 'p2', first_name: 'Léa', role: 'member', is_me: false }
const foyer = (...membres: object[]) => ({ id: 'f1', name: 'Foyer de Sam', seats: 2, members: membres })
// Partie le 13 novembre à 11 h (Paris), effacée 720 heures plus tard ; la page est lue deux heures après le départ.
const PARTIE = { left_household_at: '2026-11-13T10:00:00Z', scheduled_deletion_at: '2026-12-13T10:00:00Z' }
const MAINTENANT = new Date('2026-11-13T12:00:00Z')
const sansFoyer = (sortie: object) => ({ ...SAM, household: null, role: null, ...DANS_LE_FOYER, ...sortie })

const PARTIE_AVEC_LEA = sansFoyer({ ...PARTIE, left_reason: 'left', other_member_first_name: 'Léa' })
const depart = () => HttpResponse.json({ left_at: PARTIE.left_household_at, scheduled_deletion_at: PARTIE.scheduled_deletion_at })

/**
 * L'API d'une personne qui prouve par sa clé ; le relevé compte les départs demandés. `reponse` remplace celle du départ. Hors du foyer
 * (un `200`, ou `403 aucun_foyer`), `GET /me` rend `apres` et le foyer rend `403 aucun_foyer`.
 */
function apiDuDepart({
  moi = SAM as object,
  membres = [MOI, LEA] as object[],
  reponse = (): Response | Promise<Response> => depart(),
  apres = PARTIE_AVEC_LEA as object,
} = {}) {
  const vu = { departs: 0, parti: false }
  serveur.use(
    http.get(`${API}/me`, () => HttpResponse.json(vu.parti ? apres : moi)),
    http.get(`${API}/household`, () => (vu.parti ? refuse(403, 'aucun_foyer') : HttpResponse.json(foyer(...membres)))),
    http.get(`${API}/me/sessions`, () => HttpResponse.json({ items: [], next_cursor: null })),
    http.get(`${API}/me/passkeys`, () => HttpResponse.json({ items: [], next_cursor: null })),
    http.post(`${API}/me/passkey-challenges`, () => HttpResponse.json({ options: OPTIONS_DE_CONNEXION })),
    http.post(`${API}/me/reauthentication`, () => new HttpResponse(null, { status: 204 })),
    http.post(`${API}/me/household-departure`, async () => {
      vu.departs += 1
      const rendue = await reponse()
      vu.parti = rendue.ok || rendue.status === 403 && (await rendue.clone().json()).code === 'aucun_foyer'
      return rendue
    }),
  )
  navigateurAvecCles()
  return vu
}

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
  return { queryClient, routeur, ...rendu }
}

const titre = (nom: string) => screen.findByRole('heading', { name: nom, level: 1 })
const effets = () => within(screen.getByRole('list')).getAllByRole('listitem')
const lu = (ligne: readonly string[]) => ligne.join('')
const maintenir = () => screen.getByRole('button', { name: textes.maintiensPourQuitter })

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

describe('/compte/partir : quitter le foyer, ou tout supprimer', () => {
  it('« Quitter Popote » y mène ; l’autre garde le foyer ; chaque choix mène à son écran', async () => {
    apiDuDepart()
    const user = userEvent.setup()
    const { routeur, container } = monte('/compte')
    await user.click(await screen.findByRole('link', { name: textes.quitterPopote }))
    await titre(textes.tuPars)
    expect(routeur.state.location.pathname).toBe('/compte/partir')
    await waitFor(() => expect(document.title).toBe(navigation.titrePartir))
    expect(screen.getByText(textes.dansLesDeuxCas('Léa'))).toBeInTheDocument()
    expect(screen.getByRole('link', { name: `${textes.quitterLeFoyer} ${textes.quitterLeFoyerDetail}` })).toHaveAttribute('href', '/compte/quitter')
    expect(screen.getByRole('link', { name: `${textes.supprimerMonCompte} ${textes.supprimerMonCompteDetail}` })).toHaveAttribute('href', '/compte/supprimer')
    // Les deux chemins vers « Mon compte » mènent à l'écran parent : ni l'un ni l'autre n'est la page courante.
    expect(screen.queryAllByRole('link', { current: 'page' })).toEqual([])
    await verifieAxe(container)

    await user.click(screen.getByRole('link', { name: textes.finalementJeReste }))
    await titre(textes.titre)
    expect(routeur.state.location.pathname).toBe('/compte')
  })

  it('seule dans le foyer : il disparaît avec elle, et seul « Supprimer mon compte » reste', async () => {
    apiDuDepart({ membres: [MOI] })
    monte('/compte/partir')
    await titre(textes.tuPars)
    expect(screen.getByText(plain(textes.seuleDansLeFoyer))).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: new RegExp(textes.quitterLeFoyer) })).toBeNull()
    expect(screen.getByRole('link', { name: new RegExp(textes.supprimerMonCompte) })).toBeInTheDocument()
  })

  it('l’autre sans prénom : « l’autre personne »', async () => {
    apiDuDepart({ membres: [MOI, { ...LEA, first_name: null }] })
    monte('/compte/partir')
    await titre(textes.tuPars)
    expect(screen.getByText(textes.dansLesDeuxCas(null))).toBeInTheDocument()
  })

  it('« Télécharger mes données d’abord » lit l’export (et demande la preuve qu’il exige)', async () => {
    apiDuDepart()
    let lectures = 0
    serveur.use(http.get(`${API}/me/export`, () => ((lectures += 1), refuse(403, 'reauthentification_requise'))))
    const user = userEvent.setup()
    monte('/compte/partir')
    await titre(textes.tuPars)
    await user.click(screen.getByRole('button', { name: textes.telechargerDAbord }))
    await waitFor(() => expect(screen.getByRole('button', { name: textes.prouveQueCEstToi })).toHaveFocus())
    expect(lectures).toBe(1)
  })

  it('sans foyer, « Quitter Popote » mène droit à « Supprimer ton compte » ; l’adresse tapée (ou le retour arrière après un départ), à « /sans-foyer »', async () => {
    apiDuDepart({ moi: sansFoyer({ ...PARTIE, left_reason: 'left' }) })
    const user = userEvent.setup()
    const { routeur } = monte('/compte')
    await user.click(await screen.findByRole('link', { name: textes.quitterPopote }))
    await titre(textes.supprimerTonCompte)
    await routeur.navigate({ to: '/compte/partir' })
    await titre(textes.tuAsQuitteLeFoyer)
    expect(routeur.state.location.pathname).toBe('/sans-foyer')
  })
})

describe('/compte/quitter : ce qui change, la preuve, puis le maintien', () => {
  it('les lignes d’effet disent ce qui se perd, même au retour, et nomment l’autre, qui devient responsable ; avant la preuve, le maintien est en pause', async () => {
    const vu = apiDuDepart()
    const user = userEvent.setup()
    const { routeur, container } = monte('/compte/partir')
    await user.click(await screen.findByRole('link', { name: new RegExp(textes.quitterLeFoyer) }))
    await titre(textes.quitterLeFoyer)
    expect(routeur.state.location.pathname).toBe('/compte/quitter')
    await waitFor(() => expect(document.title).toBe(navigation.titreQuitter))
    expect(effets().map((ligne) => [ligne.querySelector('b')?.textContent, ligne.textContent])).toEqual([
      [textes.tuNeVoisPlus[1], expect.stringContaining(lu(textes.tuNeVoisPlus))],
      ['disparaissent', expect.stringContaining('Tes objectifs et tes repas notés disparaissent, même si tu reviens.')],
      [textes.tonCompteReste[1], expect.stringContaining(lu(textes.tonCompteReste))],
      ['garde', expect.stringContaining(lu(textes.autreGardeTout('Léa', true)))],
      [textes.autrePaieTout('Léa')[1], expect.stringContaining(lu(textes.autrePaieTout('Léa')))],
    ])
    await verifieAxe(container)
    const enPause = screen.getByRole('button', { name: maintien.preuveRequise })
    expect(enPause).toHaveAttribute('aria-disabled', 'true')
    await confirme(enPause)
    expect(vu.departs).toBe(0)
  })

  it('l’autre déjà responsable : elle garde le foyer, sans le devenir', async () => {
    apiDuDepart({ moi: { ...SAM, role: 'member' }, membres: [{ ...MOI, role: 'member' }, { ...LEA, role: 'owner' }] })
    monte('/compte/quitter')
    await titre(textes.quitterLeFoyer)
    expect(effets()[3]).toHaveTextContent(lu(textes.autreGardeTout('Léa', false)))
  })

  it('la preuve faite, le geste part une fois et mène à « /sans-foyer » ; ce que le foyer avait fait lire s’en va', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: MAINTENANT })
    const vu = apiDuDepart()
    const user = userEvent.setup()
    const { routeur, queryClient } = monte('/compte/quitter')
    await titre(textes.quitterLeFoyer)
    await prouve(user)
    await confirme(maintenir())

    await titre(textes.tuAsQuitteLeFoyer)
    expect(routeur.state.location.pathname).toBe('/sans-foyer')
    expect(screen.getByText(textes.depuisPartie('13 novembre', 'Léa', '13 décembre'))).toBeInTheDocument()
    expect(vu.departs).toBe(1)
    expect(queryClient.getQueryCache().getAll().map(({ queryKey }) => queryKey)).toEqual([['moi']])
  })

  it('pendant le départ, un second geste n’en demande pas un autre', async () => {
    const vu = apiDuDepart({
      reponse: async () => {
        await delay(400)
        return depart()
      },
    })
    const user = userEvent.setup()
    monte('/compte/quitter')
    await titre(textes.quitterLeFoyer)
    await prouve(user)
    await confirme(maintenir())
    await waitFor(() => expect(vu.departs).toBe(1))
    const enCours = screen.getByRole('button', { name: textes.tuAsQuitteLeFoyer })
    expect(enCours).toHaveAttribute('aria-disabled', 'true')
    await confirme(enCours)
    await titre(textes.tuAsQuitteLeFoyer)
    expect(vu.departs).toBe(1)
  })

  it('déjà hors du foyer (`403 aucun_foyer` : un départ dont la réponse s’est perdue, ou un retrait) : la page mène à « /sans-foyer »', async () => {
    apiDuDepart({ reponse: () => refuse(403, 'aucun_foyer'), apres: sansFoyer({ ...PARTIE, left_reason: 'removed', other_member_first_name: 'Léa' }) })
    const user = userEvent.setup()
    const { routeur } = monte('/compte/quitter')
    await titre(textes.quitterLeFoyer)
    await prouve(user)
    await confirme(maintenir())
    await titre(textes.tuNEsPlusDansLeFoyer)
    expect(routeur.state.location.pathname).toBe('/sans-foyer')
  })

  it('une preuve expirée (`403 reauthentification_requise`) : la preuve se redemande et prend le focus, rien ne part seul', async () => {
    const vu = apiDuDepart({ reponse: () => refuse(403, 'reauthentification_requise') })
    const user = userEvent.setup()
    const { routeur } = monte('/compte/quitter')
    await titre(textes.quitterLeFoyer)
    await prouve(user)
    await confirme(maintenir())
    const preuve = await screen.findByRole('button', { name: textes.prouveQueCEstToi })
    await waitFor(() => expect(preuve).toHaveFocus())
    expect(preuve).toHaveAccessibleDescription(textes.preuveExpiree)
    expect(screen.getByRole('button', { name: maintien.preuveRequise })).toHaveAttribute('aria-disabled', 'true')
    expect(routeur.state.location.pathname).toBe('/compte/quitter')
    expect(vu.departs).toBe(1)
  })

  it('seule entre-temps (`409 seule_dans_le_foyer`) : le foyer et moi se relisent, et « Tu pars ? » ne lui offre plus que de tout supprimer', async () => {
    let lecturesDeMoi = 0
    const vu = apiDuDepart({
      moi: { ...SAM, role: 'member' },
      membres: [{ ...MOI, role: 'member' }, { ...LEA, role: 'owner' }],
      reponse: () => {
        // Léa est partie de son côté pendant que Sam prouvait : Sam reste seul, et responsable.
        serveur.use(
          http.get(`${API}/me`, () => ((lecturesDeMoi += 1), HttpResponse.json(SAM))),
          http.get(`${API}/household`, () => HttpResponse.json(foyer(MOI))),
        )
        return refuse(409, 'seule_dans_le_foyer')
      },
    })
    const user = userEvent.setup()
    const { routeur, queryClient } = monte('/compte/quitter')
    await titre(textes.quitterLeFoyer)
    await prouve(user)
    await confirme(maintenir())

    await titre(textes.tuPars)
    expect(routeur.state.location.pathname).toBe('/compte/partir')
    expect(screen.getByText(plain(textes.seuleDansLeFoyer))).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: new RegExp(textes.quitterLeFoyer) })).toBeNull()
    expect(screen.getByRole('link', { name: new RegExp(textes.supprimerMonCompte) })).toBeInTheDocument()
    expect(lecturesDeMoi).toBeGreaterThan(0)
    expect(queryClient.getQueryData(['moi'])).toMatchObject({ role: 'owner' })
    expect(vu.departs).toBe(1)
  })

  it('seule entre-temps, la relecture coupée : la page le dit, reste là, et le geste reste possible', async () => {
    apiDuDepart({
      reponse: () => {
        serveur.use(http.get(`${API}/household`, () => HttpResponse.error()))
        return refuse(409, 'seule_dans_le_foyer')
      },
    })
    const user = userEvent.setup()
    const { routeur } = monte('/compte/quitter')
    await titre(textes.quitterLeFoyer)
    await prouve(user)
    await confirme(maintenir())
    expect(await screen.findByRole('alert')).toHaveTextContent(erreurs.reseau)
    expect(routeur.state.location.pathname).toBe('/compte/quitter')
    expect(maintenir()).not.toHaveAttribute('aria-disabled')
  })

  it('le réseau coupé : la page le dit, une seule demande est partie (le départ ne se rejoue pas seul) et le geste reste possible', async () => {
    const vu = apiDuDepart({ reponse: () => HttpResponse.error() })
    const user = userEvent.setup()
    monte('/compte/quitter')
    await titre(textes.quitterLeFoyer)
    await prouve(user)
    await confirme(maintenir())
    expect(await screen.findByRole('alert')).toHaveTextContent(erreurs.reseau)
    expect(vu.departs).toBe(1)
    expect(maintenir()).not.toHaveAttribute('aria-disabled')
  })

  it('seule dans le foyer, l’adresse tapée mène à « Tu pars ? » ; sans foyer, à « /sans-foyer »', async () => {
    apiDuDepart({ membres: [MOI] })
    const { routeur } = monte('/compte/quitter')
    await titre(textes.tuPars)
    expect(routeur.state.location.pathname).toBe('/compte/partir')

    serveur.use(http.get(`${API}/me`, () => HttpResponse.json(sansFoyer({ ...PARTIE, left_reason: 'left' }))))
    const autre = monte('/compte/quitter')
    await waitFor(() => expect(autre.routeur.state.location.pathname).toBe('/sans-foyer'))
  })
})

describe('/sans-foyer : le décompte, puis ce qui reste à faire', () => {
  it('partie : depuis quand, qui garde le foyer, quand le compte s’efface ; la pastille compte les jours', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: MAINTENANT })
    apiDuDepart({ moi: sansFoyer({ ...PARTIE, left_reason: 'left', other_member_first_name: 'Léa' }) })
    const { container } = monte('/sans-foyer')
    await titre(textes.tuAsQuitteLeFoyer)
    await waitFor(() => expect(document.title).toBe(navigation.titreSansFoyer))
    expect(screen.getByText(textes.encoreNJours(30))).toBeInTheDocument()
    expect(screen.getByText(textes.depuisPartie('13 novembre', 'Léa', '13 décembre'))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: textes.telechargerMesDonnees })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: textes.supprimerMaintenant })).toHaveAttribute('href', '/compte/supprimer')
    await verifieAxe(container)
  })

  it('retirée : à la demande de qui ; sans son prénom, la phrase qui le cite tombe', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: MAINTENANT })
    apiDuDepart({ moi: sansFoyer({ ...PARTIE, left_reason: 'removed', other_member_first_name: 'Sam' }) })
    const premiere = monte('/sans-foyer')
    await titre(textes.tuNEsPlusDansLeFoyer)
    expect(screen.getByText(textes.depuisRetiree('13 novembre', 'Sam', '13 décembre'))).toBeInTheDocument()
    premiere.unmount()

    serveur.use(http.get(`${API}/me`, () => HttpResponse.json(sansFoyer({ ...PARTIE, left_reason: 'removed', other_member_first_name: null }))))
    monte('/sans-foyer')
    await titre(textes.tuNEsPlusDansLeFoyer)
    expect(screen.getByText('Depuis le 13 novembre. Ton compte s’efface tout seul le 13 décembre.')).toBeInTheDocument()
  })

  it('le dernier jour entamé compte pour un ; l’effacement passé (la tâche du jour n’est pas encore passée), la pastille tombe', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-13T09:00:00Z') })
    apiDuDepart({ moi: sansFoyer({ ...PARTIE, left_reason: 'left' }) })
    const premiere = monte('/sans-foyer')
    await titre(textes.tuAsQuitteLeFoyer)
    expect(screen.getByText(textes.encoreNJours(1))).toHaveTextContent('Encore 1 jour')
    premiere.unmount()

    vi.setSystemTime(new Date('2026-12-13T10:30:00Z'))
    monte('/sans-foyer')
    await titre(textes.tuAsQuitteLeFoyer)
    expect(screen.queryByText(/^Encore/)).toBeNull()
  })

  it('sans départ connu : le titre seul, et les mêmes gestes', async () => {
    apiDuDepart({ moi: sansFoyer({}) })
    monte('/sans-foyer')
    await titre(textes.tuNAsPasDeFoyer)
    expect(screen.queryByText(/^Depuis/)).toBeNull()
    expect(screen.queryByText(/^Encore/)).toBeNull()
    expect(screen.getByRole('button', { name: textes.telechargerMesDonnees })).toBeInTheDocument()
  })

  it('« J’ai une nouvelle invitation » dit où l’ouvrir', async () => {
    apiDuDepart({ moi: sansFoyer({ ...PARTIE, left_reason: 'left' }) })
    const user = userEvent.setup()
    monte('/sans-foyer')
    await titre(textes.tuAsQuitteLeFoyer)
    const bouton = screen.getByRole('button', { name: textes.nouvelleInvitation })
    expect(bouton).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText(textes.ouvreLeLien)).not.toBeVisible()
    await user.click(bouton)
    expect(bouton).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText(textes.ouvreLeLien)).toBeVisible()
  })

  it('dans un foyer, l’adresse tapée mène à l’accueil', async () => {
    apiDuDepart()
    serveur.use(http.get(`${API}/me/today`, () => HttpResponse.json(todayState())))
    const { routeur } = monte('/sans-foyer')
    await screen.findByRole('heading', { name: today.heading, level: 1 })
    expect(routeur.state.location.pathname).toBe('/')
  })
})
