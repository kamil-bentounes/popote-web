import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { verifieAxe } from '../../test/axe'
import { erreurs } from '../../textes/erreurs'
import { COMMON_BANKS, CONNECTION } from '../../test/budget-bank'
import { API, bubbleText, mount, SAM } from '../../test/budget-setup'
import { BANK_URL, fakeBank, jointConnection, PERSONAL_CONNECTION, personalConnection } from '../../test/budget-settings'
import { browser } from './leave'

// Renouveler et reprendre l'accès au compte joint (spec du monde Budget, § 11.2 et § 11.4) : les promesses, puis la banque du
// consentement remplacé. Sur le vrai arbre de routes ; seul le réseau est simulé.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => serveur.use(http.get(`${API}/me`, () => HttpResponse.json(SAM))))
afterEach(() => {
  serveur.resetHandlers()
  vi.restoreAllMocks()
})
afterAll(() => serveur.close())

const KEY = expect.stringMatching(/^"[0-9a-f-]{36}"$/)
const ID = expect.stringMatching(/^[0-9a-f-]{36}$/)
const LEA_S_VIEW = jointConnection({ owner: { first_name: 'Sam', is_me: false }, can_manage: false })

async function goes(at: string) {
  const user = userEvent.setup()
  const assign = vi.spyOn(browser, 'assign').mockImplementation(() => undefined)
  const rendu = mount({ at })
  await user.click(await screen.findByRole('button', { name: 'Aller chez ma banque' }, { timeout: 4000 }))
  await waitFor(() => expect(assign).toHaveBeenCalledWith(BANK_URL))
  return rendu
}

describe('Renouveler l’accès', () => {
  it('montre les promesses, puis part chez la banque pour remplacer l’accès de celui qui l’a donné', async () => {
    const api = fakeBank(serveur, { connections: [jointConnection({ state: 'expired' }), personalConnection()] })
    const { container } = await goes('/budget/banque/renouveler')
    expect(document.title).toBe('Renouveler l’accès à la banque · Popote')
    expect(screen.getByRole('heading', { level: 1, name: 'Renouveler l’accès à la banque' })).toBeInTheDocument()
    expect(bubbleText()).toBe('Je t’envoie chez ta banque : c’est elle qui te demande ton accord.')
    expect(api.sent).toEqual([
      { method: 'POST', path: '/budget/bank-authorizations', ifMatch: null, key: KEY, body: { id: ID, purpose: 'renew', account_use: 'joint', supersedes: CONNECTION } },
    ])
    await verifieAxe(container)
  })

  it('n’a rien à renouveler quand l’accès n’est pas le sien : rien ne part, la page ramène aux réglages', async () => {
    const api = fakeBank(serveur, { connections: [LEA_S_VIEW] })
    mount({ at: '/budget/banque/renouveler' })
    expect(await screen.findByRole('link', { name: 'Retour aux réglages' }, { timeout: 4000 })).toHaveAttribute('href', '/budget/reglages')
    expect(bubbleText()).toBe('Il n’y a plus d’accès à renouveler. Il a changé entre-temps.')
    expect(screen.queryByRole('button', { name: 'Aller chez ma banque' })).not.toBeInTheDocument()
    expect(api.sent).toEqual([])
  })

  it('ne renouvelle pas un compte joint encore en train d’être choisi', async () => {
    fakeBank(serveur, { connections: [jointConnection({ state: 'choosing_account' })] })
    mount({ at: '/budget/banque/renouveler' })
    expect(await screen.findByRole('link', { name: 'Retour aux réglages' }, { timeout: 4000 })).toBeInTheDocument()
  })
})

// Un compte perso se renouvelle par son titulaire seul, celui que la ligne « Comptes perso » désigne (§ 11.6).
describe('Renouveler l’accès à un compte perso', () => {
  const RENEW_PERSONAL = `/budget/banque/renouveler?compte=${PERSONAL_CONNECTION}`

  it('part chez la banque pour remplacer ce compte perso, avec la promesse sans solde', async () => {
    const api = fakeBank(serveur, { connections: [jointConnection(), personalConnection({ state: 'expired' })] })
    await goes(RENEW_PERSONAL)
    expect(screen.getByRole('heading', { level: 1, name: 'Renouveler l’accès à la banque' })).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Avant de partir' })).toHaveTextContent('Date, montant, libellé. Rien d’autre.')
    expect(api.sent.map((sent) => sent.body)).toEqual([{ id: ID, purpose: 'renew', account_use: 'personal', supersedes: PERSONAL_CONNECTION }])
  })

  it.each([
    ['de Léa', [jointConnection(), personalConnection({ owner: { first_name: 'Léa', is_me: false }, can_manage: false })]],
    ['débranché entre-temps', [jointConnection()]],
    ['encore en train d’être choisi', [jointConnection(), personalConnection({ state: 'choosing_account' })]],
  ])('n’a rien à renouveler pour un compte perso %s : rien ne part', async (_case, connections) => {
    const api = fakeBank(serveur, { connections })
    mount({ at: RENEW_PERSONAL })
    expect(await screen.findByRole('link', { name: 'Retour aux réglages' }, { timeout: 4000 })).toBeInTheDocument()
    expect(bubbleText()).toBe('Il n’y a plus d’accès à renouveler. Il a changé entre-temps.')
    expect(api.sent).toEqual([])
  })

  it('l’identifiant d’un compte joint ne renouvelle pas le joint par ce chemin', async () => {
    const api = fakeBank(serveur, { connections: [jointConnection(), personalConnection()] })
    mount({ at: `/budget/banque/renouveler?compte=${CONNECTION}` })
    expect(await screen.findByRole('link', { name: 'Retour aux réglages' }, { timeout: 4000 })).toBeInTheDocument()
    expect(api.sent).toEqual([])
  })
})

