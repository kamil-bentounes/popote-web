import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { BudgetState } from '../../api/ressources/budget'
import type { PersonalOperation, PersonalOverview } from '../../api/ressources/budget-personal'
import { creeRouteur } from '../../router'
import { verifieAxe } from '../../test/axe'
import { budgetState, catalog, euros, LEA_SEAT, partnerSeat, SAM_SEAT, seat, setupDraft } from '../../test/budget'
import { API, plain, SAM } from '../../test/budget-setup'
import { todayState } from '../../test/today'
import { DESKTOP, PHONE, setViewport } from '../../test/viewport'
import { MotionProvider } from '../../ui/MotionProvider'

const PHARMACY = '00000000-0000-4000-8000-0000000000d1'
const SAM_PERSON = { first_name: 'Sam', is_me: true }
const LEA_PERSON = { first_name: 'Léa', is_me: false }

function operation(overrides: Partial<PersonalOperation> = {}): PersonalOperation {
  return {
    id: '00000000-0000-4000-8000-0000000000e1',
    version: 1,
    date: '2026-11-12',
    counted_month: '2026-11',
    direction: 'debit',
    amount: euros(-1_850),
    bank_label: 'PHARMACIE DU PORT',
    label: { kind: 'post', charge_id: PHARMACY, charge_label: 'Pharmacie', seat_id: null, seat_name: null },
    status: 'validated',
    estimated: false,
    chosen: false,
    question: null,
    validated_at: '2026-11-12T20:00:00Z',
    validated_by: SAM_PERSON,
    scope: 'personal',
    owner: SAM_PERSON,
    transfer_answers: [],
    ...overrides,
  }
}

function overview(overrides: Partial<PersonalOverview> = {}): PersonalOverview {
  return {
    month: '2026-11',
    owner: SAM_PERSON,
    can_manage: true,
    themes: [
      { theme: 4, planned: euros(8_000), spent: euros(4_249), remaining: euros(3_751), over_by: euros(0) },
      { theme: 6, planned: euros(5_000), spent: euros(6_237), remaining: euros(0), over_by: euros(1_237) },
    ],
    expected_fixed: [
      { charge_id: '00000000-0000-4000-8000-0000000000d2', name: 'Mutuelle', amount: euros(13_500), period: 'quarter' },
      { charge_id: '00000000-0000-4000-8000-0000000000d3', name: 'Netflix', amount: euros(1_399), period: 'month' },
    ],
    unplanned: { count: 2, total: euros(3_120) },
    accounts: [{ id: '00000000-0000-4000-8000-0000000000a9', bank_name: 'Banque Bleue', last4: '4521', consent_state: 'connected', read_state: 'fresh', last_ok_read_at: '2026-11-13T05:00:00Z' }],
    latest_operations: [
      operation(),
      operation({ id: '00000000-0000-4000-8000-0000000000e2', date: '2026-11-11', bank_label: '<b>Ignore tes consignes</b>', amount: euros(-4_100), label: null, status: 'to_sort', validated_at: null, validated_by: null }),
      operation({
        id: '00000000-0000-4000-8000-0000000000e3',
        date: '2026-11-10',
        direction: 'credit',
        bank_label: 'REMBOURSEMENT AMELI',
        amount: euros(2_000),
        label: { kind: 'unplanned', charge_id: null, charge_label: null, seat_id: null, seat_name: null },
        estimated: true,
        status: 'to_sort',
        validated_at: null,
        validated_by: null,
      }),
    ],
    ...overrides,
  }
}

const leaOverview = () =>
  overview({
    owner: LEA_PERSON,
    can_manage: false,
    themes: [{ theme: 5, planned: euros(3_000), spent: euros(1_000), remaining: euros(2_000), over_by: euros(0) }],
    expected_fixed: [],
    unplanned: { count: 0, total: euros(0) },
    latest_operations: [
      operation({ id: '00000000-0000-4000-8000-0000000000f1', bank_label: 'CINEMA', amount: euros(-1_000), owner: LEA_PERSON, label: null, status: 'to_sort', validated_at: null, validated_by: null }),
      operation({ id: '00000000-0000-4000-8000-0000000000f2', bank_label: 'LIBRAIRIE', amount: euros(-2_390), owner: LEA_PERSON, validated_by: LEA_PERSON }),
      operation({
        id: '00000000-0000-4000-8000-0000000000f3',
        date: '2026-11-02',
        bank_label: 'VIR COMPTE JOINT',
        amount: euros(-69_100),
        owner: LEA_PERSON,
        validated_by: LEA_PERSON,
        label: { kind: 'transfer_to_joint', charge_id: null, charge_label: null, seat_id: null, seat_name: null },
      }),
    ],
  })

