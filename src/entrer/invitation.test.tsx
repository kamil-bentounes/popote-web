import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { suitLaSession } from '../etats/session-expiree'
import { oublieLaSession, retiensLaSession } from '../etats/session-vue'
import { creeRouteur } from '../router'
import { compte } from '../textes/compte'
import { entrer } from '../textes/entrer'
import { erreurs } from '../textes/erreurs'
import { invitation as textes } from '../textes/invitation'
import { legalLinks } from '../textes/legal-links'
import { navigation } from '../textes/navigation'
import { verifieAxe } from '../test/axe'
import { plain } from '../test/plain'
import { todayState } from '../test/today'
import { MotionProvider } from '../ui/MotionProvider'
import { jetonDInvitation, oublieLeJeton } from './jeton-d-invitation'

// Le routeur réel, l'arbre de routes réel et le client réel : seul le réseau est simulé.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
// Un rechargement de la page vide la mémoire du module : chaque essai part d'une page neuve.
beforeEach(() => {
  oublieLeJeton()
  serveur.use(
    http.get(`${API}/me/today`, () => HttpResponse.json(todayState())),
    http.get(`${API}/me/goals`, () => HttpResponse.json(SANS_OBJECTIF)),
  )
})
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const API = 'http://localhost:3000/api/v1'
const PROBLEME = { 'Content-Type': 'application/problem+json' }
const JETON = 'Zm9vYmFyLWxpZW4tZGUtbGVh_x-1'
const DU_MAIL = {
  host_first_name: 'Sam',
  host_color_slot: 1,
  invited_first_name: 'Léa',
  expires_at: '2026-11-20T10:00:00Z',
  needs_mail_code: false,
}
const COPIE = { ...DU_MAIL, needs_mail_code: true }
const CODE = { code_request_id: '6d1c9f0e-2b7a-4c55-8e0f-1a2b3c4d5e6f', expires_in_s: 600 }
const AUTRE_CODE = { code_request_id: '0b9e8d7c-6a5f-4e3d-8c2b-1a0f9e8d7c6b', expires_in_s: 600 }
const LEA = { id: 'p2', email: 'lea@exemple.fr', display_name: 'Léa', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const BORNES = { energy_kcal: { min: 1200, max: 4000, step: 50 }, protein_g: { min: 40, max: 250, step: 5 } }
const SANS_OBJECTIF = { bounds: BORNES, current: null, pending: null, latest: null, per_meal: null, first_time: true, effective_from_next: '2026-11-20', version: 'v0' }
const OBJECTIF = { energy_kcal: 2200, protein_g: 150, effective_from: '2026-11-20' }
const AVEC_OBJECTIF = { ...SANS_OBJECTIF, current: OBJECTIF, latest: OBJECTIF, per_meal: { energy_kcal: 770, protein_g: 53 }, first_time: false, version: 'v1' }

const refuse = (statut: number, code: string, entetes: Record<string, string> = {}, extensions: object = {}) =>
  HttpResponse.json({ title: 'x', code, ...extensions }, { status: statut, headers: { ...PROBLEME, ...entetes } })

interface Releve {
  inspections: unknown[]
  codes: unknown[]
  acceptations: unknown[]
}

/** L'API d'une invitation valable ; chaque essai remplace la route qu'il fait échouer. Le relevé garde les corps envoyés. */
function apiDuLien(lien: object = DU_MAIL): Releve {
  const releve: Releve = { inspections: [], codes: [], acceptations: [] }
  serveur.use(
    http.post(`${API}/invitations/inspections`, async ({ request }) => (releve.inspections.push(await request.json()), HttpResponse.json(lien))),
    http.post(`${API}/invitations/codes`, async ({ request }) => (releve.codes.push(await request.json()), HttpResponse.json(CODE, { status: 202 }))),
    http.post(`${API}/invitations/acceptances`, async ({ request }) => (releve.acceptations.push(await request.json()), HttpResponse.json({ id: 's2' }, { status: 201 }))),
    http.get(`${API}/me`, () => HttpResponse.json(LEA)),
  )
  return releve
}

function monte(adresse = `/invitation#${JETON}`) {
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

const rejoindre = () => screen.getByRole('button', { name: textes.rejoindre })
const champDuPrenom = () => screen.getByLabelText(textes.prenom)

describe('le jeton du lien', () => {
  it('part dans le corps de l’inspection, puis quitte l’adresse de la page sans laisser d’entrée dans l’historique', async () => {
    const releve = apiDuLien()
    const { history, queryClient } = monte()
    await screen.findByRole('heading', { name: textes.salut('Léa'), level: 1 })
    expect(releve.inspections).toEqual([{ token: JETON }])
    expect(history.location.pathname).toBe('/invitation')
    expect(history.location.hash).toBe('')
    expect(history.location.href).not.toContain(JETON)
    expect(history.length).toBe(1)
    // Une clé de requête se lit dans les outils du navigateur et dans les journaux d'erreurs : le jeton n'y est jamais.
    expect(JSON.stringify(queryClient.getQueryCache().getAll().map((requete) => requete.queryKey))).not.toContain(JETON)
  })

  it('sans jeton en mémoire (la page rechargée, ou ouverte telle quelle) : le lien ne marche plus, sans rien demander à l’API', async () => {
    const releve = apiDuLien()
    monte('/invitation')
    expect(await screen.findByRole('heading', { name: textes.lienMortTitre, level: 1 })).toBeInTheDocument()
    expect(releve.inspections).toEqual([])
  })

  it('un fragment plus long que ce que l’API lit n’est pas un jeton : rien ne part', async () => {
    const releve = apiDuLien()
    monte(`/invitation#${'a'.repeat(257)}`)
    expect(await screen.findByRole('heading', { name: textes.lienMortTitre, level: 1 })).toBeInTheDocument()
    expect(releve.inspections).toEqual([])
  })

  it('un nouveau lien ouvert dans la même page est inspecté à son tour (l’inspection du précédent ne sert pas)', async () => {
    const releve = apiDuLien()
    const { routeur } = monte()
    await screen.findByRole('heading', { name: textes.salut('Léa') })
    await routeur.navigate({ href: '/invitation#autre-jeton' })
    await waitFor(() => expect(releve.inspections).toEqual([{ token: JETON }, { token: 'autre-jeton' }]))
  })
})

describe('le lien du mail', () => {
  it('salue l’invitée, nomme l’hôte, dit l’adresse vérifiée et propose son prénom, sans violation axe', async () => {
    apiDuLien()
    const { container } = monte()
    expect(await screen.findByRole('heading', { name: textes.salut('Léa'), level: 1 })).toBeInTheDocument()
    expect(screen.getByText(textes.tAttend('Sam'))).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Sam' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Léa' })).toBeInTheDocument()
    expect(screen.getByText(textes.adresseVerifiee)).toBeInTheDocument()
    expect(screen.getByText(textes.parLeLien)).toBeInTheDocument()
    expect(champDuPrenom()).toHaveValue('Léa')
    expect(champDuPrenom()).toHaveAttribute('autocomplete', 'given-name')
    expect(screen.getByText(textes.rienDAutre)).toBeInTheDocument()
    expect(rejoindre()).not.toHaveAttribute('aria-disabled')
    expect(screen.queryByLabelText(entrer.codeLibelle)).toBeNull()
    expect(document.title).toBe(navigation.titreRejoindre)
    expect(await verifieAxe(container)).toEqual([])
  })

  it('l’hôte a sa couleur du foyer, et l’invitée celle qu’elle recevra : la première libre', async () => {
    apiDuLien({ ...DU_MAIL, host_color_slot: 2 })
    monte()
    expect(await screen.findByRole('img', { name: 'Sam' })).toHaveClass('avatar--menthe')
    expect(screen.getByRole('img', { name: 'Léa' }).className).not.toMatch(/avatar--(menthe|ciel|rose|orange|lilas)/)
  })

  it('un hôte en jaune laisse le menthe à l’invitée', async () => {
    apiDuLien()
    monte()
    expect((await screen.findByRole('img', { name: 'Sam' })).className).not.toMatch(/avatar--(menthe|ciel|rose|orange|lilas)/)
    expect(screen.getByRole('img', { name: 'Léa' })).toHaveClass('avatar--menthe')
  })

  it('mène à la confidentialité et aux conditions avant de rejoindre', async () => {
    apiDuLien()
    monte()
    await screen.findByRole('heading', { name: textes.salut('Léa') })
    expect(screen.getByRole('link', { name: legalLinks.privacy })).toHaveAttribute('href', '/confidentialite')
    expect(screen.getByRole('link', { name: legalLinks.terms })).toHaveAttribute('href', '/conditions')
    expect(screen.getByRole('link', { name: legalLinks.terms }).closest('[data-entree]')).not.toBeNull()
  })

  it('le prénom corrigé part avec l’acceptation ; puis la fête, et la bienvenue (l’empreinte se saute sans clés d’accès)', async () => {
    const user = userEvent.setup()
    const releve = apiDuLien()
    const { history } = monte()
    await screen.findByRole('heading', { name: textes.salut('Léa') })
    await user.clear(champDuPrenom())
    await user.type(champDuPrenom(), '  Léonie ')
    await user.click(rejoindre())
    expect(await screen.findByRole('button', { name: textes.teVoila })).toBeInTheDocument()
    expect(await screen.findByText(plain(textes.teVoila), { selector: 'output' })).toBeInTheDocument()
    expect(releve.acceptations).toEqual([{ token: JETON, first_name: 'Léonie' }])
    expect(await screen.findByRole('heading', { name: textes.bienvenue('Léa'), level: 1 }, { timeout: 4000 })).toBeInTheDocument()
    expect(history.location.pathname).toBe('/bienvenue')
  })

  it('un prénom laissé vide ne part pas : l’API garde celui de l’invitation', async () => {
    const user = userEvent.setup()
    const releve = apiDuLien()
    monte()
    await screen.findByRole('heading', { name: textes.salut('Léa') })
    await user.clear(champDuPrenom())
    await user.type(champDuPrenom(), '   ')
    await user.click(rejoindre())
    await screen.findByRole('button', { name: textes.teVoila })
    expect(releve.acceptations).toEqual([{ token: JETON }])
  })

  it('Entrée dans le champ du prénom rejoint aussi, et un second appui pendant l’envoi ne renvoie rien', async () => {
    const user = userEvent.setup()
    const releve = apiDuLien()
    serveur.use(
      http.post(`${API}/invitations/acceptances`, async ({ request }) => {
        releve.acceptations.push(await request.json())
        await new Promise((fin) => setTimeout(fin, 100))
        return HttpResponse.json({ id: 's2' }, { status: 201 })
      }),
    )
    monte()
    await screen.findByRole('heading', { name: textes.salut('Léa') })
    await user.type(champDuPrenom(), '{Enter}')
    await user.click(rejoindre())
    await screen.findByRole('button', { name: textes.teVoila })
    expect(releve.acceptations).toHaveLength(1)
  })

  it('la réussite vide le cache (rien de la page d’avant ne reste) et oublie le jeton', async () => {
    const user = userEvent.setup()
    apiDuLien()
    const { queryClient, routeur } = monte()
    await screen.findByRole('heading', { name: textes.salut('Léa') })
    queryClient.setQueryData(['budget'], { secret: true })
    await user.click(rejoindre())
    await screen.findByRole('button', { name: textes.teVoila })
    expect(queryClient.getQueryData(['budget'])).toBeUndefined()
    await screen.findByRole('heading', { name: textes.bienvenue('Léa') }, { timeout: 4000 })
    await routeur.navigate({ to: '/invitation' })
    expect(await screen.findByRole('heading', { name: textes.lienMortTitre })).toBeInTheDocument()
  })

  it('le réseau coupé pendant l’acceptation, mais passée (une session dans un foyer, et le lien a servi) : c’est une réussite', async () => {
    const user = userEvent.setup()
    apiDuLien()
    monte()
    await screen.findByRole('heading', { name: textes.salut('Léa') })
    serveur.use(
      http.post(`${API}/invitations/acceptances`, () => HttpResponse.error()),
      http.post(`${API}/invitations/inspections`, () => refuse(410, 'invitation_utilisee')),
    )
    await user.click(rejoindre())
    expect(await screen.findByRole('button', { name: textes.teVoila })).toBeInTheDocument()
  })

  it('le réseau coupé, déjà connectée dans un foyer, mais le lien toujours valable : l’acceptation n’est pas passée', async () => {
    const user = userEvent.setup()
    apiDuLien()
    monte()
    await screen.findByRole('heading', { name: textes.salut('Léa') })
    serveur.use(http.post(`${API}/invitations/acceptances`, () => HttpResponse.error()))
    await user.click(rejoindre())
    expect(await screen.findByRole('alert')).toHaveTextContent(erreurs.reseau)
    expect(screen.queryByRole('button', { name: textes.teVoila })).toBeNull()
  })

  it('le réseau coupé, et pas de session : la phrase commune, et le bouton rejoint encore', async () => {
    const user = userEvent.setup()
    const releve = apiDuLien()
    serveur.use(
      http.post(`${API}/invitations/acceptances`, () => HttpResponse.error()),
      http.get(`${API}/me`, () => refuse(401, 'non_authentifie')),
    )
    monte()
    await screen.findByRole('heading', { name: textes.salut('Léa') })
    await user.click(rejoindre())
    expect(await screen.findByRole('alert')).toHaveTextContent(erreurs.reseau)
    serveur.use(http.post(`${API}/invitations/acceptances`, async ({ request }) => (releve.acceptations.push(await request.json()), HttpResponse.json({ id: 's2' }, { status: 201 }))))
    await user.click(rejoindre())
    expect(await screen.findByRole('button', { name: textes.teVoila })).toBeInTheDocument()
  })

  it('le réseau coupé pendant l’acceptation ET sa vérification, puis l’essai suivant apprend que le lien a servi : passée, c’est une réussite', async () => {
    const user = userEvent.setup()
    apiDuLien()
    monte()
    await screen.findByRole('heading', { name: textes.salut('Léa') })
    serveur.use(
      http.post(`${API}/invitations/acceptances`, () => HttpResponse.error()),
      http.post(`${API}/invitations/inspections`, () => HttpResponse.error()),
      http.get(`${API}/me`, () => HttpResponse.error()),
    )
    await user.click(rejoindre())
    expect(await screen.findByRole('alert')).toHaveTextContent(erreurs.reseau)
    serveur.use(
      http.post(`${API}/invitations/acceptances`, () => refuse(410, 'invitation_utilisee')),
      http.get(`${API}/me`, () => HttpResponse.json(LEA)),
    )
    await user.click(rejoindre())
    expect(await screen.findByRole('button', { name: textes.teVoila })).toBeInTheDocument()
  })

  it('le réseau coupé, puis le lien a servi, sans session dans un foyer : le lien ne marche plus', async () => {
    const user = userEvent.setup()
    apiDuLien()
    serveur.use(
      http.post(`${API}/invitations/acceptances`, () => HttpResponse.error()),
      http.get(`${API}/me`, () => refuse(401, 'non_authentifie')),
    )
    monte()
    await screen.findByRole('heading', { name: textes.salut('Léa') })
    await user.click(rejoindre())
    expect(await screen.findByRole('alert')).toHaveTextContent(erreurs.reseau)
    serveur.use(http.post(`${API}/invitations/acceptances`, () => refuse(410, 'invitation_utilisee')))
    await user.click(rejoindre())
    expect(await screen.findByRole('heading', { name: textes.lienMortTitre, level: 1 })).toBeInTheDocument()
  })

  it('« trop de demandes » : le temps à attendre, annoncé', async () => {
    const user = userEvent.setup()
    apiDuLien()
    serveur.use(http.post(`${API}/invitations/acceptances`, () => refuse(429, 'trop_de_requetes', { 'Retry-After': '900' })))
    monte()
    await screen.findByRole('heading', { name: textes.salut('Léa') })
    await user.click(rejoindre())
    expect(await screen.findByRole('alert')).toHaveTextContent(entrer.tropDeDemandes('15 minutes'))
  })

  it('une panne de l’API : la phrase commune, jamais le détail du serveur', async () => {
    const user = userEvent.setup()
    apiDuLien()
    serveur.use(http.post(`${API}/invitations/acceptances`, () => refuse(503, 'service_indisponible', { 'Retry-After': '2' }, { detail: 'pool épuisé' })))
    monte()
    await screen.findByRole('heading', { name: textes.salut('Léa') })
    await user.click(rejoindre())
    const alerte = await screen.findByRole('alert')
    expect(alerte).toHaveTextContent('Popote est momentanément indisponible.')
    expect(alerte).not.toHaveTextContent('pool')
  })

  it('un prénom que l’API refuse : l’erreur est sous le champ, liée à lui, et le focus y revient', async () => {
    const user = userEvent.setup()
    apiDuLien()
    serveur.use(
      http.post(`${API}/invitations/acceptances`, () =>
        HttpResponse.json(
          { title: 'x', code: 'donnees_invalides', errors: [{ message: 'Un prénom : …', pointer: '/first_name', parameter: null }] },
          { status: 422, headers: PROBLEME },
        ),
      ),
    )
    monte()
    await screen.findByRole('heading', { name: textes.salut('Léa') })
    await user.clear(champDuPrenom())
    await user.type(champDuPrenom(), 'L3a')
    await user.click(rejoindre())
    expect(await screen.findByRole('alert')).toHaveTextContent(plain(textes.prenomRefuse))
    expect(champDuPrenom()).toHaveAttribute('aria-invalid', 'true')
    expect(champDuPrenom()).toHaveFocus()
    await user.type(champDuPrenom(), 'x')
    expect(champDuPrenom()).not.toHaveAttribute('aria-invalid')
  })

  it('« -\' » n’a que des signes permis mais aucune lettre : la phrase du refus (`422`) dit la règle manquée', async () => {
    const user = userEvent.setup()
    apiDuLien()
    serveur.use(
      http.post(`${API}/invitations/acceptances`, () =>
        HttpResponse.json(
          { title: 'x', code: 'donnees_invalides', errors: [{ message: 'Un prénom : …', pointer: '/first_name', parameter: null }] },
          { status: 422, headers: PROBLEME },
        ),
      ),
    )
    monte()
    await screen.findByRole('heading', { name: textes.salut('Léa') })
    await user.clear(champDuPrenom())
    await user.type(champDuPrenom(), "-'")
    await user.click(rejoindre())
    expect(await screen.findByRole('alert')).toHaveTextContent(/au moins une lettre/i)
  })

  it('un prénom de plus de 30 caractères (la limite de l’API) n’est pas coupé : il ne part pas, et le champ le dit', async () => {
    const user = userEvent.setup()
    const releve = apiDuLien()
    monte()
    await screen.findByRole('heading', { name: textes.salut('Léa') })
    await user.clear(champDuPrenom())
    await user.paste("Marie-Bénédicte de La Tour-d'Auvergne")
    expect(champDuPrenom()).toHaveValue("Marie-Bénédicte de La Tour-d'Auvergne")
    await user.click(rejoindre())
    expect(champDuPrenom()).toHaveAccessibleDescription(textes.prenomRefuse)
    expect(champDuPrenom()).toHaveFocus()
    expect(releve.acceptations).toEqual([])

    await user.clear(champDuPrenom())
    await user.type(champDuPrenom(), 'Marie-Bénédicte')
    await user.click(rejoindre())
    await waitFor(() => expect(releve.acceptations).toEqual([{ token: JETON, first_name: 'Marie-Bénédicte' }]))
  })

  it('sans prénom d’invitée ni d’hôte : le salut seul, une place libre, et aucune phrase sur l’hôte', async () => {
    apiDuLien({ ...DU_MAIL, host_first_name: null, host_color_slot: null, invited_first_name: null })
    monte()
    expect(await screen.findByRole('heading', { name: textes.salut(null), level: 1 })).toBeInTheDocument()
    expect(screen.queryByText(/t’attend en cuisine/)).toBeNull()
    expect(champDuPrenom()).toHaveValue('')
  })
})

