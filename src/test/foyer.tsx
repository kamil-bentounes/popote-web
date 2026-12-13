import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import type { SetupServer } from 'msw/node'
import { StrictMode } from 'react'
import type { Foyer, MembreDuFoyer } from '../api/ressources/foyer'
import type { Invitation } from '../api/ressources/invitations'
import { creeRouteur } from '../router'
import { foyer as textes } from '../textes/foyer'
import { MotionProvider } from '../ui/MotionProvider'

// « Notre foyer » sur le VRAI routeur, le vrai arbre de routes et le vrai client : seul le réseau est simulé, par une fausse API qui
// tient la liste des invitations comme la vraie (créer, renvoyer, rendre un lien de secours, retirer).

export const API = 'http://localhost:3000/api/v1'
export const SAM_ID = '00000000-0000-4000-8000-00000000a001'
export const LEA_ID = '00000000-0000-4000-8000-00000000a002'
export const INVITATION_ID = '00000000-0000-4000-8000-00000000b001'
export const DANS_SEPT_JOURS = new Date(Date.now() + 7 * 86_400_000).toISOString()
export const LIEN_DE_SECOURS = 'https://notre-popote.fr/invitation#jeton-de-secours'
const MAINTENANT = new Date().toISOString()

export const SAM_MOI = { id: SAM_ID, email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam' }, role: 'owner' }
export const SAM: MembreDuFoyer = { id: SAM_ID, first_name: 'Sam', role: 'owner', is_me: true, color_slot: 1 }
export const LEA: MembreDuFoyer = { id: LEA_ID, first_name: 'Léa', role: 'member', is_me: false, color_slot: 2 }
export const foyerDe = (...members: MembreDuFoyer[]): Foyer => ({ id: 'f1', name: 'Foyer de Sam', custom_name: null, name_version: 0, seats: 2, members })

export const invitation = (autres: Partial<Invitation> = {}): Invitation => ({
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

export const refuse = (statut: number, corps: object, entetes: Record<string, string> = {}) =>
  HttpResponse.json({ title: 'x', ...corps }, { status: statut, headers: { 'Content-Type': 'application/problem+json', ...entetes } })

export interface Ecriture {
  id: string
  cle: string | null
}

export interface EtatDeLApi {
  foyer: Foyer
  invitations: Invitation[]
  envois: { corps: unknown; cle: string | null }[]
  renvois: Ecriture[]
  liens: Ecriture[]
  retraits: string[]
  lecturesDuFoyer: number
  lecturesDesInvitations: number
}

/**
 * La fausse API du foyer. Son état est celui que l'essai lit et change : remplacer `invitations` ou `foyer` est ce que la prochaine lecture
 * rendra (l'invitée ouvre le lien, arrive…). Chaque essai remplace la route qu'il fait échouer.
 */
export function apiDuFoyer(serveur: SetupServer, { moi = SAM_MOI as object, foyer = foyerDe(SAM), invitations = [] as Invitation[] } = {}): EtatDeLApi {
  const etat: EtatDeLApi = { foyer, invitations: [...invitations], envois: [], renvois: [], liens: [], retraits: [], lecturesDuFoyer: 0, lecturesDesInvitations: 0 }
  const change = (id: string, autres: Partial<Invitation>) => {
    etat.invitations = etat.invitations.map((une) => (une.id === id ? { ...une, ...autres } : une))
  }
  serveur.use(
    http.get(`${API}/me`, () => HttpResponse.json(moi)),
    http.get(`${API}/household`, () => {
      etat.lecturesDuFoyer += 1
      return HttpResponse.json(etat.foyer)
    }),
    http.get(`${API}/me/invitations`, () => {
      etat.lecturesDesInvitations += 1
      return HttpResponse.json({ items: etat.invitations, next_cursor: null })
    }),
    http.post(`${API}/me/invitations`, async ({ request }) => {
      const corps = (await request.json()) as { first_name: string; email: string }
      etat.envois.push({ corps, cle: request.headers.get('Idempotency-Key') })
      etat.invitations = [invitation({ first_name: corps.first_name, email: corps.email, mail: { state: 'queued' } }), ...etat.invitations]
      return HttpResponse.json(
        { id: INVITATION_ID, first_name: corps.first_name, email: corps.email, status: 'sent', mail: { state: 'queued' }, expires_at: DANS_SEPT_JOURS },
        { status: 201 },
      )
    }),
    http.post(`${API}/me/invitations/:id/deliveries`, ({ params, request }) => {
      const id = String(params.id)
      etat.renvois.push({ id, cle: request.headers.get('Idempotency-Key') })
      const avant = etat.invitations.find((une) => une.id === id)
      change(id, { status: 'sent', mail: { state: 'queued' }, resend_count: (avant?.resend_count ?? 0) + 1, renewal_requested_at: null })
      return HttpResponse.json({ id, mail: { state: 'queued' }, expires_at: DANS_SEPT_JOURS }, { status: 201 })
    }),
    http.post(`${API}/me/invitations/:id/links`, ({ params, request }) => {
      const id = String(params.id)
      etat.liens.push({ id, cle: request.headers.get('Idempotency-Key') })
      change(id, { mail: null })
      return HttpResponse.json({ link: LIEN_DE_SECOURS, expires_at: DANS_SEPT_JOURS }, { status: 201 })
    }),
    http.delete(`${API}/me/invitations/:id`, ({ params }) => {
      const id = String(params.id)
      etat.retraits.push(id)
      etat.invitations = etat.invitations.filter((une) => une.id !== id)
      return new HttpResponse(null, { status: 204 })
    }),
  )
  return etat
}

/** Monte l'appli à `adresse`. */
export function monte(adresse = '/foyer', { reduit = false } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [adresse] }) })
  const rendu = render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider reduit={reduit}>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  return { queryClient, routeur, user: userEvent.setup(), ...rendu }
}

export const titre = () => screen.findByRole('heading', { name: textes.titre, level: 1 })
export const places = () => within(screen.getByRole('list', { name: textes.lesPlaces })).getAllByRole('listitem')
export const bulle = () => screen.getByText((_, element) => element?.classList.contains('bulle') ?? false)

/**
 * Dans jsdom, un mouvement finit aussitôt parti (aucune animation ne dure) : on guette le passage de ce qui vole, dans les nœuds ajoutés
 * (le calque peut être déjà reparti quand la veille est prévenue).
 */
export function guette(selecteur: string) {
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