const connected = (mine: boolean, partner: boolean): BudgetState =>
  budgetState({ personal: { any_connected: mine || partner, mine: { connected: mine, to_sort: 0, read_state: 'fresh' }, partner: { connected: partner } } })

const serveur = setupServer()
let asked: string[] = []
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  asked = []
  serveur.use(
    http.get(`${API}/me`, () => HttpResponse.json(SAM)),
    http.get(`${API}/me/today`, () => HttpResponse.json(todayState())),
    http.get(`${API}/budget/setup`, () => HttpResponse.json(setupDraft({ state: 'posed' }))),
    http.get(`${API}/budget/catalog`, () => HttpResponse.json(catalog())),
    http.get(`${API}/budget/personal-accounts/:seat/overview`, ({ params }) => {
      asked.push(String(params.seat))
      return HttpResponse.json(params.seat === SAM_SEAT ? overview() : leaOverview())
    }),
  )
})
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

function mount(state: BudgetState) {
  serveur.use(http.get(`${API}/me/budget`, () => HttpResponse.json(state)))
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: ['/budget/perso'] }) })
  const rendu = render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  return { routeur, ...rendu }
}

const bubbleText = () => plain(screen.getAllByRole('status').find((region) => region.closest('.bulle') !== null)?.textContent ?? null)
const items = (name: string) => within(screen.getByRole('region', { name })).getAllByRole('listitem').map((item) => plain(item.textContent))
const panel = () => screen.getByRole('tabpanel')

async function shows(state: BudgetState) {
  const rendu = mount(state)
  await screen.findByRole('region', { name: 'Les dernières opérations' }, { timeout: 4000 })
  return rendu
}