describe('le lien copié par l’hôte (avec code)', () => {
  it('demande le code à l’ouverture, dit où il part, et le bouton attend les six chiffres', async () => {
    const user = userEvent.setup()
    const releve = apiDuLien(COPIE)
    const { container } = monte()
    await screen.findByRole('heading', { name: textes.salut('Léa') })
    expect(releve.codes).toEqual([{ token: JETON }])
    expect(screen.getByText(textes.codePart)).toBeInTheDocument()
    expect(screen.getByText(textes.ouTuAsRecu)).toBeInTheDocument()
    expect(screen.queryByText(textes.adresseVerifiee)).toBeNull()
    expect(screen.queryByText(textes.rienDAutre)).toBeNull()
    expect(rejoindre()).toHaveAttribute('aria-disabled', 'true')
    await user.click(rejoindre())
    expect(releve.acceptations).toEqual([])
    await user.type(screen.getByLabelText(entrer.codeLibelle), '48291')
    expect(rejoindre()).toHaveAttribute('aria-disabled', 'true')
    await user.type(screen.getByLabelText(entrer.codeLibelle), '3')
    expect(rejoindre()).not.toHaveAttribute('aria-disabled')
    expect(await verifieAxe(container)).toEqual([])
    await user.click(rejoindre())
    await screen.findByRole('button', { name: textes.teVoila })
    expect(releve.acceptations).toEqual([{ token: JETON, first_name: 'Léa', code_request_id: CODE.code_request_id, code: '482913' }])
  })

  it('un code refusé : les cases le disent, se vident, et « Recevoir un nouveau code » en demande un, qui part avec l’essai suivant', async () => {
    // Seule l'horloge est simulée : les minuteurs restent réels pour la saisie et les requêtes.
    vi.useFakeTimers({ toFake: ['Date'] })
    onTestFinished(() => void vi.useRealTimers())
    const user = userEvent.setup()
    const releve = apiDuLien(COPIE)
    serveur.use(http.post(`${API}/invitations/acceptances`, async ({ request }) => (releve.acceptations.push(await request.json()), refuse(401, 'code_incorrect'))))
    monte()
    await screen.findByRole('heading', { name: textes.salut('Léa') })
    await user.type(screen.getByLabelText(entrer.codeLibelle), '000000')
    await user.click(rejoindre())
    expect(await screen.findByText(entrer.codeRefuse)).toBeInTheDocument()
    // L'API ne remplace pas un code de moins de 60 s : le bouton attend la fin de la minute, comptée depuis la demande du code.
    expect(screen.getByRole('button', { name: entrer.nouveauCodeDans(60) })).toHaveAttribute('aria-disabled', 'true')
    vi.setSystemTime(Date.now() + 60_000)
    expect(screen.getByLabelText(entrer.codeLibelle)).toHaveAttribute('aria-invalid', 'true')
    serveur.use(
      http.post(`${API}/invitations/codes`, async ({ request }) => (releve.codes.push(await request.json()), HttpResponse.json(AUTRE_CODE, { status: 202 }))),
      http.post(`${API}/invitations/acceptances`, async ({ request }) => (releve.acceptations.push(await request.json()), HttpResponse.json({ id: 's2' }, { status: 201 }))),
    )
    await user.click(await screen.findByRole('button', { name: entrer.nouveauCode }))
    expect(await screen.findByText(entrer.nouveauCodeParti)).toBeInTheDocument()
    expect(releve.codes).toHaveLength(2)
    expect(screen.getByLabelText(entrer.codeLibelle)).toHaveValue('')
    await user.type(screen.getByLabelText(entrer.codeLibelle), '482913')
    await user.click(rejoindre())
    await screen.findByRole('button', { name: textes.teVoila })
    expect(releve.acceptations.at(-1)).toEqual({ token: JETON, first_name: 'Léa', code_request_id: AUTRE_CODE.code_request_id, code: '482913' })
  })

  it('le code demandé à l’ouverture est refusé faute de lien (échu entre-temps) : le lien ne marche plus', async () => {
    apiDuLien(COPIE)
    serveur.use(http.post(`${API}/invitations/codes`, () => refuse(410, 'invitation_expiree')))
    monte()
    expect(await screen.findByRole('heading', { name: textes.lienMortTitre })).toBeInTheDocument()
  })
})

