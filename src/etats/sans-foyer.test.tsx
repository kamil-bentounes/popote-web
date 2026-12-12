import { QueryClient } from '@tanstack/react-query'
import { createMemoryHistory } from '@tanstack/react-router'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { creeClient } from '../api/client'
import { creeEmetteur } from '../api/evenements'
import { lit } from '../api/appel'
import { moiOptions } from '../api/ressources/moi'
import { creeRouteur } from '../router'
import { ouvertSansFoyer, suitLeFoyer } from './sans-foyer'

// Le routeur réel, l'arbre de routes réel et le client réel : seul le réseau est simulé.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const URL_MOI = 'http://localhost:3000/api/v1/me'
const URL_FOYER = 'http://localhost:3000/api/v1/me/invitations'
const PROBLEME = { 'Content-Type': 'application/problem+json' }
const AVEC_FOYER = {
  id: 'p1',
  email: 'lea@exemple.fr',
  display_name: 'Léa',
  household: { id: 'f1', name: 'Foyer de Sam et Léa' },
  role: 'member' as const,
  left_household_at: null,
  left_reason: null,
  other_member_first_name: null,
  scheduled_deletion_at: null,
}
const SANS_FOYER = { ...AVEC_FOYER, household: null, role: null }

const refuse = (code: string) => () => HttpResponse.json({ title: 'Interdit', code }, { status: 403, headers: PROBLEME })

describe('les routes ouvertes sans foyer', () => {
  it.each([
    ['/sans-foyer', true],
    ['/compte', true],
    ['/compte/appareils', true],
    ['/invitation', true],
    ['/invitation/', true],
    ['/Compte', true],
    ['/', false],
    ['/foyer', false],
    ['/foyer/retirer/1', false],
    ['/comptes', false],
    ['/sans-foyers', false],
    ['/invitations', false],
    ['/accueil/compte', false],
    ['/compte/../foyer', false],
    ['/compte//x', false],
    ['/compte/./x', false],
    ['/compte/%2e%2e/foyer', false],
    ['/compte\\x', false],
    // Les réglages sans foyer (spec « Foyer et réglages », § 3) : la page des réglages elle-même, puis quatre sujets seulement.
    ['/reglages', true],
    ['/reglages/', true],
    ['/Reglages', true],
    ['/reglages/notifications', true],
    ['/reglages/donnees', true],
    ['/reglages/aide', true],
    ['/reglages/aide/signaler', true],
    ['/reglages/a-propos', true],
    ['/reglages/objectifs', false],
    ['/reglages/cuisine', false],
    ['/reglages/cuisine/retenu', false],
    ['/reglages/foyer', false],
    ['/reglages/popote', false],
    ['/reglagesx', false],
    ['/reglages/notificationsx', false],
    ['/reglages/../foyer', false],
    ['/reglages//aide', false],
  ])('%s : %s', (chemin, ouverte) => {
    expect(ouvertSansFoyer(chemin)).toBe(ouverte)
  })
})