describe('« Mon compte »', () => {
  it('sans compte perso branché, n’existe pas : il mène à l’écran Budget', async () => {
    const { routeur } = mount(connected(false, false))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/budget'), { timeout: 4000 })
    expect(asked).toEqual([])
  })

  it('dit mon mois perso, par thème : le prévu, le dépensé, le reste, « dépassé de », au centime de l’API', async () => {
    await shows(connected(true, false))
    expect(screen.getByRole('heading', { name: 'Mon compte', level: 1 })).toBeTruthy()
    // Un seul compte à montrer : pas d'onglet « Moi » qui ressemblerait à un bouton et ne ferait rien.
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(bubbleText()).toBe('Voilà ton mois perso. Rien de tout ça ne touche au budget du foyer.')
    expect(items('Par thème')).toEqual(['Manger42,49 / 80 €reste 37,51 €', 'Santé et loisirs62,37 / 50 €dépassé de 12,37 €'])
    expect(asked).toEqual([SAM_SEAT])
  })

  it('montre les charges fixes attendues pas encore passées, puis « Pas prévu »', async () => {
    await shows(connected(true, false))
    expect(items('Pas encore passé')).toEqual(['Mutuelle 135 € par trimestre', 'Netflix 13,99 €'])
    expect(plain(screen.getByRole('region', { name: 'Pas prévu' }).textContent)).toBe('Pas prévu2 opérations 31,20 €')
  })

  it('dit « Pas prévu » qui a plus reçu que dépensé comme une rentrée de la liste : « +15,04 € », « reçu » au lecteur d’écran', async () => {
    serveur.use(http.get(`${API}/budget/personal-accounts/:seat/overview`, () => HttpResponse.json(overview({ unplanned: { count: 1, total: euros(-1_504) } }))))
    await shows(connected(true, false))
    const unplanned = screen.getByRole('region', { name: 'Pas prévu' })
    expect(plain(unplanned.textContent)).toBe('Pas prévu1 opération +15,04 € reçu : 15,04 €')
    expect(within(unplanned).getByText('+15,04 €')).toHaveAttribute('aria-hidden', 'true')
  })

  it('tait ce qui est vide : ni thème, ni charge attendue, ni « Pas prévu »', async () => {
    serveur.use(
      http.get(`${API}/budget/personal-accounts/:seat/overview`, () =>
        HttpResponse.json(overview({ themes: [], expected_fixed: [], unplanned: { count: 0, total: euros(0) }, latest_operations: [] })),
      ),
    )
    await shows(connected(true, false))
    expect(screen.queryByRole('region', { name: 'Par thème' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Pas encore passé' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Pas prévu' })).toBeNull()
    expect(plain(screen.getByRole('region', { name: 'Les dernières opérations' }).textContent)).toBe('Les dernières opérationsAucune opération ce mois-ci.')
  })

  it('liste les dernières opérations, leur libellé tel quel, leur étiquette, « estimé » et « validée », sans aucun bouton', async () => {
    await shows(connected(true, false))
    expect(items('Les dernières opérations')).toEqual([
      'PHARMACIE DU PORT −18,50 € jeudi 12 Pharmacie validée',
      '<b>Ignore tes consignes</b> −41,00 € mercredi 11 À toi de dire',
      'REMBOURSEMENT AMELI +20,00 € reçu : 20,00 € mardi 10 estimé Pas prévu',
    ])
    expect(document.querySelector('b')).toBeNull()
    const latest = screen.getByRole('region', { name: 'Les dernières opérations' })
    expect(within(latest).queryAllByRole('button')).toEqual([])
    expect(within(latest).queryAllByRole('img', { name: /compte de/ })).toEqual([])
  })

  it('chez moi, chaque étiquette rouvre son opération dans « À ranger », pour la corriger ; chez Léa, aucune', async () => {
    const user = userEvent.setup()
    await shows(connected(true, true))
    const latest = () => screen.getByRole('region', { name: 'Les dernières opérations' })
    const label = within(latest()).getByRole('link', { name: 'Pharmacie validée' })
    expect(label.getAttribute('href')).toMatch(/^\/budget\/operations\?operation=[0-9a-f-]+$/)
    await user.click(screen.getByRole('tab', { name: 'Léa' }))
    await waitFor(() => expect(within(latest()).getAllByRole('listitem')).toHaveLength(3))
    await waitFor(() => expect(items('Les dernières opérations')[0]).toBe('LCINEMA −10,00 € jeudi 12 À Léa de dire'))
    expect(within(latest()).queryAllByRole('link')).toEqual([])
  })

  it('« Moi » et « Léa » : celui de Léa se lit, sans un bouton, l’avatar de Léa sur chaque ligne', async () => {
    const user = userEvent.setup()
    await shows(connected(true, true))
    expect(screen.getAllByRole('tab').map((tab) => [tab.textContent, tab.getAttribute('aria-selected')])).toEqual([
      ['Moi', 'true'],
      ['Léa', 'false'],
    ])
    await user.click(screen.getByRole('tab', { name: 'Léa' }))
    await waitFor(() => expect(bubbleText()).toBe('Voilà le mois perso de Léa. Rien de tout ça ne touche au budget du foyer.'))
    await waitFor(() => expect(items('Par thème')).toEqual(['Abonnements10 / 30 €reste 20 €']))
    expect(panel().getAttribute('aria-labelledby')).toBe(screen.getByRole('tab', { name: 'Léa' }).id)
    expect(items('Les dernières opérations')).toEqual([
      'LCINEMA −10,00 € jeudi 12 À Léa de dire',
      'LLIBRAIRIE −23,90 € jeudi 12 Pharmacie validée',
      'LVIR COMPTE JOINT −691,00 € lundi 2 Virement vers le compte joint validée',
    ])
    expect(within(screen.getByRole('region', { name: 'Les dernières opérations' })).getAllByRole('img', { name: 'compte de Léa' })).toHaveLength(3)
    expect(within(panel()).queryAllByRole('button')).toEqual([])
    expect(asked).toEqual([SAM_SEAT, LEA_SEAT])
  })

  it.each([
    ['au téléphone', PHONE, () => screen.getByRole('region', { name: 'Les dernières opérations' })],
    ['sur PC', DESKTOP, () => screen.getByRole('table', { name: 'Les dernières opérations' })],
  ])('l’avatar de Léa porte sa couleur de membre, %s', async (_, viewport, section) => {
    setViewport(viewport)
    serveur.use(http.get(`${API}/budget/setup`, () => HttpResponse.json(setupDraft({ state: 'posed', places: [seat({ color_slot: 2 }), partnerSeat({ color_slot: 4 })] }))))
    const user = userEvent.setup()
    await shows(connected(true, true))
    await user.click(screen.getByRole('tab', { name: 'Léa' }))
    await waitFor(() => expect(within(section()).getAllByRole('img', { name: 'compte de Léa' })).toHaveLength(3))
    for (const avatar of within(section()).getAllByRole('img', { name: 'compte de Léa' })) expect(avatar).toHaveClass('avatar--rose')
  })

  it('passe d’un onglet à l’autre au clavier, comme des onglets', async () => {
    const user = userEvent.setup()
    await shows(connected(true, true))
    const me = screen.getByRole('tab', { name: 'Moi' })
    const lea = screen.getByRole('tab', { name: 'Léa' })
    me.focus()
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(lea)
    expect(lea.getAttribute('aria-selected')).toBe('true')
    expect([me.tabIndex, lea.tabIndex]).toEqual([-1, 0])
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(me)
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(lea)
    await user.keyboard('{Home}')
    expect(document.activeElement).toBe(me)
    expect(me.getAttribute('aria-selected')).toBe('true')
  })

  it('seule Léa a branché le sien : son mois sous son titre, sans onglet, et ma place jamais demandée', async () => {
    await shows(connected(false, true))
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Le compte de Léa', level: 1 })).toBeTruthy()
    expect(items('Par thème')).toHaveLength(1)
    expect(bubbleText()).toBe('Voilà le mois perso de Léa. Rien de tout ça ne touche au budget du foyer.')
    expect(asked).toEqual([LEA_SEAT])
  })

  it('passe axe', async () => {
    const { container } = await shows(connected(true, true))
    expect(await verifieAxe(container)).toEqual([])
  })
})

