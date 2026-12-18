import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BankConnection } from '../../api/ressources/budget-bank'
import type { components } from '../../api/schema'
import { creeRouteur } from '../../router'
import { verifieAxe } from '../../test/axe'
import { budgetState } from '../../test/budget'
import { COMMON_BANKS, connection, CONNECTION, JOINT_ACCOUNT, reading, RETURN_TOKEN } from '../../test/budget-bank'
import { BANK_URL } from '../../test/budget-settings'
import { MotionProvider } from '../../ui/MotionProvider'
import { browser } from './leave'

// Le retour de la banque (étapes 4 à 6 du § 11.1) sur le VRAI arbre de routes et le vrai client. Le serveur simulé tient une
// session : sans elle, seule la route publique du retour répond ; toutes les autres rendent `401`.
const API = 'http://localhost:3000/api/v1'
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const RETURN = '/budget/banque/retour'
const FROM_BANK = `${RETURN}?state=${RETURN_TOKEN}&code=c0de-de-la-banque`
// La demande que le retour termine, telle que l'API la rend avec l'issue.
type ReturnedRequest = Pick<components['schemas']['RetourRendu'], 'account_use' | 'purpose' | 'supersedes' | 'aspsp'>
// La caisse choisie au départ, que la banque redit au retour.
const BRANCH = { name: 'Caisse d’Épargne Île-de-France', country: 'FR' }
const JOINT_NEW: ReturnedRequest = { account_use: 'joint', purpose: 'new', supersedes: null, aspsp: BRANCH }
const IN_BRANCH = new URLSearchParams({ banque: BRANCH.name }).toString()
const CLEANED = `${RETURN}?issue=received&usage=joint&geste=new&${IN_BRANCH}`

const problem = (status: number, code: string) => HttpResponse.json({ status, code }, { status, headers: { 'Content-Type': 'application/problem+json' } })

const serveur = setupServer()
beforeAll(async () => {
  serveur.listen({ onUnhandledFrame: 'error' })
  // La route charge l'échange à la demande : le transformer d'avance évite que le premier test paie ce temps sous charge.
  await import('./exchange')
})

let session: boolean
let requests: string[]
let returns: unknown[]
let connections: BankConnection[]
let returned: ReturnedRequest
const withSession = (answer: () => Response | Promise<Response>) => () => (session ? answer() : problem(401, 'non_authentifie'))

beforeEach(() => {
  session = true
  requests = []
  returns = []
  connections = [connection()]
  returned = JOINT_NEW
  serveur.events.on('request:start', ({ request }) => {
    requests.push(`${request.method} ${new URL(request.url).pathname.replace('/api/v1', '')}`)
  })
  serveur.use(
    http.get(`${API}/me`, withSession(() => HttpResponse.json(SAM))),
    http.get(`${API}/me/budget`, withSession(() => HttpResponse.json(budgetState()))),
    http.post(`${API}/budget/bank-authorizations/returns`, async ({ request }) => {
      returns.push(await request.json())
      return HttpResponse.json({ outcome: 'received', ...returned })
    }),
    http.get(`${API}/budget/bank-connections`, withSession(() => HttpResponse.json({ items: connections, next_cursor: null }))),
    http.get(`${API}/budget/banks`, withSession(() => HttpResponse.json({ items: COMMON_BANKS, next_cursor: null }))),
  )
})
afterEach(() => {
  serveur.resetHandlers()
  serveur.events.removeAllListeners()
  vi.restoreAllMocks()
})
afterAll(() => serveur.close())

function mount(entries: string[] = [FROM_BANK], initialIndex = entries.length - 1) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: entries, initialIndex }) })
  render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  return { routeur, entries }
}

const plain = (text: string | null) => (text ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()
const bubbleText = () => plain(screen.queryAllByRole('status').find((region) => region.classList.contains('bulle'))?.textContent ?? '')
/** La fin d'un renouvellement : « C'est reparti ! » seul, sous le titre de l'accès renouvelé, sans compte d'opérations lues. */
const renewalAlone = () => {
  expect(screen.getByRole('heading', { level: 2, name: 'L’accès renouvelé' })).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'La première lecture' })).toBeNull()
  expect(screen.queryByText(/opérations? lues?|est branché\./)).toBeNull()
}
// Une seule région annoncée dans la page : la bulle de Popote (le bandeau du réseau est hors de `#contenu`).
const liveRegions = () => [...document.querySelectorAll('#contenu [role="status"], #contenu [role="alert"], #contenu output')]
const connectButton = () => screen.getByRole('button', { name: 'Brancher le compte joint' })
const accountChoice = () => screen.findByRole('radio', { name: 'Finit par 4821' }, { timeout: 4000 })
const noTokenAnywhere = (entries: string[], routeur: ReturnType<typeof mount>['routeur']) => {
  for (const entry of entries) expect(entry).not.toMatch(/state=|code=|c0de|abcdefgh/)
  expect(routeur.state.location.href).not.toMatch(/state=|code=/)
}