describe('les liens qui ne mènent plus au foyer', () => {
  it.each([
    [404, 'invitation_inconnue'],
    [410, 'invitation_utilisee'],
    [410, 'invitation_revoquee'],
  ])('%i %s : « Ce lien ne marche plus », et seul « J’ai déjà un compte », vers la porte', async (statut, code) => {
    const user = userEvent.setup()
    serveur.use(
      http.post(`${API}/invitations/inspections`, () => refuse(statut, code, {}, { host_first_name: 'Sam' })),
      // La porte demande la session : sans compte, elle s'ouvre.
      http.get(`${API}/me`, () => refuse(401, 'non_authentifie')),
    )
    const { history, container } = monte()
    expect(await screen.findByRole('heading', { name: textes.lienMortTitre, level: 1 })).toBeInTheDocument()
    expect(screen.getByText(textes.lienMortTexte)).toBeInTheDocument()
    // Un lien remplacé par « Copier le lien » vient du mail : y renvoyer tournerait en rond.
    expect(screen.queryByText(/depuis ton mail/)).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    expect(await verifieAxe(container)).toEqual([])
    await user.click(screen.getByRole('link', { name: textes.dejaUnCompte }))
    await waitFor(() => expect(history.location.pathname).toBe('/entrer'))
  })

  it('échu sans prénom d’hôte (l’hôte est parti) : personne à prévenir, le lien ne marche plus', async () => {
    serveur.use(http.post(`${API}/invitations/inspections`, () => refuse(410, 'invitation_expiree')))
    monte()
    expect(await screen.findByRole('heading', { name: textes.lienMortTitre, level: 1 })).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('le lien utilisé dans un autre onglet entre l’ouverture et l’appui : le lien ne marche plus', async () => {
    const user = userEvent.setup()
    apiDuLien()
    serveur.use(http.post(`${API}/invitations/acceptances`, () => refuse(410, 'invitation_utilisee')))
    monte()
    await screen.findByRole('heading', { name: textes.salut('Léa') })
    await user.click(rejoindre())
    expect(await screen.findByRole('heading', { name: textes.lienMortTitre, level: 1 })).toBeInTheDocument()
  })

  it('l’inspection en panne : l’écran d’erreur commun, et « Réessayer » rejoue avec le même jeton', async () => {
    const user = userEvent.setup()
    const releve = apiDuLien()
    let pannes = 1
    serveur.use(
      http.post(`${API}/invitations/inspections`, async ({ request }) => {
        releve.inspections.push(await request.json())
        return pannes-- > 0 ? refuse(500, 'erreur_interne') : HttpResponse.json(DU_MAIL)
      }),
    )
    monte()
    await user.click(await screen.findByRole('button', { name: 'Réessayer' }))
    expect(await screen.findByRole('heading', { name: textes.salut('Léa') })).toBeInTheDocument()
    expect(releve.inspections).toEqual([{ token: JETON }, { token: JETON }])
  })
})

describe('une session ouverte sur cet appareil', () => {
  beforeEach(() => retiensLaSession())
  afterEach(() => oublieLaSession())

  it('sans jeton (le retour depuis la bienvenue, l’adresse tapée) : elle rentre dans l’appli, sans « Ce lien ne marche plus »', async () => {
    const releve = apiDuLien()
    const { routeur } = monte('/invitation')
    expect(await screen.findByRole('heading', { name: 'Aujourd’hui', level: 1 })).toBeInTheDocument()
    expect(routeur.state.location.href).toBe('/')
    expect(screen.queryByRole('heading', { name: textes.lienMortTitre })).toBeNull()
    expect(releve.inspections).toEqual([])
  })

  it('le lien déjà utilisé : elle rentre dans l’appli de même', async () => {
    apiDuLien()
    serveur.use(http.post(`${API}/invitations/inspections`, () => refuse(410, 'invitation_utilisee')))
    const { routeur } = monte()
    expect(await screen.findByRole('heading', { name: 'Aujourd’hui', level: 1 })).toBeInTheDocument()
    expect(routeur.state.location.href).toBe('/')
  })

  it('un compte sans foyer devant un lien mort : il le lit, l’invitation est son chemin vers un foyer', async () => {
    const releve = apiDuLien()
    serveur.use(http.get(`${API}/me`, () => HttpResponse.json({ ...LEA, household: null })))
    const { routeur } = monte('/invitation')
    expect(await screen.findByRole('heading', { name: textes.lienMortTitre, level: 1 })).toBeInTheDocument()
    expect(routeur.state.location.href).toBe('/invitation')
    expect(releve.inspections).toEqual([])
  })

  it('fermée depuis (401) : le lien mort se dit, comme sans session', async () => {
    serveur.use(http.get(`${API}/me`, () => refuse(401, 'session_fermee')))
    monte('/invitation')
    expect(await screen.findByRole('heading', { name: textes.lienMortTitre, level: 1 })).toBeInTheDocument()
  })

  it('ouvert dans une page dont la session a été fermée depuis (retirée du foyer) : l’invitation s’ouvre, sans renvoyer à « Entrer »', async () => {
    let fermee = false
    apiDuLien()
    serveur.use(http.get(`${API}/me`, () => (fermee ? refuse(401, 'session_fermee') : HttpResponse.json({ ...LEA, household: null }))))
    const { queryClient, routeur, history } = monte('/sans-foyer')
    onTestFinished(suitLaSession({ queryClient, routeur }))
    await screen.findByRole('heading', { name: compte.tuNAsPasDeFoyer, level: 1 })

    fermee = true
    history.push(`/invitation#${JETON}`)
    await screen.findByRole('heading', { name: textes.salut('Léa'), level: 1 })
    expect(routeur.state.location.href).toBe('/invitation')
  })

  it('un compte sans foyer (parti, ou retiré) ouvre un lien valable : il peut rejoindre, avec la note de la spec telle quelle', async () => {
    apiDuLien()
    serveur.use(http.get(`${API}/me`, () => HttpResponse.json({ ...LEA, household: null })))
    monte()
    await screen.findByRole('heading', { name: textes.salut('Léa'), level: 1 })
    expect(screen.getByRole('button', { name: textes.rejoindre })).toBeInTheDocument()
    expect(screen.getByText(textes.rienDAutre)).toBeInTheDocument()
  })
})

describe('le lien échu', () => {
  /** L'inspection dit le lien échu, avec le prénom de l'hôte ; la demande d'un nouveau lien rend toujours `202`. */
  function apiDuLienEchu(): unknown[] {
    const demandes: unknown[] = []
    serveur.use(
      http.post(`${API}/invitations/inspections`, () => refuse(410, 'invitation_expiree', {}, { host_first_name: 'Sam' })),
      http.post(`${API}/invitations/renewal-requests`, async ({ request }) => {
        demandes.push(await request.json())
        return HttpResponse.json({ message: 'Si ce lien existe, la personne qui t’a invité le sait.' }, { status: 202 })
      }),
      http.get(`${API}/me`, () => refuse(401, 'non_authentifie')),
    )
    return demandes
  }

  const demander = () => screen.getByRole('button', { name: textes.demanderUnNouveauLien })

  it('dit qu’il a expiré et qui peut le renvoyer, sans violation axe ; « J’ai déjà un compte » mène à la porte', async () => {
    const user = userEvent.setup()
    apiDuLienEchu()
    const { history, container } = monte()
    expect(await screen.findByRole('heading', { name: textes.lienEchuTitre, level: 1 })).toBeInTheDocument()
    expect(screen.getByText(plain(textes.lienEchuTexte('Sam')))).toBeInTheDocument()
    expect(demander()).toBeInTheDocument()
    expect(await verifieAxe(container)).toEqual([])
    await user.click(screen.getByRole('link', { name: textes.dejaUnCompte }))
    await waitFor(() => expect(history.location.pathname).toBe('/entrer'))
  })

  it('« Demander un nouveau lien » envoie le jeton une seule fois, même appuyé deux fois ; puis « Demande envoyée à Sam » prend le focus, et le jeton est oublié', async () => {
    const user = userEvent.setup()
    const demandes = apiDuLienEchu()
    monte()
    await screen.findByRole('heading', { name: textes.lienEchuTitre })
    await user.dblClick(demander())
    const envoyee = await screen.findByText(textes.demandeEnvoyee('Sam'))
    await waitFor(() => expect(envoyee).toHaveFocus())
    expect(screen.queryByRole('button', { name: textes.demanderUnNouveauLien })).toBeNull()
    expect(demandes).toEqual([{ token: JETON }])
    expect(jetonDInvitation()).toBeUndefined()
  })

  it('« trop de demandes » : le temps à attendre, et le bouton reste', async () => {
    const user = userEvent.setup()
    apiDuLienEchu()
    serveur.use(http.post(`${API}/invitations/renewal-requests`, () => refuse(429, 'trop_de_requetes', { 'Retry-After': '900' })))
    monte()
    await screen.findByRole('heading', { name: textes.lienEchuTitre })
    await user.click(demander())
    expect(await screen.findByRole('alert')).toHaveTextContent(entrer.tropDeDemandes('15 minutes'))
    expect(demander()).toHaveFocus()
  })

  it('une panne : la phrase commune, et un nouvel appui redemande avec le même jeton', async () => {
    const user = userEvent.setup()
    const demandes = apiDuLienEchu()
    let pannes = 1
    serveur.use(
      http.post(`${API}/invitations/renewal-requests`, async ({ request }) => {
        demandes.push(await request.json())
        return pannes-- > 0 ? refuse(500, 'erreur_interne') : HttpResponse.json({ message: 'x' }, { status: 202 })
      }),
    )
    monte()
    await screen.findByRole('heading', { name: textes.lienEchuTitre })
    await user.click(demander())
    expect(await screen.findByRole('alert')).toHaveTextContent(erreurs.serveur)
    await user.click(demander())
    expect(await screen.findByText(textes.demandeEnvoyee('Sam'))).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(demandes).toEqual([{ token: JETON }, { token: JETON }])
  })

  it('échu entre l’ouverture et l’appui sur « Rejoindre » : l’écran du lien échu, son titre prend le focus, et la demande part avec le jeton', async () => {
    const user = userEvent.setup()
    const demandes = apiDuLienEchu()
    apiDuLien()
    serveur.use(http.post(`${API}/invitations/acceptances`, () => refuse(410, 'invitation_expiree', {}, { host_first_name: 'Sam' })))
    monte()
    await screen.findByRole('heading', { name: textes.salut('Léa') })
    await user.click(rejoindre())
    const titre = await screen.findByRole('heading', { name: textes.lienEchuTitre, level: 1 })
    expect(titre).toHaveFocus()
    await user.click(demander())
    await screen.findByText(textes.demandeEnvoyee('Sam'))
    expect(demandes).toEqual([{ token: JETON }])
  })
})

describe('les refus de l’acceptation', () => {
  async function accepteAvecLeRefus(code: string) {
    const user = userEvent.setup()
    apiDuLien()
    serveur.use(http.post(`${API}/invitations/acceptances`, () => refuse(409, code)))
    const monde = monte()
    await screen.findByRole('heading', { name: textes.salut('Léa') })
    await user.click(rejoindre())
    return { user, ...monde }
  }

  it('un compte existe déjà pour cette adresse : le dire, et « Entrer » mène à la porte', async () => {
    const { user, history, container } = await accepteAvecLeRefus('compte_existant')
    // L'écran a remplacé le formulaire sous le focus : le titre le prend.
    expect(await screen.findByRole('heading', { name: textes.compteExistantTitre, level: 1 })).toHaveFocus()
    expect(screen.getByText(textes.compteExistantTexte)).toBeInTheDocument()
    expect(await verifieAxe(container)).toEqual([])
    await user.click(screen.getByRole('link', { name: entrer.entrer }))
    await waitFor(() => expect(history.location.pathname).toBe('/entrer'))
  })

  it('déjà dans un foyer : quitter d’abord celui-là pour rejoindre celui de l’hôte', async () => {
    const { user, history } = await accepteAvecLeRefus('deja_dans_un_foyer')
    expect(await screen.findByRole('heading', { name: textes.dejaDansUnFoyerTitre, level: 1 })).toBeInTheDocument()
    expect(screen.getByText(textes.dejaDansUnFoyerTexte('Sam'))).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: textes.retourAccueil }))
    await waitFor(() => expect(history.location.pathname).toBe('/'))
  })

  it('le foyer est complet : le dire, et seul « J’ai déjà un compte »', async () => {
    await accepteAvecLeRefus('foyer_complet')
    expect(await screen.findByRole('heading', { name: textes.foyerComplet, level: 1 })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: textes.dejaUnCompte })).toBeInTheDocument()
  })

  it('une session ouverte sur un autre compte : ce lien n’est pas pour lui', async () => {
    await accepteAvecLeRefus('session_differente')
    expect(await screen.findByRole('heading', { name: textes.autreCompteTitre, level: 1 })).toBeInTheDocument()
    expect(screen.getByText(textes.autreCompteTexte)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: textes.retourAccueil })).toBeInTheDocument()
  })
})