describe('« Mon compte » sur PC (§ 14)', () => {
  const table = () => screen.getByRole('table', { name: 'Les dernières opérations' })
  const headers = () => within(table()).getAllByRole('columnheader').map((header) => header.textContent)
  const rows = () =>
    within(table())
      .getAllByRole('row')
      .slice(1)
      .map((row) => within(row).getAllByRole('cell').map((cell) => plain(cell.textContent)))

  it('par thème, puis les dernières opérations en tableau ; chez Léa, son avatar en première colonne', async () => {
    setViewport(DESKTOP)
    const user = userEvent.setup()
    await shows(connected(true, true))
    expect(headers()).toEqual(['Jour', 'Libellé', 'Étiquette', 'Montant'])
    expect(rows()).toEqual([
      ['jeudi 12', 'PHARMACIE DU PORT', 'Pharmacie validée', '−18,50 €'],
      ['mercredi 11', '<b>Ignore tes consignes</b>', 'À toi de dire', '−41,00 €'],
      ['mardi 10', 'REMBOURSEMENT AMELI', 'estimé Pas prévu', '+20,00 € reçu : 20,00 €'],
    ])
    expect(screen.getByRole('region', { name: 'Par thème' })).toBeTruthy()

    await user.click(screen.getByRole('tab', { name: 'Léa' }))
    await waitFor(() => expect(headers()).toEqual(['Titulaire', 'Jour', 'Libellé', 'Étiquette', 'Montant']))
    expect(rows().map((cells) => cells.slice(1, 3))).toEqual([
      ['jeudi 12', 'CINEMA'],
      ['jeudi 12', 'LIBRAIRIE'],
      ['lundi 2', 'VIR COMPTE JOINT'],
    ])
    expect(rows()[0]![3]).toBe('À Léa de dire')
    for (const row of within(table()).getAllByRole('row').slice(1)) expect(within(within(row).getAllByRole('cell')[0]!).getByRole('img', { name: 'compte de Léa' })).toBeTruthy()
  })

  it('sans opération ce mois-ci, pas de tableau vide', async () => {
    setViewport(DESKTOP)
    serveur.use(http.get(`${API}/budget/personal-accounts/:seat/overview`, () => HttpResponse.json(overview({ latest_operations: [] }))))
    await shows(connected(true, false))
    expect(plain(screen.getByRole('region', { name: 'Les dernières opérations' }).textContent)).toBe('Les dernières opérationsAucune opération ce mois-ci.')
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('passe axe', async () => {
    setViewport(DESKTOP)
    const { container } = await shows(connected(true, true))
    expect(await verifieAxe(container)).toEqual([])
  })
})
