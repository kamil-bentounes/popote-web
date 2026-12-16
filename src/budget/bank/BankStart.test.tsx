import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { creeRouteur } from '../../router'
import { verifieAxe } from '../../test/axe'
import { bankEntry, COMMON_BANKS } from '../../test/budget-bank'
import { MotionProvider } from '../../ui/MotionProvider'
import { browser } from './leave'

// Le départ vers la banque (étapes 1 à 3 du § 11.1) sur le VRAI arbre de routes et le vrai client : seul le réseau est simulé.
const API = 'http://localhost:3000/api/v1'
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const BANK_URL = 'https://banque.exemple/autoriser?demande=1'

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
let searches: URLSearchParams[] = []
beforeEach(() => {
  searches = []
  serveur.use(
    http.get(`${API}/me`, () => HttpResponse.json(SAM)),
    http.get(`${API}/budget/banks`, ({ request }) => {
      const params = new URL(request.url).searchParams
      searches.push(params)
      const query = params.get('query')
      const group = params.get('group')
      if (group === 'Caisse d’Épargne') {
        const branches = [bankEntry('Caisse d’Épargne Île-de-France'), bankEntry('Caisse d’Épargne Bretagne Pays de Loire')]
        return HttpResponse.json({ items: branches.filter((branch) => query === null || branch.name.includes(query)), next_cursor: null })
      }
      if (query !== null) return HttpResponse.json({ items: COMMON_BANKS.filter((bank) => bank.name.includes(query)), next_cursor: null })
      const all = [...COMMON_BANKS, bankEntry('Boursorama'), bankEntry('Crédit Agricole', { group: { name: 'Crédit Agricole' }, entities_count: 39 })]
      return HttpResponse.json({ items: all.slice(0, Number(params.get('limit'))), next_cursor: null })
    }),
  )
})
afterEach(() => {
  serveur.resetHandlers()
  vi.restoreAllMocks()
})
afterAll(() => serveur.close())

function mount(address = '/budget/banque') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [address] }) })
  render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  return { routeur }
}

const problem = (status: number, code: string) =>
  HttpResponse.json({ type: `https://notre-popote.fr/problemes/${code}`, title: 'x', status, code }, { status, headers: { 'Content-Type': 'application/problem+json' } })

const plain = (text: string | null) => (text ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()
const bubbleText = () => plain(screen.queryAllByRole('status').find((region) => region.classList.contains('bulle'))?.textContent ?? '')
const banks = () => within(screen.getByRole('list', { name: /Les banques|Les caisses/ })).getAllByRole('button').map((button) => plain(button.textContent))

async function opens() {
  const rendu = mount()
  await screen.findByRole('button', { name: 'Crédit Mutuel' }, { timeout: 4000 })
  return rendu
}

async function goesToPromises(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'La Banque Postale' }))
  await screen.findByRole('button', { name: 'Aller chez ma banque' })
}