function answersReading(outcomes: ('running' | 'ok')[] = ['ok']) {
  const posts: { key: string | null; body: unknown }[] = []
  serveur.use(
    http.put(`${API}/budget/bank-connections/:id/accounts`, async ({ request }) => {
      const body = await request.json()
      posts.push({ key: request.headers.get('If-Match'), body })
      connections = [connection({ state: 'reading', version: 4, accounts: [{ id: JOINT_ACCOUNT, last4: '4821', kind: 'CACC', chosen: true }] })]
      return HttpResponse.json(connections[0])
    }),
    http.post(`${API}/budget/bank-readings`, async ({ request }) => {
      const body = (await request.json()) as { id: string }
      posts.push({ key: request.headers.get('Idempotency-Key'), body })
      return HttpResponse.json(reading({ id: body.id, outcome: outcomes[0] ?? 'ok', new_operations: outcomes[0] === 'running' ? 0 : 212 }), { status: 201 })
    }),
    http.get(`${API}/budget/bank-readings/:id`, ({ params }) => {
      const outcome = outcomes.length > 1 ? outcomes.shift()! : outcomes[0]!
      return HttpResponse.json(reading({ id: String(params.id), outcome }))
    }),
  )
  return posts
}

describe('brancher le compte joint : le retour de la banque', () => {
  it('échange le jeton avant toute autre requête, nettoie l’adresse et propose les comptes, aucun coché d’avance', async () => {
    const { routeur, entries } = mount()
    await accountChoice()
    expect(requests[0]).toBe('POST /budget/bank-authorizations/returns')
    expect(returns).toEqual([{ state: RETURN_TOKEN, code: 'c0de-de-la-banque' }])
    expect(routeur.state.location.pathname).toBe(RETURN)
    noTokenAnywhere(entries, routeur)
    // L'adresse du retour ne dit pas ce qui se branche : le titre de la page non plus, celui de l'écran le dit.
    expect(document.title).toBe('Retour de la banque · Popote')
    expect(screen.getByRole('heading', { level: 1, name: 'Brancher le compte joint' })).toBeTruthy()
    expect(bubbleText()).toBe('Deux comptes ! Lequel je regarde ?')
    // Le retour de la banque est un premier chargement : le focus va au titre de l'étape affichée (§ 18).
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: 'Le compte joint' }))
    const radios = screen.getAllByRole('radio') as HTMLInputElement[]
    expect(radios.map((radio) => radio.labels?.[0]?.textContent)).toEqual(['Finit par 4821', 'Finit par 0937'])
    expect(radios.every((radio) => !radio.checked)).toBe(true)
    // Le bouton attend un choix ; aucun compte perso n'est proposé dans ce parcours.
    expect(connectButton().getAttribute('aria-disabled')).toBe('true')
    expect(screen.queryByText(/perso/i)).toBeNull()
    expect(await verifieAxe(document.body)).toEqual([])
  })

  it('demande confirmation, branche le compte choisi, puis montre la première lecture', async () => {
    const user = userEvent.setup()
    const posts = answersReading()
    mount()
    await user.click(await accountChoice())
    expect(connectButton().getAttribute('aria-disabled')).toBeNull()
    await user.click(connectButton())
    const confirmation = await screen.findByRole('group', { name: 'Léa verra toutes les opérations de ce compte. C’est bien votre compte joint\u202f?' })
    expect(document.activeElement).toBe(confirmation)
    // « Non » ferme la confirmation sans rien écrire, et rend le focus au bouton.
    await user.click(screen.getByRole('button', { name: 'Non' }))
    expect(screen.queryByRole('group', { name: /Léa verra/ })).toBeNull()
    expect(document.activeElement).toBe(connectButton())
    expect(posts).toEqual([])

    await user.click(connectButton())
    await user.click(await screen.findByRole('button', { name: 'Oui, c’est lui' }))
    expect(await screen.findByText('212 opérations lues')).toBeTruthy()
    expect(posts[0]).toEqual({ key: '"v3"', body: { account_ids: [JOINT_ACCOUNT], confirmation: 'confirm_joint' } })
    expect(posts[1]?.body).toMatchObject({ connection_id: CONNECTION, account_id: JOINT_ACCOUNT })
    expect(posts[1]?.key).toBeNull()
    expect(bubbleText()).toBe('212 opérations. Je les range ce soir, et tu valides.')
    expect(screen.getByRole('progressbar', { name: '212 opérations lues' }).getAttribute('aria-valuenow')).toBe('100')
    expect(screen.getByRole('link', { name: 'Voir mon budget' }).getAttribute('href')).toBe('/budget')
  })

  // Renouveler (§ 11.4) : la nouvelle connexion se choisit pendant que l'ancienne, de la même personne, est encore en place.
  const REPLACED = '00000000-0000-4000-8000-0000000000e9'
  const chooseAndConfirm = async (user: ReturnType<typeof userEvent.setup>, connect: string) => {
    await user.click(await accountChoice())
    await user.click(screen.getByRole('button', { name: connect }))
    await user.click(await screen.findByRole('button', { name: 'Oui, c’est lui' }))
    expect(await screen.findByRole('link', { name: 'Voir mon budget' })).toBeTruthy()
  }

  it('après Renouveler, l’écran dit le renouvellement, et la lecture finie « C’est reparti ! » et la nouvelle date de fin', async () => {
    const user = userEvent.setup()
    answersReading()
    connections = [
      connection({ valid_until: '2027-11-01T00:00:00Z' }),
      connection({ id: REPLACED, state: 'expired', valid_until: '2026-11-18T00:00:00Z', version: 9, accounts: [{ id: JOINT_ACCOUNT, last4: '4821', kind: 'CACC', chosen: true }] }),
    ]
    returned = { account_use: 'joint', purpose: 'renew', supersedes: REPLACED, aspsp: BRANCH }
    mount()
    await accountChoice()
    expect(screen.getByRole('heading', { level: 1, name: 'Renouveler l’accès à la banque' })).toBeTruthy()
    await chooseAndConfirm(user, 'Renouveler l’accès')
    expect(bubbleText()).toBe('C’est reparti ! Jusqu’au 1er novembre 2027.')
    expect(screen.getByRole('heading', { level: 1, name: 'Renouveler l’accès à la banque' })).toBeTruthy()
    // Les opérations sont déjà là : ce n'est pas une première lecture, la bulle seule dit la suite (§ 11.4).
    renewalAlone()
  })

  it('après Reprendre le joint de l’autre, l’écran dit la reprise, et la lecture finie ce qu’elle a lu', async () => {
    const user = userEvent.setup()
    answersReading()
    connections = [
      connection(),
      connection({ id: REPLACED, owner: { first_name: 'Léa', is_me: false }, can_manage: false, state: 'connected', version: 9, accounts: [{ id: JOINT_ACCOUNT, last4: '4821', kind: 'CACC', chosen: true }] }),
    ]
    returned = { account_use: 'joint', purpose: 'take_over', supersedes: REPLACED, aspsp: BRANCH }
    mount()
    await accountChoice()
    expect(screen.getByRole('heading', { level: 1, name: 'Reprendre le compte joint' })).toBeTruthy()
    await chooseAndConfirm(user, 'Reprendre le compte joint')
    expect(bubbleText()).toBe('212 opérations. Je les range ce soir, et tu valides.')
    expect(screen.getByText('212 opérations lues')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1, name: 'Reprendre le compte joint' })).toBeTruthy()
  })

  it('après Changer de banque, l’écran le dit, et la lecture de la nouvelle banque est une première lecture', async () => {
    const user = userEvent.setup()
    answersReading()
    connections = [connection(), connection({ id: REPLACED, state: 'connected', version: 9, accounts: [{ id: JOINT_ACCOUNT, last4: '4821', kind: 'CACC', chosen: true }] })]
    returned = { account_use: 'joint', purpose: 'change_bank', supersedes: REPLACED, aspsp: BRANCH }
    mount()
    await accountChoice()
    expect(screen.getByRole('heading', { level: 1, name: 'Changer de banque' })).toBeTruthy()
    await chooseAndConfirm(user, 'Brancher le compte joint')
    expect(bubbleText()).toBe('212 opérations. Je les range ce soir, et tu valides.')
    expect(screen.getByText('212 opérations lues')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1, name: 'Changer de banque' })).toBeTruthy()
  })

  it('une première lecture sans rien de neuf ne promet rien à ranger', async () => {
    const user = userEvent.setup()
    answersReading()
    serveur.use(
      http.post(`${API}/budget/bank-readings`, async ({ request }) => {
        const body = (await request.json()) as { id: string }
        return HttpResponse.json(reading({ id: body.id, outcome: 'ok', new_operations: 0 }), { status: 201 })
      }),
    )
    mount()
    await user.click(await accountChoice())
    await user.click(connectButton())
    await user.click(await screen.findByRole('button', { name: 'Oui, c’est lui' }))
    expect(await screen.findByText('0 opération lue')).toBeTruthy()
    expect(bubbleText()).toBe('C’est branché ! Rien de neuf à ranger.')
  })

  it('montre l’avancement de la première lecture tant qu’elle tourne', async () => {
    const user = userEvent.setup()
    answersReading(['running', 'running', 'ok'])
    mount()
    await user.click(await accountChoice())
    await user.click(connectButton())
    await user.click(await screen.findByRole('button', { name: 'Oui, c’est lui' }))
    const progress = await screen.findByRole('progressbar', { name: 'Je lis vos 90 derniers jours…' })
    expect(progress.hasAttribute('aria-valuenow')).toBe(false)
    expect(bubbleText()).toBe('C’est branché ! Je lis ce que ta banque me donne.')
    expect(await screen.findByText('212 opérations lues', undefined, { timeout: 8000 })).toBeTruthy()
  }, 15_000)

  it('un compte déjà branché entre-temps (409) : relit la liste, rien n’est écrit deux fois', async () => {
    const user = userEvent.setup()
    let puts = 0
    serveur.use(
      http.put(`${API}/budget/bank-connections/:id/accounts`, () => {
        puts += 1
        connections = [connection({ version: 5 })]
        return problem(409, 'compte_deja_branche')
      }),
    )
    mount()
    await user.click(await accountChoice())
    await user.click(connectButton())
    await user.click(await screen.findByRole('button', { name: 'Oui, c’est lui' }))
    await waitFor(() => expect(bubbleText()).toBe('La liste a changé : je l’ai relue. Lequel je regarde ?'))
    expect(liveRegions()).toHaveLength(1)
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Le compte joint' }))
    expect(puts).toBe(1)
    expect((screen.getAllByRole('radio') as HTMLInputElement[]).every((radio) => !radio.checked)).toBe(true)
  })

  it('sans réponse au choix : « Pas sûr que ce soit noté », puis « Vérifier » relit et reprend', async () => {
    const user = userEvent.setup()
    answersReading()
    serveur.use(
      http.put(`${API}/budget/bank-connections/:id/accounts`, () => {
        connections = [connection({ state: 'reading', version: 4, accounts: [{ id: JOINT_ACCOUNT, last4: '4821', kind: 'CACC', chosen: true }] })]
        return HttpResponse.error()
      }),
    )
    mount()
    await user.click(await accountChoice())
    await user.click(connectButton())
    await user.click(await screen.findByRole('button', { name: 'Oui, c’est lui' }))
    expect(await screen.findByText('Pas sûr que ce soit noté.')).toBeTruthy()
    expect(liveRegions()).toHaveLength(1)
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Vérifier', description: 'Pas sûr que ce soit noté.' })))
    await user.click(screen.getByRole('button', { name: 'Vérifier' }))
    expect(await screen.findByText('212 opérations lues')).toBeTruthy()
  })

  it('une écriture refusée : « Pas noté. » et « Réessayer »', async () => {
    const user = userEvent.setup()
    let puts = 0
    serveur.use(
      http.put(`${API}/budget/bank-connections/:id/accounts`, () => {
        puts += 1
        return problem(422, 'validation')
      }),
    )
    mount()
    await user.click(await accountChoice())
    await user.click(connectButton())
    await user.click(await screen.findByRole('button', { name: 'Oui, c’est lui' }))
    expect(await screen.findByText('Pas noté.')).toBeTruthy()
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Réessayer', description: 'Pas noté.' })))
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(puts).toBe(2))
  })

  it.each([
    ['rejoué, périmé, d’une autre personne ou d’un ancien foyer', 404, 'autorisation_introuvable'],
    ['expiré', 410, 'autorisation_expiree'],
  ])('un jeton %s : rien n’est branché', async (_case, status, code) => {
    serveur.use(http.post(`${API}/budget/bank-authorizations/returns`, () => problem(status, code)))
    const { routeur, entries } = mount()
    expect(await screen.findByText('Le délai est dépassé.', undefined, { timeout: 4000 })).toBeTruthy()
    expect(bubbleText()).toBe('Le délai est dépassé. Rien n’est branché.')
    expect(screen.getByRole('link', { name: 'Réessayer' }).getAttribute('href')).toBe('/budget/banque')
    expect(screen.getByRole('link', { name: 'Plus tard' }).getAttribute('href')).toBe('/budget')
    expect(requests).toEqual(['POST /budget/bank-authorizations/returns'])
    noTokenAnywhere(entries, routeur)
    expect(await verifieAxe(document.body)).toEqual([])
  })

  it.each([RETURN, `${RETURN}?code=c0de-de-la-banque`, `${RETURN}?state=pas-un-jeton&code=c0de-de-la-banque`])('sans jeton valable (%s) : ne fait rien, rien n’est branché', async (address) => {
    const { routeur, entries } = mount([address])
    expect(await screen.findByText('Le délai est dépassé.', undefined, { timeout: 4000 })).toBeTruthy()
    expect(returns).toEqual([])
    expect(requests).toEqual([])
    noTokenAnywhere(entries, routeur)
  })

  it('l’accord refusé chez la banque : rien n’est branché, « Réessayer » et « Plus tard »', async () => {
    serveur.use(
      http.post(`${API}/budget/bank-authorizations/returns`, async ({ request }) => {
        returns.push(await request.json())
        return HttpResponse.json({ outcome: 'refused', ...JOINT_NEW })
      }),
    )
    mount([`${RETURN}?state=${RETURN_TOKEN}&error=access_denied`])
    expect(await screen.findByText('Tu as dit non à ta banque.', undefined, { timeout: 4000 })).toBeTruthy()
    expect(bubbleText()).toBe('Tu as dit non à ta banque. Rien n’est branché.')
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: 'Tu as dit non à ta banque. Rien n’est branché.' }))
    expect(returns).toEqual([{ state: RETURN_TOKEN, error: 'access_denied' }])
    expect(screen.getByRole('heading', { level: 1, name: 'Brancher le compte joint' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Réessayer' }).getAttribute('href')).toBe(`/budget/banque?${IN_BRANCH}`)
    expect(screen.getByRole('link', { name: 'Plus tard' })).toBeTruthy()
  })

  it('après un refus, « Réessayer » repart vers la même banque et la même caisse, sans les redemander', async () => {
    const user = userEvent.setup()
    const assign = vi.spyOn(browser, 'assign').mockImplementation(() => undefined)
    const starts: unknown[] = []
    serveur.use(
      http.post(`${API}/budget/bank-authorizations/returns`, () => HttpResponse.json({ outcome: 'refused', ...JOINT_NEW })),
      http.post(`${API}/budget/bank-authorizations`, async ({ request }) => {
        starts.push(await request.json())
        return HttpResponse.json({ id: 'x', url: BANK_URL, expires_at: '2026-11-13T09:15:00Z', disclosure: {} }, { status: 201 })
      }),
    )
    mount([`${RETURN}?state=${RETURN_TOKEN}&error=access_denied`])
    await user.click(await screen.findByRole('link', { name: 'Réessayer' }, { timeout: 4000 }))
    await user.click(await screen.findByRole('button', { name: 'Aller chez ma banque' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith(BANK_URL))
    expect(starts).toEqual([{ id: expect.stringMatching(/^[0-9a-f-]{36}$/), purpose: 'new', account_use: 'joint', aspsp: BRANCH }])
    // « Étape d'avant » rouvre le choix de la banque, pour en prendre une autre.
    await user.click(screen.getByRole('button', { name: 'Étape d’avant' }))
    expect(await screen.findByRole('searchbox', { name: 'Cherche ta banque' })).toBeTruthy()
  })

  it.each([
    ['un compte perso', { account_use: 'personal', purpose: 'new', supersedes: null, aspsp: BRANCH }, 'Brancher un compte perso', `/budget/banque/perso?${IN_BRANCH}`],
    ['le renouvellement du joint', { account_use: 'joint', purpose: 'renew', supersedes: REPLACED, aspsp: BRANCH }, 'Renouveler l’accès à la banque', '/budget/banque/renouveler'],
    ['la reprise du joint', { account_use: 'joint', purpose: 'take_over', supersedes: REPLACED, aspsp: BRANCH }, 'Reprendre le compte joint', '/budget/banque/reprendre'],
    ['le renouvellement d’un compte perso', { account_use: 'personal', purpose: 'renew', supersedes: REPLACED, aspsp: BRANCH }, 'Renouveler l’accès à la banque', `/budget/banque/renouveler?compte=${REPLACED}`],
    ['le changement de banque du joint', { account_use: 'joint', purpose: 'change_bank', supersedes: REPLACED, aspsp: BRANCH }, 'Changer de banque', `/budget/banque/changer?${IN_BRANCH}`],
  ] satisfies [string, ReturnedRequest, string, string][])('l’accord refusé pour %s : le titre de cette demande, et « Réessayer » la reprend', async (_name, request, heading, retry) => {
    serveur.use(http.post(`${API}/budget/bank-authorizations/returns`, () => HttpResponse.json({ outcome: 'refused', ...request })))
    const first = mount([`${RETURN}?state=${RETURN_TOKEN}&error=access_denied`])
    expect(await screen.findByText('Tu as dit non à ta banque.', undefined, { timeout: 4000 })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Réessayer' }).getAttribute('href')).toBe(retry)
    // L'adresse nettoyée garde la demande : recharger la page dit la même chose, sans second échange.
    const cleaned = first.routeur.state.location.href
    document.body.innerHTML = ''
    mount([cleaned])
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Réessayer' }).getAttribute('href')).toBe(retry)
    expect(requests.filter((request) => request.endsWith('/returns'))).toHaveLength(1)
  })

  it('une adresse de retour retouchée ne désigne aucune demande : le retour dit ce qu’il sait, sans rien inventer', async () => {
    mount([`${RETURN}?issue=refused&usage=personal&geste=renew&remplace=pas-un-identifiant`])
    expect(await screen.findByText('Tu as dit non à ta banque.', undefined, { timeout: 4000 })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1, name: 'Brancher le compte joint' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Réessayer' }).getAttribute('href')).toBe('/budget/banque')
    expect(requests).toEqual([])
  })

  it('un nom de banque retouché, trop long pour en être un, n’est pas repris : « Réessayer » repart du choix de la banque', async () => {
    mount([`${RETURN}?issue=refused&usage=joint&geste=new&banque=${'x'.repeat(121)}`])
    expect(await screen.findByText('Tu as dit non à ta banque.', undefined, { timeout: 4000 })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Réessayer' }).getAttribute('href')).toBe('/budget/banque')
  })

  it('aucun compte à proposer, ceux de la banque déjà branchés : Popote le dit, rien de neuf n’est branché', async () => {
    serveur.use(http.post(`${API}/budget/bank-authorizations/returns`, () => HttpResponse.json({ outcome: 'no_accounts', ...JOINT_NEW })))
    mount()
    expect(
      await screen.findByRole('heading', { name: 'Rien de neuf à brancher. Les comptes que ta banque m’a donnés sont déjà branchés.' }, { timeout: 4000 }),
    ).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Plus tard' })).toBeTruthy()
  })

  it('sans session (expirée, autre navigateur) : l’échange passe, la connexion est demandée sur l’adresse nettoyée, puis le compte se choisit', async () => {
    const user = userEvent.setup()
    session = false
    const statuses: number[] = []
    serveur.events.on('response:mocked', ({ request, response }) => {
      if (!request.url.endsWith('/returns')) statuses.push(response.status)
    })
    const { routeur, entries } = mount()
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/entrer'), { timeout: 4000 })
    expect(routeur.state.location.search).toMatchObject({ retour: CLEANED })
    expect(requests[0]).toBe('POST /budget/bank-authorizations/returns')
    expect(statuses.length).toBeGreaterThan(0)
    expect(statuses.every((status) => status === 401)).toBe(true)
    noTokenAnywhere(entries, routeur)

    // La personne se connecte ; « Entrer » la ramène à l'adresse de retour : la demande reprend depuis le serveur.
    session = true
    await routeur.navigate({ href: CLEANED })
    await user.click(await accountChoice())
    expect(returns).toHaveLength(1)
    noTokenAnywhere(entries, routeur)
  })

  it('recharger la page du retour reprend au même endroit, sans second échange', async () => {
    const first = mount()
    await accountChoice()
    const cleaned = first.routeur.state.location.href
    expect(cleaned).toBe(CLEANED)
    document.body.innerHTML = ''
    mount([cleaned])
    await accountChoice()
    expect(returns).toHaveLength(1)
  })

  it('recharger pendant la première lecture reprend la lecture en cours', async () => {
    connections = [connection({ state: 'reading', accounts: [{ id: JOINT_ACCOUNT, last4: '4821', kind: 'CACC', chosen: true }] })]
    let polls = 0
    serveur.use(
      http.post(`${API}/budget/bank-readings`, () => problem(409, 'lecture_en_cours')),
      http.get(`${API}/budget/bank-connections`, () => {
        polls += 1
        return HttpResponse.json({ items: polls > 2 ? [connection({ state: 'connected' })] : connections, next_cursor: null })
      }),
    )
    mount([`${RETURN}?issue=received`])
    expect(await screen.findByRole('progressbar', { name: 'Je lis vos 90 derniers jours…' }, { timeout: 4000 })).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: 'La première lecture' }))
    await waitFor(() => expect(bubbleText()).toBe('C’est branché ! Je range ce soir, et tu valides.'), { timeout: 8000 })
    expect(screen.getByRole('link', { name: 'Voir mon budget' })).toBeTruthy()
  }, 15_000)

  it('la personne a quitté le foyer entre-temps : rien n’est branché', async () => {
    serveur.use(
      http.post(`${API}/budget/bank-authorizations/returns`, () => problem(404, 'autorisation_introuvable')),
      http.get(`${API}/me`, () => HttpResponse.json({ ...SAM, household: null })),
    )
    mount()
    expect(await screen.findByText('Le délai est dépassé.', undefined, { timeout: 4000 })).toBeTruthy()
    expect(requests.some((request) => request.includes('bank-connections'))).toBe(false)
  })

  it('le retour du navigateur après le retour de la banque ne rejoue rien et ne retrouve pas le jeton', async () => {
    const { routeur, entries } = mount(['/budget/banque', FROM_BANK])
    await accountChoice()
    routeur.history.back()
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/budget/banque'))
    routeur.history.forward()
    await waitFor(() => expect(routeur.state.location.href).toBe(CLEANED))
    await accountChoice()
    expect(returns).toHaveLength(1)
    noTokenAnywhere(entries, routeur)
  })

  it('ne garde rien dans le stockage du navigateur', async () => {
    const writes = vi.spyOn(Storage.prototype, 'setItem')
    mount()
    await accountChoice()
    expect(writes).not.toHaveBeenCalled()
  })
})

// Un compte perso (§ 11.6) : le même retour, avec un ou plusieurs comptes à cocher, sa confirmation, et toute la lecture du
// consentement. Le compte joint de Sam, déjà branché, n'est plus proposé : l'API ne le rend pas.
describe('brancher un compte perso : le retour de la banque', () => {
  const PERSONAL = '00000000-0000-4000-8000-0000000000e7'
  const CURRENT = '00000000-0000-4000-8000-0000000000c1'
  const SAVINGS = '00000000-0000-4000-8000-0000000000c2'
  const CARD = '00000000-0000-4000-8000-0000000000c3'
  const PROPOSED = [
    { id: CURRENT, last4: '1111', kind: 'CACC' as const, chosen: false },
    { id: SAVINGS, last4: '2222', kind: 'SVGS' as const, chosen: false },
    { id: CARD, last4: '3333', kind: 'CARD' as const, chosen: false },
  ]
  const jointInPlace = () => connection({ state: 'connected', valid_until: '2027-03-01T00:00:00Z', accounts: [{ id: JOINT_ACCOUNT, last4: '4821', kind: 'CACC', chosen: true }] })
  const personal = (overrides: Partial<BankConnection> = {}) =>
    connection({ id: PERSONAL, account_use: 'personal', valid_until: '2027-05-20T00:00:00Z', accounts: PROPOSED, ...overrides })
  const chosen = (ids: string[]) => PROPOSED.filter((account) => ids.includes(account.id)).map((account) => ({ ...account, chosen: true }))
  const box = (last4: string) => screen.findByRole('checkbox', { name: `Finit par ${last4}` }, { timeout: 4000 })
  const connectPersonal = (name: RegExp | string = /^Brancher ce/) => screen.getByRole('button', { name })

  function answersPersonalReading(outcomes: ('running' | 'ok')[] = ['ok']) {
    const posts: { key: string | null; body: unknown }[] = []
    serveur.use(
      http.put(`${API}/budget/bank-connections/:id/accounts`, async ({ request }) => {
        const body = (await request.json()) as { account_ids: string[] }
        posts.push({ key: request.headers.get('If-Match'), body })
        connections = [jointInPlace(), personal({ state: 'reading', version: 4, accounts: chosen(body.account_ids) })]
        return HttpResponse.json(connections[1])
      }),
      http.post(`${API}/budget/bank-readings`, async ({ request }) => {
        const body = (await request.json()) as { id: string }
        posts.push({ key: request.headers.get('Idempotency-Key'), body })
        return HttpResponse.json(reading({ id: body.id, connection_id: PERSONAL, account_id: null, outcome: outcomes[0] ?? 'ok', new_operations: outcomes[0] === 'running' ? 0 : 57 }), { status: 201 })
      }),
      http.get(`${API}/budget/bank-readings/:id`, ({ params }) => {
        const outcome = outcomes.length > 1 ? outcomes.shift()! : outcomes[0]!
        return HttpResponse.json(reading({ id: String(params.id), connection_id: PERSONAL, account_id: null, outcome, new_operations: 57 }))
      }),
    )
    return posts
  }

  beforeEach(() => {
    connections = [jointInPlace(), personal()]
    returned = { account_use: 'personal', purpose: 'new', supersedes: null, aspsp: BRANCH }
  })

  it('propose ses comptes à cocher, aucun d’avance, puis branche ceux qui sont cochés et lit tout le consentement', async () => {
    const user = userEvent.setup()
    const posts = answersPersonalReading()
    mount()
    await box('1111')
    expect(screen.getByRole('heading', { level: 1, name: 'Brancher un compte perso' })).toBeInTheDocument()
    expect(bubbleText()).toBe('Trois comptes ! Lesquels je regarde ?')
    expect(screen.getByRole('heading', { level: 2, name: 'Tes comptes perso' })).toBeInTheDocument()
    const boxes = screen.getAllByRole('checkbox') as HTMLInputElement[]
    expect(boxes.map((input) => input.labels?.[0]?.textContent)).toEqual(['Finit par 1111', 'Finit par 2222', 'Finit par 3333'])
    expect(boxes.every((input) => !input.checked)).toBe(true)
    expect(screen.queryByRole('radio')).toBeNull()
    expect(connectPersonal('Brancher ce compte perso').getAttribute('aria-disabled')).toBe('true')
    expect(await verifieAxe(document.body)).toEqual([])

    // Un seul : la confirmation de la spec, au mot près. « Non » n’écrit rien.
    await user.click(await box('1111'))
    await user.click(connectPersonal('Brancher ce compte perso'))
    const one = await screen.findByRole('group', { name: 'Léa verra les opérations de ce compte. C’est bien ton compte perso\u202f?' })
    expect(document.activeElement).toBe(one)
    await user.click(within(one).getByRole('button', { name: 'Non' }))
    expect(posts).toEqual([])

    // Deux : la confirmation le dit au pluriel ; décocher en retire un.
    await user.click(await box('2222'))
    await user.click(await box('3333'))
    await user.click(await box('3333'))
    await user.click(connectPersonal('Brancher ces comptes perso'))
    const two = await screen.findByRole('group', { name: 'Léa verra les opérations de ces comptes. Ce sont bien tes comptes perso\u202f?' })
    await user.click(within(two).getByRole('button', { name: 'Oui, ce sont eux' }))
    expect(await screen.findByText('57 opérations lues')).toBeTruthy()
    expect(posts[0]).toEqual({ key: '"v3"', body: { account_ids: [CURRENT, SAVINGS], confirmation: 'confirm_personal' } })
    // Tout le consentement, pas un seul de ses comptes : sans `account_id`.
    expect(posts[1]?.body).toMatchObject({ connection_id: PERSONAL, account_id: null })
    // Un compte perso de plus n'est pas un renouvellement, même avec le joint de Sam en place.
    expect(bubbleText()).toBe('57 opérations. Je les range ce soir, et tu valides.')
  })

  it('montre l’avancement de la lecture de ses 90 derniers jours, sous le titre du compte perso', async () => {
    const user = userEvent.setup()
    answersPersonalReading(['running', 'ok'])
    mount()
    await user.click(await box('1111'))
    await user.click(connectPersonal())
    await user.click(await screen.findByRole('button', { name: 'Oui, c’est lui' }))
    expect(await screen.findByRole('progressbar', { name: 'Je lis tes 90 derniers jours…' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1, name: 'Brancher un compte perso' })).toBeInTheDocument()
    expect(await screen.findByText('57 opérations lues', undefined, { timeout: 8000 })).toBeTruthy()
  }, 15_000)

  it('sans réponse au choix, « Vérifier » trouve les comptes branchés et lit tout le consentement', async () => {
    const user = userEvent.setup()
    const posts = answersPersonalReading()
    serveur.use(
      http.put(`${API}/budget/bank-connections/:id/accounts`, () => {
        connections = [jointInPlace(), personal({ state: 'reading', version: 4, accounts: chosen([CURRENT]) })]
        return HttpResponse.error()
      }),
    )
    mount()
    await user.click(await box('1111'))
    await user.click(connectPersonal())
    await user.click(await screen.findByRole('button', { name: 'Oui, c’est lui' }))
    await user.click(await screen.findByRole('button', { name: 'Vérifier' }))
    expect(await screen.findByText('57 opérations lues')).toBeTruthy()
    expect(posts.map((post) => post.body)).toEqual([expect.objectContaining({ connection_id: PERSONAL, account_id: null })])
  })

  it('recharger pendant la lecture reprend celle de tout le consentement', async () => {
    connections = [jointInPlace(), personal({ state: 'reading', accounts: chosen([CURRENT, SAVINGS]) })]
    const posts = answersPersonalReading()
    mount([`${RETURN}?issue=received&usage=personal&geste=new`])
    expect(await screen.findByText('57 opérations lues', undefined, { timeout: 4000 })).toBeTruthy()
    expect(posts.map((post) => post.body)).toEqual([expect.objectContaining({ connection_id: PERSONAL, account_id: null })])
  })

  it('revenue pour un autre compte perso pendant qu’une lecture tourne, propose les comptes à cocher', async () => {
    const elsewhere = connection({ id: '00000000-0000-4000-8000-0000000000e8', account_use: 'personal', state: 'reading', accounts: chosen([CARD]) })
    connections = [jointInPlace(), elsewhere, personal()]
    const posts = answersPersonalReading()
    mount()
    expect(await box('1111')).not.toBeChecked()
    expect(posts).toEqual([])
  })

  it('un choix laissé en plan plus tôt ne passe pas devant la demande qui revient : la plus récente l’emporte', async () => {
    const abandoned = connection({
      id: '00000000-0000-4000-8000-0000000000e9',
      account_use: 'personal',
      valid_until: '2027-01-10T00:00:00Z',
      accounts: [{ id: '00000000-0000-4000-8000-0000000000c9', last4: '9999', kind: 'CACC', chosen: false }],
    })
    connections = [jointInPlace(), abandoned, personal()]
    mount()
    expect(await box('1111')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Finit par 9999' })).toBeNull()
  })

  // Renouveler un compte perso (§ 11.4, § 11.6) : la banque revient pour l'accès qui remplace celui en place.
  const RENEWED = '00000000-0000-4000-8000-0000000000e6'
  const inPlace = () => personal({ id: RENEWED, state: 'connected', valid_until: '2026-12-20T00:00:00Z', accounts: chosen([CURRENT]) })

  it('après Renouveler un compte perso, l’écran dit le renouvellement, et la lecture finie « C’est reparti ! » et la nouvelle date de fin', async () => {
    const user = userEvent.setup()
    answersPersonalReading()
    connections = [jointInPlace(), inPlace(), personal()]
    returned = { account_use: 'personal', purpose: 'renew', supersedes: RENEWED, aspsp: BRANCH }
    mount()
    await user.click(await box('1111'))
    expect(screen.getByRole('heading', { level: 1, name: 'Renouveler l’accès à la banque' })).toBeInTheDocument()
    await user.click(connectPersonal())
    await user.click(await screen.findByRole('button', { name: 'Oui, c’est lui' }))
    expect(await screen.findByRole('link', { name: 'Voir mon budget' })).toBeTruthy()
    expect(bubbleText()).toBe('C’est reparti ! Jusqu’au 20 mai 2027.')
    expect(screen.getByRole('heading', { level: 1, name: 'Renouveler l’accès à la banque' })).toBeInTheDocument()
    renewalAlone()
  })

  it('recharger pendant la lecture d’un renouvellement finit encore sur « C’est reparti ! »', async () => {
    connections = [jointInPlace(), inPlace(), personal({ state: 'reading', accounts: chosen([CURRENT]) })]
    answersPersonalReading()
    mount([`${RETURN}?issue=received&usage=personal&geste=renew&remplace=${RENEWED}`])
    expect(await screen.findByRole('link', { name: 'Voir mon budget' }, { timeout: 4000 })).toBeTruthy()
    expect(bubbleText()).toBe('C’est reparti ! Jusqu’au 20 mai 2027.')
    expect(screen.getByRole('heading', { level: 1, name: 'Renouveler l’accès à la banque' })).toBeInTheDocument()
    renewalAlone()
  })
})