describe('deux onglets sur le même lien', () => {
  it('chacun garde le jeton qu’il a lu : le second, après l’arrivée par le premier, apprend que le lien a servi', async () => {
    const user = userEvent.setup()
    const releve = apiDuLien()
    let utilise = false
    serveur.use(
      http.post(`${API}/invitations/acceptances`, async ({ request }) => {
        releve.acceptations.push(await request.json())
        if (utilise) return refuse(410, 'invitation_utilisee')
        utilise = true
        return HttpResponse.json({ id: 's2' }, { status: 201 })
      }),
    )
    const premier = monte()
    const second = monte()
    await waitFor(() => expect(screen.getAllByRole('heading', { name: textes.salut('Léa') })).toHaveLength(2))
    const [boutonDuPremier, boutonDuSecond] = screen.getAllByRole('button', { name: textes.rejoindre })
    await user.click(boutonDuPremier!)
    await screen.findByRole('button', { name: textes.teVoila })
    await user.click(boutonDuSecond!)
    expect(await screen.findByRole('heading', { name: textes.lienMortTitre })).toBeInTheDocument()
    expect(releve.acceptations).toEqual([{ token: JETON, first_name: 'Léa' }, { token: JETON, first_name: 'Léa' }])
    premier.unmount()
    second.unmount()
  })
})

