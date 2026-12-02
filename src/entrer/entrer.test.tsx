import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { creeRouteur } from '../router'
import { entrer } from '../textes/entrer'
import { verifieAxe } from '../test/axe'
import { MotionProvider } from '../ui/MotionProvider'
import { oublieLaDemande } from './demande-de-code'
import { Porte } from './Porte'

// Le routeur réel, l'arbre de routes réel et le client réel : seul le réseau est simulé.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => oublieLaDemande())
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

  it('« trop de demandes » : dit combien de temps attendre, sous le champ', async () => {
    const user = userEvent.setup()
    serveur.use(http.post(`${API}/login-codes`, () => refuse(429, 'trop_de_demandes', { 'Retry-After': '900' })))
    monte('/entrer')
    await user.type(await screen.findByLabelText(entrer.email), 'sam@exemple.fr')
    await user.click(screen.getByRole('button', { name: entrer.continuer }))
    expect(await screen.findByRole('alert')).toHaveTextContent(entrer.tropDeDemandes('15 minutes'))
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

describe('la porte « Content de te revoir » (l’empreinte proposée)', () => {
  function monteLaPorte(entrerAvecEmpreinte: () => void) {
    const racine = createRootRoute({ component: () => <Porte empreinte={{ entrer: entrerAvecEmpreinte }} /> })
    const routeur = createRouter({ routeTree: racine.addChildren([createRoute({ getParentRoute: () => racine, path: '/entrer/code' })]), history: createMemoryHistory({ initialEntries: ['/'] }) })
    return render(
      <QueryClientProvider client={new QueryClient()}>
        <MotionProvider>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>,
    )
  }

  it('propose l’empreinte, sans affirmer qui entre, et garde le chemin du code', async () => {
    const user = userEvent.setup()
    const empreinte = vi.fn<() => void>()
    const { container } = monteLaPorte(empreinte)
    expect(await screen.findByRole('heading', { name: entrer.retourTitre, level: 1 })).toBeInTheDocument()
    expect(screen.getByText(entrer.retourBulle)).toBeInTheDocument()
    expect(screen.queryByLabelText(entrer.email)).toBeNull()
    expect(await verifieAxe(container)).toEqual([])
    await user.click(screen.getByRole('button', { name: entrer.entrerAvecEmpreinte }))
    expect(empreinte).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: entrer.recevoirUnCodeParMail }))
    expect(await screen.findByLabelText(entrer.email)).toBeInTheDocument()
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
    expect(await screen.findByText(entrer.codeJuste)).toBeInTheDocument()
    expect(corps).toEqual({ method: 'email_code', email: 'sam@exemple.fr', code_request_id: DEMANDE.code_request_id, code: '482913' })
    expect(queryClient.getQueryData(['lecture-de-la-personne-d-avant'])).toBeUndefined()
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/accueil'), { timeout: 3000 })
  })

  it('un code collé part aussi, et l’écran retourne à l’adresse demandée', async () => {
    const user = userEvent.setup()
    serveur.use(
      codeAccepte(),
      http.post(`${API}/sessions`, () => HttpResponse.json({ id: 's1' }, { status: 201 })),
      http.get(`${API}/me`, () => HttpResponse.json(MOI)),
    )
    const { routeur } = await versLeCode(user, '/entrer?retour=%2Faccueil%3Fmois%3D11')
    await user.click(champDuCode())
    await user.paste('482 913')
    expect(await screen.findByText(entrer.codeJuste)).toBeInTheDocument()
    await waitFor(() => expect(routeur.state.location.href).toBe('/accueil?mois=11'), { timeout: 3000 })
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
    await screen.findByText(entrer.codeJuste)
    await user.click(screen.getByRole('button', { name: entrer.nouveauCode }))
    expect(demandes).toBe(1)
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/accueil'), { timeout: 3000 })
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
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/accueil'), { timeout: 3000 })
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
    expect(await screen.findByText(entrer.codeJuste)).toBeInTheDocument()
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/accueil'), { timeout: 3000 })
    unmount()
    oublieLaDemande()
    serveur.use(http.get(`${API}/me`, () => refuse(401, 'non_authentifie')))
    await versLeCode(user)
    await user.type(champDuCode(), '482913')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(champDuCode()).toHaveValue('')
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
