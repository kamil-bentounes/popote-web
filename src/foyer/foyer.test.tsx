import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Foyer, MembreDuFoyer } from '../api/ressources/foyer'
import type { Invitation } from '../api/ressources/invitations'
import { creeRouteur } from '../router'
import { entrer } from '../textes/entrer'
import { foyer as textes } from '../textes/foyer'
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
const SAM_ID = '00000000-0000-4000-8000-00000000a001'
const LEA_ID = '00000000-0000-4000-8000-00000000a002'
const INVITATION_ID = '00000000-0000-4000-8000-00000000b001'
const DANS_SEPT_JOURS = new Date(Date.now() + 7 * 86_400_000).toISOString()
const MAINTENANT = new Date().toISOString()

const SAM_MOI = { id: SAM_ID, email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam' }, role: 'owner' }
const SAM: MembreDuFoyer = { id: SAM_ID, first_name: 'Sam', role: 'owner', is_me: true }
const LEA: MembreDuFoyer = { id: LEA_ID, first_name: 'Léa', role: 'member', is_me: false }
const foyerDe = (...members: MembreDuFoyer[]): Foyer => ({ id: 'f1', name: 'Foyer de Sam', seats: 2, members })
const invitation = (autres: Partial<Invitation> = {}): Invitation => ({
  id: INVITATION_ID,
  first_name: 'Léa',
  email: 'lea@exemple.fr',
  status: 'sent',
  mail: { state: 'accepted_by_provider' },
  created_at: MAINTENANT,
  expires_at: DANS_SEPT_JOURS,
  last_sent_at: MAINTENANT,
  resend_count: 0,
  renewal_requested_at: null,
  ...autres,
})
const refuse = (statut: number, corps: object) => HttpResponse.json({ title: 'x', ...corps }, { status: statut, headers: PROBLEME })

interface Envoi {
  corps: unknown
  cle: string | null
}

/**
 * L'API du foyer, qui se souvient des invitations créées ; chaque essai remplace la route qu'il fait échouer. Le relevé garde chaque
 * invitation demandée et compte les lectures du foyer.
 */
function apiDuFoyer({ moi = SAM_MOI as object, foyer = foyerDe(SAM), invitations = [] as Invitation[] } = {}) {
  const releve = { envois: [] as Envoi[], lecturesDuFoyer: 0 }
  const liste = [...invitations]
  serveur.use(
    http.get(`${API}/me`, () => HttpResponse.json(moi)),
    http.get(`${API}/household`, () => {
      releve.lecturesDuFoyer += 1
      return HttpResponse.json(foyer)
    }),
    http.get(`${API}/me/invitations`, () => HttpResponse.json({ items: liste, next_cursor: null })),
    http.post(`${API}/me/invitations`, async ({ request }) => {
      const corps = (await request.json()) as { first_name: string; email: string }
      releve.envois.push({ corps, cle: request.headers.get('Idempotency-Key') })
      liste.unshift(invitation({ first_name: corps.first_name, email: corps.email, mail: { state: 'queued' } }))
      return HttpResponse.json(
        { id: INVITATION_ID, first_name: corps.first_name, email: corps.email, status: 'sent', mail: { state: 'queued' }, expires_at: DANS_SEPT_JOURS },
        { status: 201 },
      )
    }),
  )
  return releve
}

function monte(adresse = '/foyer') {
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
  return { queryClient, routeur, user: userEvent.setup(), ...rendu }
}

type Utilisateur = ReturnType<typeof userEvent.setup>

const titre = () => screen.findByRole('heading', { name: textes.titre, level: 1 })
const places = () => within(screen.getByRole('list', { name: textes.lesPlaces })).getAllByRole('listitem')
const bulle = () => screen.getByText((_, element) => element?.classList.contains('bulle') ?? false)
const feuille = () => screen.getByRole('dialog', { name: textes.feuilleTitre })
const champPrenom = () => within(feuille()).getByLabelText(textes.sonPrenom)
const champEmail = () => within(feuille()).getByLabelText(textes.sonEmail)
const envoyer = () => within(feuille()).getByRole('button', { name: textes.envoyer })

/**
 * Dans jsdom, un mouvement finit aussitôt parti (aucune animation ne dure) : on guette le passage de ce qui vole, dans les nœuds ajoutés
 * (le calque peut être déjà reparti quand la veille est prévenue).
 */
function guette(selecteur: string) {
  let vu = false
  const lis = (changements: MutationRecord[]) => {
    vu ||= changements.some((changement) => [...changement.addedNodes].some((noeud) => noeud instanceof Element && (noeud.matches(selecteur) || noeud.querySelector(selecteur) !== null)))
  }
  const veille = new MutationObserver(lis)
  veille.observe(document.body, { childList: true, subtree: true })
  return () => {
    lis(veille.takeRecords())
    return vu
  }
}

async function ouvreLaFeuille(user: Utilisateur) {
  await user.click(await screen.findByRole('button', { name: textes.inviter }))
  return feuille()
}

async function remplis(user: Utilisateur, prenom: string, email: string) {
  if (prenom) await user.type(champPrenom(), prenom)
  if (email) await user.type(champEmail(), email)
  await user.click(envoyer())
}

describe('/foyer : les deux places', () => {
  it('seul : sa place, une place libre et « Inviter », et la marmite qui parle de cuisiner à deux', async () => {
    apiDuFoyer()
    const { container } = monte()
    await titre()
    await waitFor(() => expect(document.title).toBe(navigation.titreFoyer))
    expect(screen.getByText(textes.unePlaceLibre)).toBeInTheDocument()
    const [moi, libre] = places()
    expect(moi).toHaveTextContent('Sam')
    expect(within(moi!).getByText(textes.cEstToi)).toBeInTheDocument()
    expect(libre).toHaveTextContent(textes.placeLibre)
    expect(within(libre!).getByRole('button', { name: textes.inviter })).toBeInTheDocument()
    expect(bulle()).toHaveTextContent(textes.bulleADeux)
    expect(bulle()).toHaveAttribute('role', 'status')
    await verifieAxe(container)
  })

  it('une invitation en attente : la place est celle de l’invitée, avec « Invitée », et plus aucun « Inviter »', async () => {
    apiDuFoyer({ invitations: [invitation()] })
    monte()
    await titre()
    expect(screen.getByText(textes.estInvitee('Léa'))).toBeInTheDocument()
    const [, invitee] = places()
    expect(invitee).toHaveTextContent('Léa')
    expect(within(invitee!).getByText(textes.invitee)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: textes.inviter })).toBeNull()
  })

  it('l’invitation la plus récente qui attend encore est celle qu’on suit ; une acceptée ne prend pas la place libre', async () => {
    const acceptee = invitation({ id: '00000000-0000-4000-8000-00000000b000', first_name: 'Alex', status: 'accepted', email: null })
    apiDuFoyer({ invitations: [acceptee, invitation({ first_name: 'Noa', email: 'noa@exemple.fr', status: 'expired' })] })
    monte()
    await titre()
    expect(places()[1]).toHaveTextContent('Noa')
    expect(screen.queryByText('Alex')).toBeNull()
  })

  it('une invitation sans prénom (filtré par l’API) : l’adresse nomme l’invitée', async () => {
    apiDuFoyer({ invitations: [invitation({ first_name: null })] })
    monte()
    await titre()
    expect(screen.getByText(textes.estInvitee('lea@exemple.fr'))).toBeInTheDocument()
    expect(places()[1]).toHaveTextContent('lea@exemple.fr')
  })

  it('au complet : l’autre est « Dans le foyer », sans place libre ni invitation, quoi que dise la liste', async () => {
    apiDuFoyer({ foyer: foyerDe(SAM, LEA), invitations: [invitation({ status: 'opened' })] })
    const { container } = monte()
    await titre()
    expect(screen.getByText(textes.auComplet)).toBeInTheDocument()
    const lignes = places()
    expect(lignes).toHaveLength(2)
    expect(lignes[1]).toHaveTextContent('Léa')
    expect(within(lignes[1]!).getByText(textes.dansLeFoyer)).toBeInTheDocument()
    expect(screen.queryByText(textes.invitee)).toBeNull()
    expect(screen.queryByRole('button', { name: textes.inviter })).toBeNull()
    await verifieAxe(container)
  })

  it('vu par l’autre membre : sa propre place d’abord, « C’est toi », puis le responsable', async () => {
    apiDuFoyer({
      moi: { ...SAM_MOI, id: LEA_ID, email: 'lea@exemple.fr', display_name: 'Léa', role: 'member' },
      foyer: foyerDe({ ...SAM, is_me: false }, { ...LEA, is_me: true }),
    })
    monte()
    await titre()
    const [moi, autre] = places()
    expect(moi).toHaveTextContent('Léa')
    expect(within(moi!).getByText(textes.cEstToi)).toBeInTheDocument()
    expect(autre).toHaveTextContent('Sam')
    expect(within(autre!).getByText(textes.dansLeFoyer)).toBeInTheDocument()
  })

  it('sans prénom, sa place est nommée par son adresse ; un autre membre sans prénom, par « Sans prénom »', async () => {
    apiDuFoyer({ moi: { ...SAM_MOI, display_name: null }, foyer: foyerDe({ ...SAM, first_name: null }, { ...LEA, first_name: null }) })
    monte()
    await titre()
    const [moi, autre] = places()
    expect(moi).toHaveTextContent('sam@exemple.fr')
    expect(autre).toHaveTextContent(textes.sansPrenom)
  })

  it('« Retour » ramène à l’accueil', async () => {
    apiDuFoyer()
    const { user, routeur } = monte()
    await titre()
    await user.click(screen.getByRole('link', { name: textes.retour }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/accueil'))
  })
})

describe('/foyer : la feuille d’invitation', () => {
  // Le focus sur le premier champ est celui du navigateur (`showModal()`), que jsdom ne fait pas : le scénario de navigateur le vérifie.
  it('« Inviter » ouvre la feuille : le prénom, l’e-mail, le bouton et la note', async () => {
    apiDuFoyer()
    const { user } = monte()
    await ouvreLaFeuille(user)
    expect(champPrenom()).toHaveAttribute('maxlength', '30')
    expect(champEmail()).toHaveAttribute('type', 'email')
    expect(envoyer()).toBeInTheDocument()
    expect(within(feuille()).getByText(textes.note)).toBeInTheDocument()
  })

  it('un prénom vide est refusé ici, sans appel, et le champ dit pourquoi', async () => {
    const releve = apiDuFoyer()
    const { user } = monte()
    await ouvreLaFeuille(user)
    await remplis(user, '   ', 'lea@exemple.fr')
    expect(champPrenom()).toHaveAccessibleDescription(textes.prenomRefuse)
    expect(champPrenom()).toHaveAttribute('aria-invalid', 'true')
    expect(champPrenom()).toHaveFocus()
    expect(releve.envois).toEqual([])
  })

  it('une adresse mal formée est refusée ici, sans appel, avec la phrase de la porte', async () => {
    const releve = apiDuFoyer()
    const { user } = monte()
    await ouvreLaFeuille(user)
    await remplis(user, 'Léa', 'lea@exemple')
    expect(champEmail()).toHaveAccessibleDescription(entrer.emailMalForme)
    expect(champEmail()).toHaveFocus()
    expect(releve.envois).toEqual([])
  })

  it.each([
    ['/first_name', champPrenom, textes.prenomRefuse],
    ['/email', champEmail, entrer.emailMalForme],
  ])('un `422` sur %s : le champ refusé le dit et prend le focus', async (pointer, champ, phrase) => {
    apiDuFoyer()
    serveur.use(http.post(`${API}/me/invitations`, () => refuse(422, { errors: [{ message: 'x', pointer }] })))
    const { user } = monte()
    await ouvreLaFeuille(user)
    await remplis(user, 'L3a', 'lea@exemple.fr')
    await waitFor(() => expect(champ()).toHaveAccessibleDescription(phrase))
    expect(champ()).toHaveFocus()
  })

  it.each([
    [409, 'invitation_deja_en_attente', textes.dejaInvitee],
    [429, 'quota_invitations', textes.quota],
    [409, 'foyer_complet', textes.foyerComplet],
  ])('un `%i %s` : la feuille le dit, et garde la saisie', async (statut, code, phrase) => {
    apiDuFoyer()
    serveur.use(http.post(`${API}/me/invitations`, () => refuse(statut, { code })))
    const { user } = monte()
    await ouvreLaFeuille(user)
    await remplis(user, 'Léa', 'lea@exemple.fr')
    expect(await within(feuille()).findByRole('alert')).toHaveTextContent(phrase)
    expect(champPrenom()).toHaveValue('Léa')
    expect(champEmail()).toHaveValue('lea@exemple.fr')
  })

  it('« foyer complet » relit le foyer : quelqu’un est arrivé entre-temps', async () => {
    const releve = apiDuFoyer()
    serveur.use(http.post(`${API}/me/invitations`, () => refuse(409, { code: 'foyer_complet' })))
    const { user } = monte()
    await ouvreLaFeuille(user)
    const avant = releve.lecturesDuFoyer
    await remplis(user, 'Léa', 'lea@exemple.fr')
    await within(feuille()).findByRole('alert')
    await waitFor(() => expect(releve.lecturesDuFoyer).toBeGreaterThan(avant))
  })

  it('une autre panne : la phrase commune', async () => {
    apiDuFoyer()
    serveur.use(http.post(`${API}/me/invitations`, () => refuse(500, { code: 'erreur_interne' })))
    const { user } = monte()
    await ouvreLaFeuille(user)
    await remplis(user, 'Léa', 'lea@exemple.fr')
    expect(await within(feuille()).findByRole('alert')).toHaveTextContent('Popote a un souci de son côté.')
  })
})

describe('/foyer : l’invitation envoyée', () => {
  it('envoie le prénom et l’adresse, sans espaces autour, avec une clé d’idempotence', async () => {
    const releve = apiDuFoyer()
    const { user } = monte()
    await ouvreLaFeuille(user)
    await remplis(user, ' Léa ', ' lea@exemple.fr ')
    await waitFor(() => expect(releve.envois).toHaveLength(1))
    expect(releve.envois[0]!.corps).toEqual({ first_name: 'Léa', email: 'lea@exemple.fr' })
    expect(releve.envois[0]!.cle).toMatch(/^"[0-9a-f-]{36}"$/)
  })

  it('la feuille se ferme, la place devient l’invitée, la marmite le dit, les confettis partent et le focus va au prénom', async () => {
    apiDuFoyer()
    const { user, container } = monte()
    await ouvreLaFeuille(user)
    const confettis = guette('[data-confettis="en-vol"]')
    const enveloppe = guette('[data-envol]')
    await remplis(user, 'Léa', 'lea@exemple.fr')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByText(textes.estInvitee('Léa'))).toBeInTheDocument()
    const invitee = places()[1]!
    expect(within(invitee).getByText(textes.invitee)).toBeInTheDocument()
    expect(bulle()).toHaveTextContent(textes.bulleJeLuiEcris)
    await waitFor(() => expect(within(invitee).getByText('Léa')).toHaveFocus())
    await waitFor(() => expect(confettis()).toBe(true))
    expect(enveloppe()).toBe(true)
    await verifieAxe(container)
  })

  it('un rejeu (la même clé) rend l’invitation sans prénom ni adresse : l’écran garde ceux qu’on a tapés', async () => {
    apiDuFoyer()
    let lectures = 0
    serveur.use(
      http.post(`${API}/me/invitations`, () =>
        HttpResponse.json({ id: INVITATION_ID, first_name: null, email: null, status: 'sent', mail: { state: 'queued' }, expires_at: DANS_SEPT_JOURS }, { status: 201 }),
      ),
      // La liste relue après l'envoi ne revient pas : l'écran ne montre que ce que la réponse et la saisie lui ont appris.
      http.get(`${API}/me/invitations`, async () => {
        lectures += 1
        if (lectures > 1) await delay('infinite')
        return HttpResponse.json({ items: [], next_cursor: null })
      }),
    )
    const { user } = monte()
    await ouvreLaFeuille(user)
    await remplis(user, 'Léa', 'lea@exemple.fr')
    expect(await screen.findByText(textes.estInvitee('Léa'))).toBeInTheDocument()
    expect(places()[1]).toHaveTextContent('Léa')
  })

  it('en mouvement réduit, ni confettis ni enveloppe : le texte et la marmite disent l’envoi', async () => {
    apiDuFoyer()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: ['/foyer'] }) })
    render(
      <QueryClientProvider client={queryClient}>
        <MotionProvider reduit>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>,
    )
    const user = userEvent.setup()
    await ouvreLaFeuille(user)
    const confettis = guette('[data-confettis]')
    const enveloppe = guette('[data-envol]')
    await remplis(user, 'Léa', 'lea@exemple.fr')
    await waitFor(() => expect(bulle()).toHaveTextContent(textes.bulleJeLuiEcris))
    expect(screen.getByText(textes.estInvitee('Léa'))).toBeInTheDocument()
    expect(confettis()).toBe(false)
    expect(enveloppe()).toBe(false)
  })
})