describe('la bienvenue', () => {
  it('salue par le prénom, montre le bloc des objectifs (le seul tant que l’API ne dit rien du foyer), et entre dans la cuisine', async () => {
    const user = userEvent.setup()
    serveur.use(http.get(`${API}/me`, () => HttpResponse.json(LEA)))
    const { history, container } = monte('/bienvenue')
    expect(await screen.findByRole('heading', { name: textes.bienvenue('Léa'), level: 1 })).toBeInTheDocument()
    expect(screen.getByText(textes.objectifsDebut)).toBeInTheDocument()
    expect(document.title).toBe(navigation.titreBienvenue)
    expect(await verifieAxe(container)).toEqual([])
    await user.click(screen.getByRole('link', { name: textes.entrerDansLaCuisine }))
    await waitFor(() => expect(history.location.pathname).toBe('/'))
  })

  it('ne demande pas d’objectifs à qui en a déjà (§ 4.8 : « les objectifs s’ils manquent »)', async () => {
    serveur.use(http.get(`${API}/me`, () => HttpResponse.json(LEA)), http.get(`${API}/me/goals`, () => HttpResponse.json(AVEC_OBJECTIF)))
    monte('/bienvenue')
    expect(await screen.findByRole('heading', { name: textes.bienvenue('Léa'), level: 1 })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: textes.entrerDansLaCuisine })).toBeInTheDocument()
    expect(screen.queryByText(textes.objectifsDebut)).not.toBeInTheDocument()
  })

  it('objectifs illisibles : la bienvenue quand même, sans écran d’erreur', async () => {
    serveur.use(http.get(`${API}/me`, () => HttpResponse.json(LEA)), http.get(`${API}/me/goals`, () => refuse(500, 'erreur_interne')))
    monte('/bienvenue')
    expect(await screen.findByRole('heading', { name: textes.bienvenue('Léa'), level: 1 })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: textes.entrerDansLaCuisine })).toBeInTheDocument()
  })

  it('sans prénom : la bienvenue seule', async () => {
    serveur.use(http.get(`${API}/me`, () => HttpResponse.json({ ...LEA, display_name: null })))
    monte('/bienvenue')
    expect(await screen.findByRole('heading', { name: textes.bienvenue(null), level: 1 })).toBeInTheDocument()
  })

  it('sans session : la porte, qui y ramènera', async () => {
    serveur.use(http.get(`${API}/me`, () => refuse(401, 'non_authentifie')))
    const { history } = monte('/bienvenue')
    await waitFor(() => expect(history.location.pathname).toBe('/entrer'))
    expect(history.location.search).toContain('bienvenue')
  })
})