describe('brancher le compte joint : le départ', () => {
  it('demande la banque du compte joint : les plus courantes, puis toutes, le focus sur la première', async () => {
    await opens()
    expect(document.title).toBe('Brancher le compte joint · Popote')
    expect(screen.getByRole('heading', { level: 1, name: 'Brancher le compte joint' })).toBeTruthy()
    expect(bubbleText()).toBe('Le compte joint. Il est dans quelle banque ?')
    expect(screen.getByRole('searchbox', { name: 'Cherche ta banque' })).toBeTruthy()
    expect(banks()).toEqual(['CMCrédit Mutuel', 'BPBanque Populaire', 'CECaisse d’Épargne', 'LBLa Banque Postale'])
    expect(searches[0]?.get('limit')).toBe('4')

    await userEvent.setup().click(screen.getByRole('button', { name: 'Toutes les banques' }))
    await screen.findByRole('button', { name: 'Boursorama' })
    expect(searches.at(-1)?.get('limit')).toBe('100')
    expect(screen.queryByRole('button', { name: 'Toutes les banques' })).toBeNull()
    // « Toutes les banques » part avec son geste : le focus ne tombe pas sur la page.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Crédit Mutuel' })).toHaveFocus())
  })

  it('cherche une banque, et dit quand il n’en trouve aucune', async () => {
    const user = userEvent.setup()
    await opens()
    await user.type(screen.getByRole('searchbox', { name: 'Cherche ta banque' }), 'Postale')
    await waitFor(() => expect(banks()).toEqual(['LBLa Banque Postale']))
    expect(searches.at(-1)?.get('query')).toBe('Postale')

    await user.clear(screen.getByRole('searchbox', { name: 'Cherche ta banque' }))
    await user.type(screen.getByRole('searchbox', { name: 'Cherche ta banque' }), 'Zzz')
    await waitFor(() =>
      expect(screen.getByRole('searchbox', { name: 'Cherche ta banque', description: 'Je ne trouve aucune banque pour «\u202fZzz\u202f». Essaie un autre nom.' })).toBeTruthy(),
    )
    expect(document.querySelectorAll('#contenu [role="status"], #contenu output')).toHaveLength(1)
  })

  it('« Plus de banques » ajoute la page suivante que l’API rend ; la dernière, le focus va à sa première banque', async () => {
    const user = userEvent.setup()
    serveur.use(
      http.get(`${API}/budget/banks`, ({ request }) => {
        const params = new URL(request.url).searchParams
        searches.push(params)
        if (params.get('limit') === '4') return HttpResponse.json({ items: COMMON_BANKS, next_cursor: null })
        return params.get('cursor') === 'page-2'
          ? HttpResponse.json({ items: [bankEntry('Boursorama')], next_cursor: null })
          : HttpResponse.json({ items: COMMON_BANKS, next_cursor: 'page-2' })
      }),
    )
    await opens()
    await user.click(screen.getByRole('button', { name: 'Toutes les banques' }))
    await user.click(await screen.findByRole('button', { name: 'Plus de banques' }))
    await screen.findByRole('button', { name: 'Boursorama' })
    expect(banks()).toEqual(['CMCrédit Mutuel', 'BPBanque Populaire', 'CECaisse d’Épargne', 'LBLa Banque Postale', 'BBoursorama'])
    expect(searches.at(-1)?.get('cursor')).toBe('page-2')
    expect(screen.queryByRole('button', { name: 'Plus de banques' })).toBeNull()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Boursorama' })).toHaveFocus())
  })

  it('la liste des banques ne répond pas : le dit, et « Réessayer » la relit, le focus sur la première banque', async () => {
    const user = userEvent.setup()
    let down = true
    serveur.use(http.get(`${API}/budget/banks`, () => (down ? problem(503, 'banque_indisponible') : HttpResponse.json({ items: COMMON_BANKS, next_cursor: null }))))
    mount()
    expect((await screen.findByRole('alert')).textContent).toBe('La liste des banques ne répond pas. Réessaie dans un moment.')
    down = false
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    await screen.findByRole('button', { name: 'Crédit Mutuel' })
    expect(screen.queryByRole('alert')).toBeNull()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Crédit Mutuel' })).toHaveFocus())
  })

  it.each([
    ['le compte joint', '/budget/banque'],
    ['un compte perso', '/budget/banque/perso'],
  ])('sans banque branchée au serveur (%s) : annonce le branchement à venir, sans « Réessayer »', async (_case, address) => {
    serveur.use(http.get(`${API}/budget/banks`, () => problem(503, 'banque_non_configuree')))
    mount(address)
    expect((await screen.findByRole('alert')).textContent).toBe('Le branchement de la banque arrive bientôt.')
    expect(screen.queryByRole('button', { name: 'Réessayer' })).toBeNull()
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Toutes les banques' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Plus tard' })).toBeTruthy()
  })

  it('une banque sans caisse saute l’étape de la caisse et montre les quatre promesses', async () => {
    const user = userEvent.setup()
    await opens()
    await goesToPromises(user)
    expect(screen.queryByText(/Et ta caisse/)).toBeNull()
    expect(searches.some((params) => params.has('group'))).toBe(false)
    expect(bubbleText()).toBe('Je t’envoie chez ta banque : c’est elle qui te demande ton accord.')
    const promises = within(screen.getByRole('list', { name: 'Avant de partir' })).getAllByRole('listitem').map((item) => plain(item.textContent))
    expect(promises).toEqual([
      'Je lis, c’est tout. Je ne peux rien payer, rien virer.',
      'Matin et soir. Et quand tu touches « Actualiser ». Jamais plus de 4 fois par jour sans toi.',
      'Date, montant, libellé, et le solde du compte. Rien d’autre.',
      'Tous les 180 jours, ta banque te redemande ton accord.',
    ])
    // Le focus suit l'étape : il est sur son titre.
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Avant de partir' }))
    expect(await verifieAxe(document.body)).toEqual([])
  })

  it('une banque à caisses demande la caisse, dont le nom et le nombre viennent de l’API', async () => {
    const user = userEvent.setup()
    await opens()
    await user.click(screen.getByRole('button', { name: 'Caisse d’Épargne' }))
    expect(await screen.findByText('Caisse d’Épargne a 15 caisses. Je retiens la tienne : tu ne la choisis qu’une fois.')).toBeTruthy()
    expect(bubbleText()).toBe('Et ta caisse ? Celle de ta région.')
    await screen.findByRole('button', { name: 'Caisse d’Épargne Île-de-France' })
    expect(searches.at(-1)?.get('group')).toBe('Caisse d’Épargne')
    await user.type(screen.getByRole('searchbox', { name: 'Ta région, ta ville' }), 'Bretagne')
    await waitFor(() => expect(banks()).toEqual(['CECaisse d’Épargne Bretagne Pays de Loire']))
    await user.click(screen.getByRole('button', { name: 'Caisse d’Épargne Bretagne Pays de Loire' }))
    expect(await screen.findByRole('button', { name: 'Aller chez ma banque' })).toBeTruthy()
    // « Étape d'avant » revient à la caisse, puis à la banque ; le focus va à ce qui avait ouvert l'étape quittée (§ 18).
    await user.click(screen.getByRole('button', { name: 'Étape d’avant' }))
    expect(await screen.findByRole('searchbox', { name: 'Ta région, ta ville' })).toBeTruthy()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Caisse d’Épargne Bretagne Pays de Loire' })).toHaveFocus())
    await user.click(screen.getByRole('button', { name: 'Étape d’avant' }))
    expect(await screen.findByRole('searchbox', { name: 'Cherche ta banque' })).toBeTruthy()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Caisse d’Épargne' })).toHaveFocus())
  })

  it('aller et retour entre la banque et sa caisse : un seul titre d’étape à la fois', async () => {
    const user = userEvent.setup()
    await opens()
    const stepTitles = () => screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
    for (let round = 0; round < 2; round++) {
      await user.click(await screen.findByRole('button', { name: 'Caisse d’Épargne' }))
      await screen.findByRole('searchbox', { name: 'Ta région, ta ville' })
      expect(stepTitles()).toEqual(['Ta caisse'])
      await user.click(screen.getByRole('button', { name: 'Étape d’avant' }))
      await screen.findByRole('searchbox', { name: 'Cherche ta banque' })
      expect(stepTitles()).toEqual(['Ta banque'])
    }
  })

  it('« Étape d’avant » depuis les promesses rend le focus à la banque choisie, ou au titre si elle n’est plus dans la liste', async () => {
    const user = userEvent.setup()
    await opens()
    await goesToPromises(user)
    await user.click(screen.getByRole('button', { name: 'Étape d’avant' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'La Banque Postale' })).toHaveFocus())

    // Choisie dans « Toutes les banques » : la liste revient sur les plus courantes, sans elle.
    await user.click(screen.getByRole('button', { name: 'Toutes les banques' }))
    await user.click(await screen.findByRole('button', { name: 'Boursorama' }))
    await screen.findByRole('button', { name: 'Aller chez ma banque' })
    await user.click(screen.getByRole('button', { name: 'Étape d’avant' }))
    await screen.findByRole('button', { name: 'Crédit Mutuel' })
    expect(screen.queryByRole('button', { name: 'Boursorama' })).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Ta banque' }))
  })

  it('part chez la banque, à l’adresse en https rendue par l’API, avec une demande rejouable', async () => {
    const user = userEvent.setup()
    const assign = vi.spyOn(browser, 'assign').mockImplementation(() => undefined)
    const requests: { key: string | null; body: unknown }[] = []
    let fails = true
    serveur.use(
      http.post(`${API}/budget/bank-authorizations`, async ({ request }) => {
        requests.push({ key: request.headers.get('Idempotency-Key'), body: await request.json() })
        if (fails) {
          fails = false
          return HttpResponse.json({ status: 409, code: 'en_cours' }, { status: 409, headers: { 'Content-Type': 'application/problem+json' } })
        }
        return HttpResponse.json({ id: 'x', url: BANK_URL, expires_at: '2026-11-13T09:15:00Z', disclosure: {} }, { status: 201 })
      }),
    )
    await opens()
    await goesToPromises(user)
    await user.click(screen.getByRole('button', { name: 'Aller chez ma banque' }))
    await waitFor(() => expect(requests).toHaveLength(1))
    expect(assign).not.toHaveBeenCalled()
    await user.click(await screen.findByRole('button', { name: 'Aller chez ma banque' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith(BANK_URL))
    const [first, second] = requests
    expect(first?.body).toMatchObject({ purpose: 'new', account_use: 'joint', aspsp: { name: 'La Banque Postale', country: 'FR' } })
    // Le même envoi, rejoué : même identifiant, même clé.
    expect(second).toEqual(first)
    expect(first?.key).toMatch(/^"[0-9a-f-]{36}"$/)
  })

  it.each(['http://banque.exemple/autoriser', 'javascript:alert(1)', '/budget', 'pas une adresse'])('refuse une adresse de départ qui n’est pas en https : %s', async (url) => {
    const user = userEvent.setup()
    const assign = vi.spyOn(browser, 'assign').mockImplementation(() => undefined)
    serveur.use(http.post(`${API}/budget/bank-authorizations`, () => HttpResponse.json({ id: 'x', url, expires_at: '2026-11-13T09:15:00Z', disclosure: {} }, { status: 201 })))
    await opens()
    await goesToPromises(user)
    await user.click(screen.getByRole('button', { name: 'Aller chez ma banque' }))
    expect(await screen.findByText('L’adresse de ta banque n’est pas sûre : je ne t’y envoie pas. Réessaie plus tard.')).toBeTruthy()
    expect(assign).not.toHaveBeenCalled()
  })

  it('« Plus tard » ramène au budget, sans rien demander à la banque', async () => {
    const user = userEvent.setup()
    const posts = vi.fn<() => undefined>()
    serveur.use(
      http.post(`${API}/budget/bank-authorizations`, posts),
      http.get(`${API}/me/budget`, () => HttpResponse.json({}, { status: 503 })),
    )
    const { routeur } = await opens()
    await user.click(screen.getByRole('link', { name: 'Plus tard' }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/budget'))
    expect(posts).not.toHaveBeenCalled()
  })

  it('ne garde rien dans le stockage du navigateur', async () => {
    const user = userEvent.setup()
    const writes = vi.spyOn(Storage.prototype, 'setItem')
    vi.spyOn(browser, 'assign').mockImplementation(() => undefined)
    serveur.use(http.post(`${API}/budget/bank-authorizations`, () => HttpResponse.json({ id: 'x', url: BANK_URL, expires_at: '2026-11-13T09:15:00Z', disclosure: {} }, { status: 201 })))
    await opens()
    await user.click(screen.getByRole('button', { name: 'Caisse d’Épargne' }))
    await user.click(await screen.findByRole('button', { name: 'Caisse d’Épargne Île-de-France' }))
    await user.click(await screen.findByRole('button', { name: 'Aller chez ma banque' }))
    await waitFor(() => expect(browser.assign).toHaveBeenCalled())
    expect(writes).not.toHaveBeenCalled()
  })
})

// Un compte perso (§ 11.6) suit le même parcours, avec ses différences : sa banque, la promesse sans solde, `account_use`.
describe('brancher un compte perso : le départ', () => {
  it('demande la banque du compte perso, promet sans solde, et part avec une demande pour un compte perso', async () => {
    const user = userEvent.setup()
    const assign = vi.spyOn(browser, 'assign').mockImplementation(() => undefined)
    const bodies: unknown[] = []
    serveur.use(
      http.post(`${API}/budget/bank-authorizations`, async ({ request }) => {
        bodies.push(await request.json())
        return HttpResponse.json({ id: 'x', url: BANK_URL, expires_at: '2026-11-13T09:15:00Z', disclosure: {} }, { status: 201 })
      }),
    )
    mount('/budget/banque/perso')
    await screen.findByRole('button', { name: 'Crédit Mutuel' }, { timeout: 4000 })
    expect(document.title).toBe('Brancher un compte perso · Popote')
    expect(screen.getByRole('heading', { level: 1, name: 'Brancher un compte perso' })).toBeInTheDocument()
    expect(bubbleText()).toBe('Ton compte perso. Il est dans quelle banque ?')
    // Lancé depuis les réglages (§ 11.6) : « Plus tard » y ramène.
    expect(screen.getByRole('link', { name: 'Plus tard' })).toHaveAttribute('href', '/budget/reglages')

    await goesToPromises(user)
    const promises = within(screen.getByRole('list', { name: 'Avant de partir' }))
      .getAllByRole('listitem')
      .map((item) => plain(item.textContent))
    expect(promises).toEqual([
      'Je lis, c’est tout. Je ne peux rien payer, rien virer.',
      'Matin et soir. Et quand tu touches « Actualiser ». Jamais plus de 4 fois par jour sans toi.',
      'Date, montant, libellé. Rien d’autre.',
      'Tous les 180 jours, ta banque te redemande ton accord.',
    ])
    expect(screen.getByRole('link', { name: 'Plus tard' })).toHaveAttribute('href', '/budget/reglages')
    await user.click(screen.getByRole('button', { name: 'Aller chez ma banque' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith(BANK_URL))
    expect(bodies).toEqual([{ id: expect.stringMatching(/^[0-9a-f-]{36}$/), purpose: 'new', account_use: 'personal', aspsp: { name: 'La Banque Postale', country: 'FR' } }])
    expect(await verifieAxe(document.body)).toEqual([])
  })

  it('le compte joint garde sa promesse du solde', async () => {
    const user = userEvent.setup()
    await opens()
    await goesToPromises(user)
    expect(plain(screen.getByRole('list', { name: 'Avant de partir' }).textContent)).toContain('Date, montant, libellé, et le solde du compte. Rien d’autre.')
  })
})