describe('Reprendre le compte joint', () => {
  it('l’autre membre refait l’accord chez la banque du compte joint, qui remplace l’accès de Sam', async () => {
    const api = fakeBank(serveur, { connections: [LEA_S_VIEW] })
    await goes('/budget/banque/reprendre')
    expect(document.title).toBe('Reprendre le compte joint · Popote')
    expect(screen.getByRole('heading', { level: 1, name: 'Reprendre le compte joint' })).toBeInTheDocument()
    expect(api.sent.map((sent) => sent.body)).toEqual([{ id: ID, purpose: 'take_over', account_use: 'joint', supersedes: CONNECTION }])
  })

  it('n’a rien à reprendre quand l’accès est déjà le sien', async () => {
    const api = fakeBank(serveur)
    mount({ at: '/budget/banque/reprendre' })
    expect(await screen.findByRole('link', { name: 'Retour aux réglages' }, { timeout: 4000 })).toBeInTheDocument()
    expect(bubbleText()).toBe('Il n’y a plus d’accès à reprendre. Il a changé entre-temps.')
    expect(api.sent).toEqual([])
  })

  it('une demande refusée le dit, et se rejoue avec le même identifiant et la même clé', async () => {
    const user = userEvent.setup()
    const assign = vi.spyOn(browser, 'assign').mockImplementation(() => undefined)
    const api = fakeBank(serveur, { connections: [LEA_S_VIEW] })
    let refused = true
    serveur.use(
      http.post(`${API}/budget/bank-authorizations`, async ({ request }) => {
        if (!refused) return
        refused = false
        api.sent.push({ method: 'POST', path: '', ifMatch: null, key: request.headers.get('Idempotency-Key'), body: await request.json() })
        return HttpResponse.json({ status: 503, code: 'banque_indisponible' }, { status: 503, headers: { 'Content-Type': 'application/problem+json' } })
      }),
    )
    mount({ at: '/budget/banque/reprendre' })
    await user.click(await screen.findByRole('button', { name: 'Aller chez ma banque' }, { timeout: 4000 }))
    expect(await screen.findByRole('alert')).toHaveTextContent(erreurs.serveur)
    expect(assign).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Aller chez ma banque' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith(BANK_URL))
    const [first, second] = api.sent
    expect(second?.body).toEqual(first?.body)
    expect(second?.key).toBe(first?.key)
  })
})

// Changer de banque (§ 11.2 et § 12) : celui qui a donné l'accès choisit la nouvelle banque du compte joint, dont l'accord remplace le sien.
describe('Changer de banque', () => {
  const lists = () => serveur.use(http.get(`${API}/budget/banks`, () => HttpResponse.json({ items: COMMON_BANKS, next_cursor: null })))

  it('celui qui a branché choisit la nouvelle banque, puis part chez elle pour remplacer son accès', async () => {
    const user = userEvent.setup()
    const assign = vi.spyOn(browser, 'assign').mockImplementation(() => undefined)
    const api = fakeBank(serveur)
    lists()
    const { container } = mount({ at: '/budget/banque/changer' })
    await user.click(await screen.findByRole('button', { name: 'La Banque Postale' }, { timeout: 4000 }))
    expect(document.title).toBe('Changer de banque · Popote')
    expect(screen.getByRole('heading', { level: 1, name: 'Changer de banque' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Plus tard' })).toHaveAttribute('href', '/budget/reglages')
    await user.click(await screen.findByRole('button', { name: 'Aller chez ma banque' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith(BANK_URL))
    expect(api.sent.map((sent) => sent.body)).toEqual([
      { id: ID, purpose: 'change_bank', account_use: 'joint', aspsp: { name: 'La Banque Postale', country: 'FR' }, supersedes: CONNECTION },
    ])
    await verifieAxe(container)
  })

  it('demande la nouvelle banque du compte joint, et « Plus tard » ramène aux réglages', async () => {
    fakeBank(serveur)
    lists()
    mount({ at: '/budget/banque/changer' })
    await screen.findByRole('button', { name: 'La Banque Postale' }, { timeout: 4000 })
    expect(bubbleText()).toBe('La nouvelle banque. Le compte joint est dans laquelle ?')
    expect(screen.getByRole('link', { name: 'Plus tard' })).toHaveAttribute('href', '/budget/reglages')
  })

  it('l’autre membre n’a pas de banque à changer : rien ne part, la page ramène aux réglages', async () => {
    const api = fakeBank(serveur, { connections: [LEA_S_VIEW] })
    lists()
    mount({ at: '/budget/banque/changer' })
    expect(await screen.findByRole('link', { name: 'Retour aux réglages' }, { timeout: 4000 })).toHaveAttribute('href', '/budget/reglages')
    expect(bubbleText()).toBe('Il n’y a plus d’accès à remplacer. Il a changé entre-temps.')
    expect(screen.queryByRole('button', { name: 'La Banque Postale' })).not.toBeInTheDocument()
    expect(api.sent).toEqual([])
  })
})