describe('le `403 aucun_foyer`', () => {
  async function monte(adresse = '/') {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    queryClient.setQueryData(moiOptions.queryKey, AVEC_FOYER)
    const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [adresse] }) })
    await routeur.load()
    const emetteur = creeEmetteur()
    const arrete = suitLeFoyer({ queryClient, routeur, emetteur })
    const client = creeClient({ emetteur })
    const appelle = () => lit(client.GET('/api/v1/me/invitations')).catch((erreur: unknown) => erreur)
    return { queryClient, routeur, arrete, appelle }
  }
  const attendSansFoyer = (routeur: Awaited<ReturnType<typeof monte>>['routeur']) =>
    vi.waitFor(() => expect(routeur.state.location.pathname).toBe('/sans-foyer'))

  it('mène à « /sans-foyer » et fait relire `moi`, qui a changé', async () => {
    serveur.use(http.get(URL_FOYER, refuse('aucun_foyer')), http.get(URL_MOI, () => HttpResponse.json(SANS_FOYER)))
    const { queryClient, routeur, appelle } = await monte()
    const erreur = await appelle()
    expect(erreur).toMatchObject({ status: 403, code: 'aucun_foyer' })
    await attendSansFoyer(routeur)
    await vi.waitFor(() => expect(routeur.state.status).toBe('idle'))
    expect(queryClient.getQueryData(moiOptions.queryKey)).toEqual(SANS_FOYER)
  })

  it('vide tout le cache (le foyer d’avant n’a plus rien à montrer) et fait relire `moi`', async () => {
    serveur.use(http.get(URL_FOYER, refuse('aucun_foyer')), http.get(URL_MOI, () => HttpResponse.json(SANS_FOYER)))
    const { queryClient, routeur, appelle } = await monte()
    queryClient.setQueryData(['budget', '2026-12'], { prive: 'oui' })
    await appelle()
    await attendSansFoyer(routeur)
    await vi.waitFor(() => expect(routeur.state.status).toBe('idle'))
    expect(queryClient.getQueryData(['budget', '2026-12'])).toBeUndefined()
    expect(queryClient.getQueryData(moiOptions.queryKey)).toEqual(SANS_FOYER)
  })

  it('un `403` en retard, sur « /entrer », ne change rien', async () => {
    serveur.use(http.get(URL_FOYER, refuse('aucun_foyer')))
    const { routeur, appelle } = await monte('/entrer')
    const navigue = vi.spyOn(routeur, 'navigate')
    await appelle()
    await new Promise((fin) => setTimeout(fin, 20))
    expect(navigue).not.toHaveBeenCalled()
  })

  it('trois `403` d’un coup ne font QU’UNE navigation', async () => {
    serveur.use(http.get(URL_FOYER, refuse('aucun_foyer')), http.get(URL_MOI, () => HttpResponse.json(SANS_FOYER)))
    const { routeur, appelle } = await monte()
    const navigue = vi.spyOn(routeur, 'navigate')
    await Promise.all([appelle(), appelle(), appelle()])
    await attendSansFoyer(routeur)
    await vi.waitFor(() => expect(routeur.state.status).toBe('idle'))
    expect(navigue).toHaveBeenCalledOnce()
  })

  it.each(['/sans-foyer', '/compte', '/invitation'])('déjà sur « %s », ne bouge pas', async (adresse) => {
    serveur.use(http.get(URL_FOYER, refuse('aucun_foyer')))
    const { queryClient, routeur, appelle } = await monte(adresse)
    const navigue = vi.spyOn(routeur, 'navigate')
    await appelle()
    await new Promise((fin) => setTimeout(fin, 20))
    expect(navigue).not.toHaveBeenCalled()
    expect(queryClient.getQueryData(moiOptions.queryKey)).toEqual(AVEC_FOYER)
  })

  it.each([
    ['un autre code', refuse('droits_insuffisants')],
    ['un `403` sans corps', () => new HttpResponse(null, { status: 403 })],
    ['un corps qui n’est pas du JSON d’erreur', () => HttpResponse.text('{"code":"aucun_foyer"}', { status: 403 })],
    ['un corps illisible', () => new HttpResponse('pas du json', { status: 403, headers: PROBLEME })],
    ['un `404` du même code', () => HttpResponse.json({ title: 'x', code: 'aucun_foyer' }, { status: 404, headers: PROBLEME })],
  ])('%s ne change rien', async (_nom, reponse) => {
    serveur.use(http.get(URL_FOYER, reponse))
    const { queryClient, routeur, appelle } = await monte()
    await appelle()
    await new Promise((fin) => setTimeout(fin, 20))
    expect(routeur.state.location.pathname).toBe('/')
    expect(queryClient.getQueryData(moiOptions.queryKey)).toEqual(AVEC_FOYER)
  })

  it('une fois arrêtée, l’écoute ne fait plus rien', async () => {
    serveur.use(http.get(URL_FOYER, refuse('aucun_foyer')))
    const { routeur, arrete, appelle } = await monte()
    arrete()
    await appelle()
    await new Promise((fin) => setTimeout(fin, 20))
    expect(routeur.state.location.pathname).toBe('/')
  })
})
