import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BudgetState } from '../api/ressources/budget'
import { leftoverOptions } from '../api/ressources/budget-leftover'
import type { Operation } from '../api/ressources/budget-operations'
import { creeRouteur } from '../router'
import { etats } from '../textes/etats'
import { today } from '../textes/today'
import { verifieAxe } from '../test/axe'
import { bubble, budgetState, euros, LEA_SEAT, SAM_SEAT, setupDraft, tonesIn, transfer } from '../test/budget'
import { reading } from '../test/budget-bank'
import { energy, leaTransfer, martin, pharmacy } from '../test/budget-operations'
import { currentLeftover, jointConnection, leftoverQuestion, proposal } from '../test/budget-settings'
import { foyerDe, LEA as LEA_MEMBER, SAM as SAM_MEMBER } from '../test/foyer'
import { todayState } from '../test/today'
import { DESKTOP, setViewport } from '../test/viewport'
import { MotionProvider } from '../ui/MotionProvider'

// L'écran Budget sur le VRAI arbre de routes et le vrai client : seul le réseau est simulé.
const API = 'http://localhost:3000/api/v1'
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const LEA = { id: 'p2', email: 'lea@exemple.fr', display_name: 'Léa', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() =>
  serveur.use(
    http.get(`${API}/me`, () => HttpResponse.json(SAM)),
    http.get(`${API}/me/today`, () => HttpResponse.json(todayState())),
    http.get(`${API}/household`, () => HttpResponse.json(foyerDe(SAM_MEMBER, LEA_MEMBER))),
  ),
)
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const answers = (state: BudgetState) => serveur.use(http.get(`${API}/me/budget`, () => HttpResponse.json(state)))

function mount(address = '/budget') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [address] }) })
  const rendu = render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  return { routeur, queryClient, ...rendu }
}

// Les montants portent des espaces insécables : les attentes s'écrivent avec des espaces simples.
const plain = (text: string | null) => (text ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()
const section = (name: string | RegExp) => screen.getByRole('region', { name })
const topBlock = () => screen.getByText(/Pour finir|Il manque|Sur le compte joint|Pour tout|Le budget commence/, { selector: 'h2, h2 *' }).closest('section') as HTMLElement
// La racine a ses propres régions `status` (réseau, annonces) : la bulle est celle qui est dans `.bulle`.
const bubbleRegion = () => {
  const region = screen.queryAllByRole('status').find((candidate) => candidate.closest('.bulle') !== null)
  if (region === undefined) throw new Error('la bulle n’est pas encore là')
  return region
}
const bubbleText = () => plain(bubbleRegion().textContent)

async function shows(state: BudgetState, address = '/budget') {
  answers(state)
  const rendu = mount(address)
  await waitFor(() => expect(bubbleRegion().textContent).not.toBe('Je lis le budget…'))
  return rendu
}

describe('l’écran Budget', () => {
  it('mène à « Poser le budget » tant que le budget n’est pas posé', async () => {
    answers(budgetState({ setup: { state: 'not_posed', started: false, step: null, theme: null, tracking_from: null, transfers_from: null } }))
    serveur.use(http.get(`${API}/budget/setup`, () => HttpResponse.json(setupDraft())))
    const { routeur } = mount()
    // Deux routes chargées à la demande l'une après l'autre : sous la charge de toute la suite, plus d'une seconde.
    expect(await screen.findByRole('heading', { name: 'Poser le budget', level: 1 }, { timeout: 4000 })).toBeTruthy()
    expect(routeur.state.location.pathname).toBe('/budget/poser')
  })

  it('mène aux réglages par la roue de l’en-tête', async () => {
    await shows(budgetState())
    serveur.use(
      http.get(`${API}/budget/setup`, () => HttpResponse.json(setupDraft({ state: 'posed', step: null }))),
      http.get(`${API}/budget/proposals/current`, () => HttpResponse.json({ proposal: null, last_answered: null })),
    )
    await userEvent.setup().click(screen.getByRole('link', { name: 'Réglages du budget' }))
    expect(await screen.findByRole('heading', { name: 'Réglages du budget', level: 1 }, { timeout: 4000 })).toBeTruthy()
  })

  it('pose son en-tête et des formes vides avant la réponse, sans un chiffre, puis les remplit', async () => {
    let answer: () => void = () => undefined
    const answered = new Promise<void>((resolve) => (answer = resolve))
    serveur.use(
      http.get(`${API}/me/budget`, async () => {
        await answered
        return HttpResponse.json(budgetState())
      }),
    )
    const { container } = mount()
    expect(await screen.findByRole('heading', { name: 'Budget', level: 1 })).toBeTruthy()
    expect(bubbleRegion().textContent).toBe('Je lis le budget…')
    expect(container.querySelectorAll('.squelette').length).toBeGreaterThan(0)
    expect(container.textContent).not.toMatch(/\d/)
    answer()
    await waitFor(() => expect(bubbleText()).toBe('Tout est rangé. 299 € pour finir novembre.'))
    expect(container.querySelectorAll('.squelette')).toHaveLength(0)
  })

  it('montre le soir rangé de Sam (capture 35)', async () => {
    const { container } = await shows(budgetState())
    expect(document.title).toBe('Budget · Popote')
    expect(screen.getByRole('link', { name: 'Retour à l’accueil' }).getAttribute('href')).toBe('/')
    expect(screen.getByText('Vendredi 13 nov.')).toBeTruthy()
    expect(bubbleText()).toBe('Tout est rangé. 299 € pour finir novembre.')
    expect(plain(topBlock().textContent)).toBe(
      'Pour finir novembre299 €Soit 16 € par jour. Sur le compte : 379,30 €, dont 80 € gardés pour « Copropriété ».Lu à 21 h',
    )
    const transfers = within(section('Les virements')).getAllByRole('listitem').map((item) => plain(item.textContent))
    expect(transfers).toEqual(['STon virement691 €Reçu le 2', 'LLéa372 €Reçu le 2'])
    const posts = section('Les postes')
    expect(within(posts).getByRole('progressbar', { name: 'Courses' }).getAttribute('aria-valuenow')).toBe('65')
    expect(plain(posts.textContent)).toContain('Courses325 / 500 €')
    expect(plain(posts.textContent)).toContain('Électricité, internet, assurance3 passées sur 3')
    expect(screen.queryByText('Mon compte')).toBeNull()
    await verifieAxe(container)
  })

  it('montre à Léa son virement d’abord, les mêmes postes et le même solde', async () => {
    serveur.use(http.get(`${API}/me`, () => HttpResponse.json(LEA)))
    const sam = budgetState().transfers
    await shows(
      budgetState({
        transfers: [
          { ...sam[1]!, person: { first_name: 'Léa', is_me: true, color_slot: 2 } },
          { ...sam[0]!, person: { first_name: 'Sam', is_me: false, color_slot: 1 } },
        ],
      }),
    )
    const transfers = within(section('Les virements')).getAllByRole('listitem').map((item) => plain(item.textContent))
    expect(transfers).toEqual(['LTon virement372 €Reçu le 2', 'SSam691 €Reçu le 2'])
    expect(plain(topBlock().textContent)).toContain('Sur le compte : 379,30 €')
    expect(plain(section('Les postes').textContent)).toContain('Courses325 / 500 €')
  })

  it('chaque avatar a la couleur choisie dans « Notre foyer », le mien en haut compris', async () => {
    serveur.use(http.get(`${API}/household`, () => HttpResponse.json(foyerDe({ ...SAM_MEMBER, color_slot: 2 }, { ...LEA_MEMBER, color_slot: 1 }))))
    const [mine, hers] = budgetState().transfers
    const { container } = await shows(
      budgetState({ transfers: [{ ...mine!, person: { ...mine!.person, color_slot: 2 } }, { ...hers!, person: { ...hers!.person, color_slot: 1 } }] }),
    )
    expect(tonesIn(section('Les virements'))).toEqual(['menthe', 'jaune'])
    await waitFor(() => expect(tonesIn(container.querySelector('header')!)).toEqual(['menthe']))
  })

  it('une place encore sans personne prend la première couleur libre, celle qu’elle aura en arrivant', async () => {
    const [mine, hers] = budgetState().transfers
    await shows(budgetState({ transfers: [{ ...mine!, person: { ...mine!.person, color_slot: 2 } }, { ...hers!, person: { ...hers!.person, color_slot: null } }] }))
    expect(tonesIn(section('Les virements'))).toEqual(['menthe', 'jaune'])
  })

  it('dit un poste dépassé par un texte, pas seulement par la couleur', async () => {
    const state = budgetState()
    state.posts[0] = { ...state.posts[0]!, spent: euros(54_250), over_by: euros(4_250) }
    await shows(state)
    const posts = section('Les postes')
    expect(plain(posts.textContent)).toContain('Courses542,50 / 500 €dépassé de 42,50 €')
    expect(within(posts).getByRole('progressbar', { name: 'Courses' }).getAttribute('aria-valuenow')).toBe('100')
  })

  it('sans banque : ni « Lu à », ni « Actualiser », et le bloc dit « Pour finir novembre »', async () => {
    const base = budgetState()
    await shows(
      budgetState({
        bank: { ...base.bank, state: 'none', bank_name: null, granted_by: null, valid_until: null, access_days_left: null },
        to_finish: { ...base.to_finish!, read_at: null, read_state: 'none', balance: null, balance_kind: null },
      }),
    )
    expect(plain(topBlock().textContent)).toBe('Pour finir novembre299 €Soit 16 € par jour.')
    expect(bubbleText()).toBe('299 € pour finir novembre. Dis-moi tes dépenses pour le foyer.')
    expect(screen.queryByText(/^Lu /)).toBeNull()
    expect(screen.queryByRole('button', { name: /Actualiser/ })).toBeNull()
  })

  it('dit une lecture d’hier ou plus ancienne en rouge clair', async () => {
    const base = budgetState()
    await shows(budgetState({ to_finish: { ...base.to_finish!, read_at: '2026-11-12T20:00:00Z', read_state: 'stale' } }))
    const read = screen.getByText('Lu hier, 21 h')
    expect(read.className).toContain('bg-tomate-pale')
  })

  it('en pause : la bulle le dit, aucun virement, aucun bouton', async () => {
    const base = budgetState()
    await shows(
      budgetState({
        setup: { ...base.setup, state: 'paused' },
        bubble: bubble({ situation: 'paused' }),
        to_finish: null,
      }),
    )
    expect(bubbleText()).toBe('Le budget est en pause. Il reprend quand vous serez deux.')
    expect(screen.queryByRole('region', { name: 'Les virements' })).toBeNull()
    // Seuls restent les deux boutons de la barre « Parle-moi », qui appartient à la coque.
    const talkBar = [screen.getByRole('button', { name: today.talkBar.prompt }), screen.getByRole('button', { name: today.talkBar.microphone })]
    expect(screen.queryAllByRole('button')).toEqual(talkBar)
  })

  it('avant le début : « Le budget commence le 1er décembre », sans virement', async () => {
    const base = budgetState()
    await shows(
      budgetState({
        to_finish: { ...base.to_finish!, mode: 'not_started', state: 'ok', starts_on: '2026-12-01', amount: null, per_day: null, balance: null },
        tile: { state: 'not_started', starts_on: '2026-12-01' },
      }),
    )
    expect(plain(topBlock().textContent)).toBe('Le budget commence le 1er décembreD’ici là, je range vos opérations.Lu à 21 h')
    expect(screen.queryByRole('region', { name: 'Les virements' })).toBeNull()
  })

  it('avant le début, sans banque : rien ne promet de ranger des opérations, les dépenses se disent à Popote', async () => {
    const base = budgetState()
    await shows(
      budgetState({
        bank: { ...base.bank, state: 'none', bank_name: null, granted_by: null, valid_until: null, access_days_left: null },
        to_finish: { ...base.to_finish!, mode: 'not_started', state: 'ok', starts_on: '2026-12-01', amount: null, per_day: null, balance: null, read_at: null, read_state: 'none' },
        tile: { state: 'not_started', starts_on: '2026-12-01' },
      }),
    )
    expect(plain(topBlock().textContent)).toBe('Le budget commence le 1er décembreD’ici là, dites-moi vos dépenses pour le foyer.')
    expect(bubbleText()).toBe('Dis-moi tes dépenses pour le foyer : je tiens les comptes.')
  })

  it('sans banque, un manque : la bulle le dit sans « Tout est rangé »', async () => {
    const base = budgetState()
    await shows(
      budgetState({
        bank: { ...base.bank, state: 'none', bank_name: null, granted_by: null, valid_until: null, access_days_left: null },
        to_finish: { ...base.to_finish!, state: 'negative', amount: euros(-4_200), per_day: null, read_at: null, read_state: 'none', balance: null, balance_kind: null },
      }),
    )
    expect(bubbleText()).toBe('Il manque 42 € pour finir novembre. Dis-moi tes dépenses pour le foyer.')
  })

  describe('sans banque, Popote au repos : la bulle ne demande pas de lui dire ses dépenses', () => {
    const withoutBank = () => ({ ...budgetState().bank, state: 'none' as const, bank_name: null, granted_by: null, valid_until: null, access_days_left: null })
    beforeEach(() =>
      serveur.use(
        http.get(`${API}/assistant/limite`, () =>
          HttpResponse.json({ available: false, mode: 'rest', cause: 'day', back_at: null, remaining_day_pct: 0, remaining_month_pct: null, day_back_at: null, month_back_at: null, warn_below_pct: null }),
        ),
      ),
    )

    it('rien à finir : elle dit son repos', async () => {
      const base = budgetState()
      await shows(
        budgetState({
          bank: withoutBank(),
          to_finish: { ...base.to_finish!, mode: 'not_started', state: 'ok', starts_on: '2026-12-01', amount: null, per_day: null, balance: null, read_at: null, read_state: 'none' },
          tile: { state: 'not_started', starts_on: '2026-12-01' },
        }),
      )
      await waitFor(() => expect(bubbleText()).toBe('Je me repose. Tes dépenses pour le foyer se noteront à mon retour.'))
    })

    it('ce qui reste, ou ce qui manque, seul', async () => {
      const base = budgetState()
      const { unmount } = await shows(budgetState({ bank: withoutBank(), to_finish: { ...base.to_finish!, read_at: null, read_state: 'none', balance: null, balance_kind: null } }))
      await waitFor(() => expect(bubbleText()).toBe('299 € pour finir novembre.'))
      unmount()
      await shows(
        budgetState({
          bank: withoutBank(),
          to_finish: { ...base.to_finish!, state: 'negative', amount: euros(-4_200), per_day: null, read_at: null, read_state: 'none', balance: null, balance_kind: null },
        }),
      )
      await waitFor(() => expect(bubbleText()).toBe('Il manque 42 € pour finir novembre.'))
    })
  })

  it('avant le début, le jour de préparation : les premiers virements et le rattrapage qu’ils comprennent', async () => {
    const base = budgetState()
    const copropriete = { charge_id: '00000000-0000-4000-8000-0000000000f4', label: 'Copropriété', amount: euros(16_000) }
    await shows(
      budgetState({
        today: '2026-11-29',
        to_finish: { ...base.to_finish!, mode: 'not_started', state: 'ok', starts_on: '2026-12-01', amount: null, per_day: null, balance: null },
        tile: { state: 'not_started', starts_on: '2026-12-01' },
        transfers: [],
        next_transfers: base.next_transfers.map((next) => ({ ...next, forecast: false, calendar: 'prepared', shortfalls: [copropriete] })),
        transfers_focus: 'next',
      }),
    )
    const transfers = section('Les virements')
    expect(within(transfers).getAllByRole('listitem')).toHaveLength(2)
    expect(plain(transfers.textContent)).toContain('Copropriété : il manque 160 € pour décembre, ajoutés à vos virements.')
  })

  it('le premier mois, sur le compte joint : le montant et ce qui manque, à « prévu »', async () => {
    const base = budgetState()
    await shows(
      budgetState({
        to_finish: { ...base.to_finish!, mode: 'on_account', state: 'ok', note: 'missing_other_transfer', amount: euros(69_100), per_day: null, balance: null },
        transfers: [base.transfers[0]!, transfer({ ...base.transfers[1]!, forecast: true, state: 'to_pay', received: euros(0), received_on: null })],
      }),
    )
    expect(plain(topBlock().textContent)).toBe('Sur le compte joint691 €Il manque le virement de Léa.Lu à 21 h')
    expect(plain(within(section('Les virements')).getAllByRole('listitem')[1]!.textContent)).toBe('LLéa, prévu372 €À verser')
  })

  it('pour tout le mois : les charges couvertes, comptées (spec : « Vos 8 charges sont couvertes. »)', async () => {
    const base = budgetState()
    await shows(budgetState({ to_finish: { ...base.to_finish!, mode: 'whole_month', state: 'ok', amount: euros(106_300), per_day: null, balance: null } }))
    expect(plain(topBlock().textContent)).toBe('Pour tout novembre1 063 €Vos 3 charges sont couvertes.Lu à 21 h')
  })

  it.each([
    [1, 'Votre charge est couverte.'],
    [0, 'Vos charges sont couvertes.'],
  ])('pour tout le mois avec %i charge fixe : « %s »', async (total, line) => {
    const base = budgetState()
    const items = base.fixed.items.slice(0, total)
    await shows(
      budgetState({
        to_finish: { ...base.to_finish!, mode: 'whole_month', state: 'ok', amount: euros(106_300), per_day: null, balance: null },
        fixed: { passed: total, total, items },
      }),
    )
    expect(plain(topBlock().textContent)).toBe(`Pour tout novembre1 063 €${line}Lu à 21 h`)
  })

  it('dit le manque en gras, sur fond rouge clair, sans montant par jour', async () => {
    const base = budgetState()
    await shows(budgetState({ to_finish: { ...base.to_finish!, state: 'negative', amount: euros(-4_200), per_day: null } }))
    const block = topBlock()
    expect(plain(block.querySelector('h2')!.textContent)).toBe('Il manque 42 € pour finir novembre.')
    expect(block.querySelector('h2 strong')!.textContent).toMatch(/^Il manque 42/)
    expect(block.className).toContain('bg-tomate-pale')
    expect(plain(block.textContent)).not.toContain('par jour')
  })

  it('sans banque, avant les virements : le solde ne contient pas ce qui est à garder, la phrase ne dit pas « dont »', async () => {
    const base = budgetState()
    const loyer = { charge_id: '00000000-0000-4000-8000-0000000000f5', label: 'Loyer', due_month: '2026-11', amount: euros(145_099) }
    await shows(
      budgetState({
        to_finish: {
          ...base.to_finish!,
          state: 'negative',
          note: 'awaiting_both_transfers',
          amount: euros(-145_100),
          per_day: null,
          balance: euros(153_605),
          balance_kind: 'estimated',
          reserved: { total: euros(145_099), items: [loyer] },
          cushion: euros(153_605),
          read_at: null,
          read_state: 'none',
        },
      }),
    )
    expect(plain(topBlock().textContent)).toBe(
      'Il manque 1 451 € pour finir novembre.Sur le compte : 1 536,05 €, pas assez pour 1 450,99 € gardés pour « Loyer » et 1 536,05 € gardés en coussin. Il manque vos deux virements de novembre.',
    )
  })

  it('écrit les sommes mises de côté, sans les additionner', async () => {
    const base = budgetState()
    await shows(
      budgetState({
        set_aside: { total: euros(6_000), leftover_to_decide: euros(6_000), to_take: euros(0), to_deduct: euros(0), prepaid_transfers: euros(0) },
        to_finish: { ...base.to_finish!, amount: euros(23_900) },
      }),
    )
    expect(plain(topBlock().textContent)).toContain('Sur le compte : 379,30 €, dont 80 € gardés pour « Copropriété » et 60 € à décider.')
    expect(plain(topBlock().textContent)).toContain('239 €')
  })

  it('du 1er au 5, la variante de début de mois dit aussi ce qui est mis de côté (§ 10 : « 60 € à décider »)', async () => {
    const base = budgetState()
    const setAside = { total: euros(18_600), leftover_to_decide: euros(12_600), to_take: euros(0), to_deduct: euros(0), prepaid_transfers: euros(6_000) }
    const { unmount } = await shows(
      budgetState({ set_aside: setAside, to_finish: { ...base.to_finish!, mode: 'on_account', state: 'ok', note: 'awaiting_both_transfers', amount: euros(0), per_day: null, balance: null } }),
    )
    expect(plain(topBlock().textContent)).toBe(
      'Sur le compte joint0 €Il attend vos deux virements de novembre. Mis de côté : 126 € à décider et 60 € déjà versés pour décembre.Lu à 21 h',
    )
    unmount()
    await shows(budgetState({ set_aside: setAside, to_finish: { ...base.to_finish!, mode: 'whole_month', state: 'ok', amount: euros(106_300), per_day: null, balance: null } }))
    expect(plain(topBlock().textContent)).toBe(
      'Pour tout novembre1 063 €Vos 3 charges sont couvertes. Mis de côté : 126 € à décider et 60 € déjà versés pour décembre.Lu à 21 h',
    )
  })

  it('dès le 29 : le virement de décembre, nommé par son mois, et « Décembre se prépare »', async () => {
    const base = budgetState()
    await shows(
      budgetState({
        today: '2026-11-29',
        transfers_focus: 'next',
        bubble: bubble({ situation: 'transfer_due', amount: euros(69_100), month: '2026-12', since: 'prepared' }),
        next_transfers: base.next_transfers.map((next) => ({ ...next, forecast: false, calendar: 'open' as const })),
      }),
    )
    expect(bubbleText()).toBe('Décembre se prépare : ton virement est prêt, 691 € à verser sur le compte joint avant le 1er.')
    const transfers = within(section('Les virements')).getAllByRole('listitem').map((item) => plain(item.textContent))
    expect(transfers).toEqual(['STon virement de décembre691 €À verser', 'LLéa, décembre372 €À verser'])
  })

  it('dit, une fois par charge, ce qu’une charge posée en cours de cycle ajoute aux virements du mois montré', async () => {
    const base = budgetState()
    const gifts = { charge_id: '00000000-0000-4000-8000-0000000000e9', label: 'Cadeaux', amount: euros(55_000) }
    const insurance = { charge_id: '00000000-0000-4000-8000-0000000000ea', label: 'Assurance auto', amount: euros(12_050) }
    await shows(
      budgetState({
        today: '2026-11-29',
        transfers_focus: 'next',
        bubble: bubble({ situation: 'transfer_due', amount: euros(69_100), month: '2026-12', since: 'prepared' }),
        transfers: base.transfers.map((current) => ({ ...current, shortfalls: [insurance] })),
        next_transfers: base.next_transfers.map((next) => ({ ...next, forecast: false, calendar: 'open' as const, shortfalls: [gifts] })),
      }),
    )
    const transfers = section('Les virements')
    expect(within(transfers).getAllByRole('listitem').map((item) => plain(item.textContent))).toEqual(['STon virement de décembre691 €À verser', 'LLéa, décembre372 €À verser'])
    expect(plain(transfers.textContent).match(/Cadeaux : il manque 550 € pour décembre, ajoutés à vos virements\./g)).toHaveLength(1)
    expect(plain(transfers.textContent)).not.toContain('Assurance auto')
  })

  it('sans manque d’échéance, les virements ne disent que leurs montants', async () => {
    await shows(budgetState())
    expect(plain(section('Les virements').textContent)).toBe('Les virementsSTon virement691 €Reçu le 2LLéa372 €Reçu le 2')
  })

  it('le 1er : « Nouveau mois »', async () => {
    await shows(
      budgetState({
        today: '2026-12-01',
        month: '2026-12',
        bubble: bubble({ situation: 'transfer_due', amount: euros(69_100), month: '2026-12', since: 'month_start' }),
      }),
    )
    expect(bubbleText()).toBe('Nouveau mois : verse 691 € sur le compte joint.')
  })

  it('un virement de décembre reçu avant le 1er : le montant est celui de l’API, l’écran ne retranche rien', async () => {
    const base = budgetState()
    await shows(
      budgetState({
        today: '2026-11-30',
        transfers_focus: 'next',
        next_transfers: [transfer({ month: '2026-12', received_on: '2026-11-30' }), base.next_transfers[1]!],
        set_aside: { ...base.set_aside, total: euros(69_100), prepaid_transfers: euros(69_100) },
        to_finish: { ...base.to_finish!, amount: euros(29_900), balance: euros(107_030) },
      }),
    )
    const text = plain(topBlock().textContent)
    expect(text).toContain('299 €')
    expect(text).toContain('Sur le compte : 1 070,30 €, dont 80 € gardés pour « Copropriété » et 691 € déjà versés pour décembre.')
    expect(plain(within(section('Les virements')).getAllByRole('listitem')[0]!.textContent)).toBe('STon virement de décembre691 €Reçu le 30')
  })

  it('montre « Mon compte » avec ses opérations à ranger quand un compte perso est branché, et y mène', async () => {
    await shows(budgetState({ personal: { any_connected: true, mine: { connected: true, to_sort: 3, read_state: 'fresh' }, partner: { connected: false } } }))
    const line = screen.getByRole('link', { name: /^Mon compte/ })
    expect(plain(line.textContent)).toBe('Mon compte3 à ranger')
    expect(line.getAttribute('href')).toBe('/budget/perso')
  })

  it('seul le compte de Léa est branché : la ligne dit le sien, pas « Mon compte »', async () => {
    await shows(budgetState({ personal: { any_connected: true, mine: { connected: false, to_sort: 0, read_state: 'none' }, partner: { connected: true } } }))
    expect(screen.getByRole('link', { name: 'Le compte de Léa' }).getAttribute('href')).toBe('/budget/perso')
    expect(screen.queryByText('Mon compte')).toBeNull()
  })

  it('des opérations à ranger : la bulle les dit, et « Voir » y mène', async () => {
    await shows(budgetState({ bubble: bubble({ situation: 'to_sort', count: 4 }), to_sort: { count: 4, pending_at_bank: 0, household: 4, personal_mine: 0 } }))
    expect(bubbleText()).toBe('4 opérations à ranger ce soir. Voir')
    expect(within(bubbleRegion()).getByRole('link', { name: 'Voir' }).getAttribute('href')).toBe('/budget/operations')
  })

  it('dit la proposition de l’autre pour le reste du mois quand l’API la met en tête (priorité 2), même avec des opérations à ranger', async () => {
    await shows(
      budgetState({
        bubble: bubble({ situation: 'plan_change_to_answer' }),
        to_sort: { count: 3, pending_at_bank: 0, household: 3, personal_mine: 0 },
        pending_for_me: {
          proposal: { kind: 'leftover', id: '00000000-0000-4000-8000-0000000000e1', created_at: '2026-11-12T08:00:00Z', author: { first_name: 'Léa', is_me: false } },
          advances_to_confirm: [],
        },
        leftover: {
          state: 'proposed',
          months: ['2026-10'],
          amount: euros(6_000),
          shares: [
            { person: { first_name: 'Léa', is_me: false }, amount: euros(3_900) },
            { person: { first_name: 'Sam', is_me: true }, amount: euros(2_100) },
          ],
          choice: null,
          proposed_choice: 'take',
          proposed_always: false,
          proposer: { first_name: 'Léa', is_me: false },
          effective_month: '2026-12',
          rule: 'ask',
        },
      }),
    )
    expect(bubbleText()).toBe('Léa propose : reprendre les 60 € d’octobre. Toi 21 €, Léa 39 €. D’accord ?')
  })

  it('le point du mois à faire, avec ou sans banque : la bulle le dit, et « Faire le point » y mène', async () => {
    await shows(budgetState({ today: '2026-12-01', month: '2026-12', bubble: bubble({ situation: 'month_review', month: '2026-11' }), bank: { ...budgetState().bank, state: 'none' } }))
    expect(bubbleText()).toBe('Novembre est bouclé ! On fait le point ?')
    expect(screen.getByRole('link', { name: 'Faire le point' }).getAttribute('href')).toBe('/budget/point')
  })

  describe('répondre à la proposition de l’autre pour le reste', () => {
    const PROPOSAL = '00000000-0000-4000-8000-0000000000e1'
    const proposed = () =>
      budgetState({
        bubble: bubble({ situation: 'plan_change_to_answer' }),
        pending_for_me: {
          proposal: { kind: 'leftover', id: PROPOSAL, created_at: '2026-12-01T08:00:00Z', author: { first_name: 'Léa', is_me: false } },
          advances_to_confirm: [],
        },
        leftover: {
          state: 'proposed',
          months: ['2026-11'],
          amount: euros(6_000),
          shares: [],
          choice: null,
          proposed_choice: 'cushion',
          proposed_always: false,
          proposer: { first_name: 'Léa', is_me: false },
          effective_month: null,
          rule: 'ask',
        },
      })
    const sent: { key: string | null; body: unknown }[] = []
    beforeEach(() => (sent.length = 0))
    const answersWith = (status: number) =>
      serveur.use(
        http.post(`${API}/budget/proposals/:id/answers`, async ({ request, params }) => {
          expect(params.id).toBe(PROPOSAL)
          sent.push({ key: request.headers.get('Idempotency-Key'), body: await request.json() })
          answers(budgetState({ today: '2026-12-01', month: '2026-12' }))
          if (status === 409) {
            return HttpResponse.json(
              { type: 'https://notre-popote.fr/problemes/proposition_close', title: 'x', status, code: 'proposition_close' },
              { status, headers: { 'Content-Type': 'application/problem+json' } },
            )
          }
          return HttpResponse.json({ state: 'accepted' }, { status: 201 })
        }),
      )

    it('« D’accord » : une seule réponse, avec sa clé ; le budget relu, le focus va à la bulle', async () => {
      await shows(proposed())
      answersWith(201)
      const user = userEvent.setup()
      expect(bubbleText()).toBe('Léa propose : garder en coussin les 60 € de novembre. D’accord ?')
      await user.dblClick(screen.getByRole('button', { name: 'D’accord' }))
      await waitFor(() => expect(bubbleText()).toBe('Tout est rangé. 299 € pour finir décembre.'))
      expect(document.activeElement).toBe(bubbleRegion())
      expect(sent).toEqual([{ key: expect.stringMatching(/^"[^"]+"$/) as string, body: { answer: 'accept' } }])
      expect(screen.queryByRole('button', { name: 'Non' })).toBeNull()
    })

    it('trop tard (retirée, ou le virement concerné est annoncé) : la réponse est close, sans « Réessayer »', async () => {
      await shows(proposed())
      answersWith(409)
      const user = userEvent.setup()
      await user.click(screen.getByRole('button', { name: 'Non' }))
      await waitFor(() => expect(plain(document.querySelector('[data-write-line]')!.textContent)).toBe('Cette proposition n’attend plus de réponse.'))
      expect(bubbleText()).toBe('Tout est rangé. 299 € pour finir décembre.')
      expect(screen.queryByRole('button', { name: 'Réessayer' })).toBeNull()
      await waitFor(() => expect(document.activeElement).toBe(bubbleRegion()))
      expect(sent).toEqual([{ key: expect.stringMatching(/^"[^"]+"$/) as string, body: { answer: 'refuse' } }])
    })
  })

  describe('la proposition de budget de l’autre : la bulle dit ce qu’elle change avant « D’accord » (§ 10 et § 12.1)', () => {
    const PROPOSAL = proposal().id
    const proposed = (kind: 'plan' | 'review' | 'leftover_rule' = 'plan') =>
      budgetState({
        bubble: bubble({ situation: 'plan_change_to_answer' }),
        pending_for_me: { proposal: { kind, id: PROPOSAL, created_at: '2026-12-01T08:00:00Z', author: { first_name: 'Léa', is_me: false } }, advances_to_confirm: [] },
      })
    const fromLea = (overrides: Parameters<typeof proposal>[0] = {}) => proposal({ i_am_author: false, author_seat_id: LEA_SEAT, author_name: 'Léa', ...overrides })
    const PLAN = 'Léa propose un changement. Ton revenu : 2 800 € au lieu de 2 600 €. À partir de décembre : toi 714 €, Léa 357 €. D’accord ?'
    const agree = () => screen.queryByRole('button', { name: 'D’accord' })
    const unread = () => screen.queryByText('Je n’arrive pas à lire la proposition.')

    it('pas de « D’accord » ni de « Non » tant que la bulle ne dit pas ce qui change', async () => {
      let answer: () => void = () => undefined
      const answered = new Promise<void>((resolve) => (answer = resolve))
      serveur.use(
        http.get(`${API}/budget/proposals/current`, async () => {
          await answered
          return HttpResponse.json({ proposal: fromLea(), last_answered: null })
        }),
      )
      await shows(proposed())
      expect(bubbleText()).toBe('Léa propose un changement.')
      expect(agree()).toBeNull()
      expect(screen.queryByRole('button', { name: 'Non' })).toBeNull()
      answer()
      await waitFor(() => expect(bubbleText()).toBe(PLAN))
      expect(agree()).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Non' })).toBeInTheDocument()
    })

    it('la proposition illisible : la bulle le dit, sans bouton pour répondre ; « Réessayer » la relit', async () => {
      serveur.use(http.get(`${API}/budget/proposals/current`, () => HttpResponse.json({ title: 'x' }, { status: 503, headers: { 'Content-Type': 'application/problem+json' } })))
      await shows(proposed())
      expect(await screen.findByText('Je n’arrive pas à lire la proposition.')).toBeInTheDocument()
      expect(bubbleText()).toBe('Léa propose un changement.')
      expect(agree()).toBeNull()
      serveur.use(http.get(`${API}/budget/proposals/current`, () => HttpResponse.json({ proposal: fromLea(), last_answered: null })))
      await userEvent.setup().click(screen.getByRole('button', { name: 'Réessayer' }))
      await waitFor(() => expect(bubbleText()).toBe(PLAN))
      expect(unread()).toBeNull()
      expect(agree()).toBeInTheDocument()
    })

    it('une autre proposition que celle de la bulle (l’une retirée, l’autre faite entre deux lectures) : rien à accepter, « Réessayer » relit les deux', async () => {
      const OTHER = '00000000-0000-4000-8000-0000000000e9'
      serveur.use(http.get(`${API}/budget/proposals/current`, () => HttpResponse.json({ proposal: fromLea({ id: OTHER }), last_answered: null })))
      await shows(proposed())
      expect(await screen.findByText('Je n’arrive pas à lire la proposition.')).toBeInTheDocument()
      expect(bubbleText()).toBe('Léa propose un changement.')
      expect(agree()).toBeNull()
      const relu = proposed()
      relu.pending_for_me.proposal!.id = OTHER
      answers(relu)
      await userEvent.setup().click(screen.getByRole('button', { name: 'Réessayer' }))
      await waitFor(() => expect(bubbleText()).toBe(PLAN))
      expect(agree()).toBeInTheDocument()
    })

    it('répondu, la proposition close se relit avant le budget : la bulle ne la dit pas illisible le temps qu’il arrive', async () => {
      let closedRead = false
      let release: () => void = () => undefined
      const budgetReread = new Promise<void>((resolve) => (release = resolve))
      serveur.use(
        http.get(`${API}/budget/proposals/current`, () => HttpResponse.json({ proposal: fromLea(), last_answered: null })),
        http.post(`${API}/budget/proposals/:id/answers`, () => {
          serveur.use(
            http.get(`${API}/budget/proposals/current`, () => {
              closedRead = true
              return HttpResponse.json({ proposal: null, last_answered: null })
            }),
            http.get(`${API}/me/budget`, async () => {
              await budgetReread
              return HttpResponse.json(budgetState())
            }),
          )
          return HttpResponse.json({ state: 'accepted' }, { status: 201 })
        }),
      )
      await shows(proposed())
      await waitFor(() => expect(bubbleText()).toBe(PLAN))
      await userEvent.setup().click(screen.getByRole('button', { name: 'D’accord' }))
      await waitFor(() => expect(closedRead).toBe(true))
      // Le rendu qui suivrait la relecture de la proposition : on lui en laisse le temps avant de dire qu'il n'a rien montré.
      await expect(screen.findByText('Je n’arrive pas à lire la proposition.', undefined, { timeout: 300 })).rejects.toThrow(/Unable to find/)
      release()
      await waitFor(() => expect(bubbleText()).toBe('Tout est rangé. 299 € pour finir novembre.'))
      expect(unread()).toBeNull()
    })

    describe('la règle du reste (le réglage « Le reste du mois »)', () => {
      const leftoverRule = (rule_proposal: ReturnType<typeof currentLeftover>['rule_proposal']) =>
        serveur.use(http.get(`${API}/budget/leftovers/current`, () => HttpResponse.json(currentLeftover({ rule: 'deduct', rule_proposal }))))

      it('la bulle la lit avant « D’accord », puis la réponse part pour elle', async () => {
        const sent: unknown[] = []
        leftoverRule({ id: PROPOSAL, rule: 'ask', proposer: { first_name: 'Léa', is_me: false } })
        serveur.use(
          http.post(`${API}/budget/proposals/:id/answers`, async ({ request, params }) => {
            sent.push({ id: params.id, body: await request.json() })
            return HttpResponse.json({ state: 'accepted' }, { status: 201 })
          }),
        )
        await shows(proposed('leftover_rule'))
        await waitFor(() =>
          expect(bubbleText()).toBe('Léa propose un changement. Le reste du mois : « On nous le demande » au lieu de « Le déduire », à partir du prochain point. D’accord ?'),
        )
        await userEvent.setup().click(screen.getByRole('button', { name: 'D’accord' }))
        await waitFor(() => expect(sent).toEqual([{ id: PROPOSAL, body: { answer: 'accept' } }]))
      })

      it('un reste lu juste avant ailleurs (les réglages), sans la proposition : la bulle le relit plutôt que la dire illisible', async () => {
        answers(budgetState())
        const { queryClient } = mount()
        await waitFor(() => expect(bubbleText()).toBe('Tout est rangé. 299 € pour finir novembre.'))
        // Frais pour l'appli (30 s) : lu avant que Léa ne propose.
        queryClient.setQueryDefaults(leftoverOptions.queryKey, { staleTime: 30_000 })
        queryClient.setQueryData(leftoverOptions.queryKey, currentLeftover({ rule: 'deduct' }))
        leftoverRule({ id: PROPOSAL, rule: 'ask', proposer: { first_name: 'Léa', is_me: false } })
        answers(proposed('leftover_rule'))
        await act(() => queryClient.invalidateQueries({ queryKey: ['budget'], exact: true }))
        await waitFor(() => expect(bubbleText()).toMatch(/^Léa propose un changement\. Le reste du mois : « On nous le demande »/))
        expect(agree()).toBeInTheDocument()
      })

      it('retirée entre les deux lectures : rien à accepter', async () => {
        leftoverRule(null)
        await shows(proposed('leftover_rule'))
        expect(await screen.findByText('Je n’arrive pas à lire la proposition.')).toBeInTheDocument()
        expect(bubbleText()).toBe('Léa propose un changement.')
        expect(agree()).toBeNull()
      })
    })

    it('« Verser plus » : la somme, le mois, la part de chacun, puis la réponse part pour cette proposition', async () => {
      const shortfall = {
        type: 'shortfall' as const,
        month: '2027-02',
        amount_cents: 24_000,
        shares: [
          { seat_id: LEA_SEAT, amount_cents: 14_400 },
          { seat_id: SAM_SEAT, amount_cents: 9_700 },
        ],
      }
      const sent: unknown[] = []
      serveur.use(
        http.get(`${API}/budget/proposals/current`, () => HttpResponse.json({ proposal: fromLea({ kind: 'review', changes: [shortfall], new_transfers: [] }), last_answered: null })),
        http.post(`${API}/budget/proposals/:id/answers`, async ({ request, params }) => {
          sent.push({ id: params.id, body: await request.json() })
          return HttpResponse.json({ state: 'accepted' }, { status: 201 })
        }),
      )
      await shows(proposed('review'))
      await waitFor(() => expect(bubbleText()).toBe('Léa propose : verser les 240 € de plus de février. Toi 97 €, Léa 144 €. D’accord ?'))
      await userEvent.setup().click(screen.getByRole('button', { name: 'D’accord' }))
      await waitFor(() => expect(sent).toEqual([{ id: PROPOSAL, body: { answer: 'accept' } }]))
    })
  })

  it('une relecture en panne garde l’écran déjà lu : seule la première lecture mène à l’écran d’erreur', async () => {
    const { queryClient } = await shows(budgetState())
    serveur.use(http.get(`${API}/me/budget`, () => HttpResponse.json({ title: 'x' }, { status: 503, headers: { 'Content-Type': 'application/problem+json' } })))
    await act(() => queryClient.refetchQueries({ type: 'active' }))
    // La frontière d'erreur se montre un rendu plus tard : on lui en laisse le temps avant de dire qu'elle n'est pas venue.
    await expect(screen.findByRole('button', { name: etats.reessayer }, { timeout: 300 })).rejects.toThrow(/Unable to find/)
    expect(bubbleText()).toBe('Tout est rangé. 299 € pour finir novembre.')
  })

  it('une panne : l’écran d’erreur, puis « Réessayer » relit le budget', async () => {
    let calls = 0
    serveur.use(
      http.get(`${API}/me/budget`, () => {
        calls += 1
        return calls === 1
          ? HttpResponse.json({ title: 'x' }, { status: 503, headers: { 'Content-Type': 'application/problem+json' } })
          : HttpResponse.json(budgetState())
      }),
    )
    mount()
    await userEvent.click(await screen.findByRole('button', { name: etats.reessayer }))
    await waitFor(() => expect(bubbleText()).toBe('Tout est rangé. 299 € pour finir novembre.'))
  })
})

describe('le refus de ma proposition de budget dans ma bulle (§ 12.1)', () => {
  const PROPOSAL = proposal().id
  const refusedState = () => budgetState({ bubble: bubble({ situation: 'proposal_refused', proposal_id: PROPOSAL }) })
  const electricity = (cents: number) => ({ label: 'Électricité', amount_cents: cents, period: 'month' })
  const refused = proposal({ state: 'refused', answered_at: '2026-11-14T08:00:00Z', changes: [{ type: 'charge_changed', before: electricity(6_000), after: electricity(6_500) }] })
  const understood = () => screen.queryByRole('button', { name: 'Compris' })
  // Le refus d'une règle du reste se lit dans le reste courant : sans lui, la bulle ne la dit pas.
  beforeEach(() => serveur.use(http.get(`${API}/budget/leftovers/current`, () => HttpResponse.json(currentLeftover()))))

  it('dit ce que Léa a refusé ; « Compris » le dit lu une fois, sous une clé, et la bulle dit la suite', async () => {
    const sent: { path: string; key: string | null }[] = []
    serveur.use(
      http.get(`${API}/budget/proposals/current`, () => HttpResponse.json({ proposal: null, last_answered: refused })),
      http.post(`${API}/budget/proposals/:id/acknowledgements`, ({ request, params }) => {
        sent.push({ path: `/budget/proposals/${String(params.id)}/acknowledgements`, key: request.headers.get('Idempotency-Key') })
        answers(budgetState())
        return HttpResponse.json(refused, { status: 201 })
      }),
    )
    const { container } = await shows(refusedState())
    await waitFor(() => expect(bubbleText()).toBe('Léa a dit non pour la charge « Électricité » à 65 €.'))
    await verifieAxe(container)
    await userEvent.setup().dblClick(understood()!)
    await waitFor(() => expect(bubbleText()).toBe('Tout est rangé. 299 € pour finir novembre.'))
    expect(understood()).toBeNull()
    expect(bubbleRegion()).toHaveFocus()
    expect(sent).toEqual([{ path: `/budget/proposals/${PROPOSAL}/acknowledgements`, key: expect.stringMatching(/^"[0-9a-f-]{36}"$/) }])
  })

  it('un partage « Autre » refusé se dit par les parts de chacun, la mienne d’abord, pas par son nom', async () => {
    const share = (bps: number) => ({ rule: 'custom', custom_bps: bps })
    const customRefused = proposal({ state: 'refused', answered_at: '2026-11-14T08:00:00Z', changes: [{ type: 'share_rule', before: share(6_000), after: share(6_500) }] })
    serveur.use(
      http.get(`${API}/budget/proposals/current`, () => HttpResponse.json({ proposal: null, last_answered: customRefused })),
      http.get(`${API}/budget/setup`, () => HttpResponse.json(setupDraft({ state: 'posed', step: null }))),
    )
    await shows(refusedState())
    await waitFor(() => expect(bubbleText()).toBe('Léa a dit non pour le partage toi 65 %, Léa 35 %.'))
  })

  it('le refus de ma règle du reste : la bulle dit laquelle, lue avec le reste du mois', async () => {
    serveur.use(
      http.get(`${API}/budget/proposals/current`, () => HttpResponse.json({ proposal: null, last_answered: null })),
      http.get(`${API}/budget/leftovers/current`, () => HttpResponse.json(currentLeftover({ rule_refusal: { id: PROPOSAL, rule: 'cushion' } }))),
    )
    await shows(refusedState())
    await waitFor(() => expect(bubbleText()).toBe('Léa a dit non pour le reste « Le garder en coussin ».'))
    expect(understood()).toBeInTheDocument()
  })

  it('un autre refus de règle que celui de la bulle : la bulle dit seulement qui a dit non', async () => {
    serveur.use(
      http.get(`${API}/budget/proposals/current`, () => HttpResponse.json({ proposal: null, last_answered: null })),
      http.get(`${API}/budget/leftovers/current`, () =>
        HttpResponse.json(currentLeftover({ rule_refusal: { id: '00000000-0000-4000-8000-0000000000f9', rule: 'cushion' } })),
      ),
    )
    await shows(refusedState())
    await waitFor(() => expect(bubbleText()).toBe('Léa a dit non.'))
  })

  it('le refus de ma réponse au reste : la bulle dit les euros et le mois refusés, puis « Compris » (§ 10)', async () => {
    const refusal = { id: PROPOSAL, choice: 'take' as const, by: { first_name: 'Léa', is_me: false } }
    const reopened = leftoverQuestion({ state: 'to_decide', proposer: null, proposal_id: null, last_refusal: refusal })
    serveur.use(
      http.get(`${API}/budget/proposals/current`, () => HttpResponse.json({ proposal: null, last_answered: null })),
      http.get(`${API}/budget/leftovers/current`, () => HttpResponse.json(currentLeftover({ leftover: reopened }))),
    )
    await shows(refusedState())
    await waitFor(() => expect(bubbleText()).toBe('Léa a dit non pour les 60 € de novembre.'))
    expect(understood()).toBeInTheDocument()
  })

  it('un autre refus du reste que celui de la bulle : la bulle dit seulement qui a dit non', async () => {
    const other = { id: '00000000-0000-4000-8000-0000000000f9', choice: 'take' as const, by: { first_name: 'Léa', is_me: false } }
    serveur.use(
      http.get(`${API}/budget/proposals/current`, () => HttpResponse.json({ proposal: null, last_answered: null })),
      http.get(`${API}/budget/leftovers/current`, () => HttpResponse.json(currentLeftover({ leftover: leftoverQuestion({ state: 'to_decide', last_refusal: other }) }))),
    )
    await shows(refusedState())
    await waitFor(() => expect(bubbleText()).toBe('Léa a dit non.'))
  })

  it('la proposition illisible : la bulle dit qui a dit non, et « Compris » le dit lu quand même', async () => {
    serveur.use(
      http.get(`${API}/budget/proposals/current`, () => HttpResponse.json({ title: 'x' }, { status: 503, headers: { 'Content-Type': 'application/problem+json' } })),
      http.post(`${API}/budget/proposals/:id/acknowledgements`, () => {
        answers(budgetState())
        return HttpResponse.json(refused, { status: 201 })
      }),
    )
    await shows(refusedState())
    expect(bubbleText()).toBe('Léa a dit non.')
    await userEvent.setup().click(understood()!)
    await waitFor(() => expect(bubbleText()).toBe('Tout est rangé. 299 € pour finir novembre.'))
  })

  it('sans réponse, relit le budget : la bulle ne dit plus le refus, il est donc lu', async () => {
    serveur.use(
      http.get(`${API}/budget/proposals/current`, () => HttpResponse.json({ proposal: null, last_answered: refused })),
      http.post(`${API}/budget/proposals/:id/acknowledgements`, () => {
        answers(budgetState())
        return HttpResponse.error()
      }),
    )
    await shows(refusedState())
    await userEvent.setup().click(understood()!)
    await waitFor(() => expect(bubbleText()).toBe('Tout est rangé. 299 € pour finir novembre.'), { timeout: 8000 })
    expect(screen.queryByText('Pas sûr que ce soit noté.')).toBeNull()
  }, 12_000)
})

describe('l’accès à la banque dans la bulle', () => {
  const expiring = (bank: Partial<BudgetState['bank']> = {}) => {
    const base = budgetState()
    return budgetState({ bubble: bubble({ situation: 'bank_access_expiring', days: 5 }), bank: { ...base.bank, state: 'expiring', access_days_left: 5, ...bank } })
  }

  it('qui s’arrête bientôt : celui qui l’a donné le renouvelle', async () => {
    const { container } = await shows(expiring())
    expect(bubbleText()).toBe('Mon accès à ta banque s’arrête dans 5 jours.')
    expect(within(bubbleRegion().closest('.bulle') as HTMLElement).getByRole('link', { name: 'Renouveler' })).toHaveAttribute('href', '/budget/banque/renouveler')
    await verifieAxe(container)
  })

  it('arrêté : celui qui l’a donné le renouvelle aussi', async () => {
    const base = budgetState()
    await shows(budgetState({ bubble: bubble({ situation: 'bank_access_stopped' }), bank: { ...base.bank, state: 'stopped', access_days_left: 0 } }))
    expect(bubbleText()).toBe('Mon accès à ta banque s’est arrêté.')
    expect(screen.getByRole('link', { name: 'Renouveler' })).toHaveAttribute('href', '/budget/banque/renouveler')
  })

  it('l’autre membre ne le renouvelle pas : il le reprend, quand l’API le permet', async () => {
    await shows(expiring({ granted_by: { first_name: 'Léa', is_me: false }, can_take_over: true }))
    expect(screen.getByRole('link', { name: 'Reprendre' })).toHaveAttribute('href', '/budget/banque/reprendre')
    expect(screen.queryByRole('link', { name: 'Renouveler' })).toBeNull()
  })

  it('sans le droit de le reprendre, aucun bouton', async () => {
    await shows(expiring({ granted_by: { first_name: 'Léa', is_me: false }, can_take_over: false }))
    expect(screen.queryByRole('link', { name: 'Renouveler' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Reprendre' })).toBeNull()
  })
})

describe('Actualiser (§ 11.3)', () => {
  const JOINT = '00000000-0000-4000-8000-0000000000e1'
  const problem = (status: number, code: string, headers: Record<string, string> = {}) =>
    HttpResponse.json({ status, code }, { status, headers: { 'Content-Type': 'application/problem+json', ...headers } })
  const refreshButton = () => within(topBlock()).getByRole('button', { name: /Actualiser$/ })
  const refreshLine = () => plain(within(topBlock()).getByRole('status').textContent)

  let posts: { key: string | null; body: unknown }[]
  let budgetReads: number
  beforeEach(() => {
    posts = []
    budgetReads = 0
    const base = budgetState()
    serveur.use(
      http.get(`${API}/me/budget`, () => {
        budgetReads += 1
        // Relu après la lecture : le compte vient d'être lu à 21 h 05.
        return HttpResponse.json(budgetReads === 1 ? base : budgetState({ to_finish: { ...base.to_finish!, read_at: '2026-11-13T20:05:00Z' } }))
      }),
      http.get(`${API}/budget/bank-connections`, () =>
        HttpResponse.json({ items: [jointConnection({ id: '00000000-0000-4000-8000-0000000000e0', state: 'expired' }), jointConnection({ id: JOINT })], next_cursor: null }),
      ),
    )
  })
  afterEach(() => vi.useRealTimers())

  /** La lecture répond `answer` ; la réponse attend `gate`, pour voir l'écran pendant la lecture. */
  function answersReading(answer: (id: string) => Response, gate: Promise<void> = Promise.resolve()) {
    serveur.use(
      http.post(`${API}/budget/bank-readings`, async ({ request }) => {
        const body = (await request.json()) as { id: string }
        posts.push({ key: request.headers.get('Idempotency-Key'), body })
        await gate
        return answer(body.id)
      }),
    )
  }
  const readOk = (id: string) => HttpResponse.json(reading({ id, connection_id: JOINT, account_id: null, outcome: 'ok' }), { status: 201 })

  it('lit le compte joint tout de suite : la flèche tourne, puis le budget relu dit la nouvelle heure', async () => {
    const user = userEvent.setup()
    let open = () => {}
    answersReading(readOk, new Promise((resolve) => (open = resolve)))
    mount()
    await waitFor(() => expect(refreshButton()).toHaveAccessibleName('Lu à 21 h. Actualiser'))
    await user.click(refreshButton())
    await waitFor(() => expect(refreshButton()).toHaveAttribute('aria-busy', 'true'))
    expect(refreshLine()).toBe('Je lis ta banque…')
    // Un second appui pendant la lecture n'en demande pas une autre.
    await user.click(refreshButton())
    open()
    await waitFor(() => expect(refreshButton()).toHaveAccessibleName('Lu à 21 h 05. Actualiser'))
    expect(refreshLine()).toBe('C’est relu.')
    expect(posts).toHaveLength(1)
    expect(posts[0]?.body).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), connection_id: JOINT, account_id: null })
    // L'`id` fait l'idempotence de la lecture : aucune clé ne part.
    expect(posts[0]?.key).toBeNull()
  })

  it('en pause 10 minutes après une lecture réussie', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    answersReading(readOk)
    mount()
    await user.click(await within(await screen.findByRole('region', { name: /Pour finir/ })).findByRole('button', { name: /Actualiser$/ }))
    await waitFor(() => expect(refreshLine()).toBe('C’est relu.'))
    expect(refreshButton()).toHaveAttribute('aria-disabled', 'true')
    await user.click(refreshButton())
    expect(posts).toHaveLength(1)
    act(() => vi.advanceTimersByTime(9 * 60_000))
    expect(refreshButton()).toHaveAttribute('aria-disabled', 'true')
    act(() => vi.advanceTimersByTime(60_000))
    expect(refreshButton()).not.toHaveAttribute('aria-disabled')
    await user.click(refreshButton())
    await waitFor(() => expect(posts).toHaveLength(2))
  })

  it('déjà relue il y a peu (`429`) : dit l’attente que l’API donne, et attend', async () => {
    const user = userEvent.setup()
    answersReading(() => problem(429, 'lecture_en_pause', { 'Retry-After': '480' }))
    mount()
    await user.click(await screen.findByRole('button', { name: /Actualiser$/ }))
    await waitFor(() => expect(refreshLine()).toBe('Je pourrai relire dans 8 minutes.'))
    expect(refreshButton()).toHaveAttribute('aria-disabled', 'true')
  })

  it('les connexions refusées (`429`) avant la lecture : même attente, aucune lecture demandée', async () => {
    const user = userEvent.setup()
    answersReading(readOk)
    serveur.use(http.get(`${API}/budget/bank-connections`, () => problem(429, 'trop_de_demandes', { 'Retry-After': '120' })))
    mount()
    await user.click(await screen.findByRole('button', { name: /Actualiser$/ }))
    await waitFor(() => expect(refreshLine()).toBe('Je pourrai relire dans 2 minutes.'))
    expect(posts).toHaveLength(0)
  })

  it('une lecture déjà en cours (`409`) : le dit, sans en demander une autre', async () => {
    const user = userEvent.setup()
    answersReading(() => problem(409, 'lecture_en_cours'))
    mount()
    await user.click(await screen.findByRole('button', { name: /Actualiser$/ }))
    await waitFor(() => expect(refreshLine()).toBe('Je lis déjà ta banque.'))
    expect(posts).toHaveLength(1)
  })

  it('la banque ne donne rien : le dit, relit le budget (qui dit la panne), et laisse réessayer', async () => {
    const user = userEvent.setup()
    answersReading((id) => HttpResponse.json(reading({ id, connection_id: JOINT, account_id: null, outcome: 'unreachable' }), { status: 201 }))
    mount()
    await user.click(await screen.findByRole('button', { name: /Actualiser$/ }))
    await waitFor(() => expect(refreshLine()).toBe('Ta banque n’a rien donné. Tes chiffres restent ceux de la dernière lecture.'))
    expect(budgetReads).toBe(2)
    expect(refreshButton()).not.toHaveAttribute('aria-disabled')
  })

  it('un refus de l’API (`503`) : le dit, et laisse réessayer', async () => {
    const user = userEvent.setup()
    answersReading(() => problem(503, 'banque_indisponible'))
    mount()
    await user.click(await screen.findByRole('button', { name: /Actualiser$/ }))
    await waitFor(() => expect(refreshLine()).toBe('Ta banque n’a rien donné. Tes chiffres restent ceux de la dernière lecture.'))
    expect(refreshButton()).not.toHaveAttribute('aria-disabled')
  })

  it('l’accès arrêté : « Lu » reste, sans « Actualiser »', async () => {
    const base = budgetState()
    serveur.use(http.get(`${API}/me/budget`, () => HttpResponse.json(budgetState({ bubble: bubble({ situation: 'bank_access_stopped' }), bank: { ...base.bank, state: 'stopped' } }))))
    mount()
    expect(await screen.findByText('Lu à 21 h')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Actualiser/ })).toBeNull()
  })
})

describe('les avances sur l’écran Budget (§ 6 et § 9)', () => {
  const RESTAURANT = '00000000-0000-4000-8000-0000000000a1'
  const toConfirm = (label: string): BudgetState['pending_for_me']['advances_to_confirm'][number] => ({
    id: RESTAURANT,
    version: 1,
    said_by: { first_name: 'Sam', is_me: false },
    incurred_on: '2026-11-08',
    mode: 'deduct',
    lines: [{ label, kind: 'post', charge_id: '00000000-0000-4000-8000-0000000000c1', amount: euros(4_500) }],
    total: euros(4_500),
  })

  /** Léa est connectée ; Sam a dit qu'elle avait payé le restaurant. La fausse API note chaque réponse et compte les lectures du budget. */
  async function opensAsLea(label = 'Restaurants') {
    const api = { asked: true, reads: 0, sent: [] as { path: string; key: string | null }[] }
    serveur.use(
      http.get(`${API}/me`, () => HttpResponse.json(LEA)),
      http.get(`${API}/me/budget`, () => {
        api.reads += 1
        return HttpResponse.json(budgetState({ pending_for_me: { proposal: null, advances_to_confirm: api.asked ? [toConfirm(label)] : [] } }))
      }),
      http.post(`${API}/budget/advances/:id/:answer`, ({ request }) => {
        api.sent.push({ path: new URL(request.url).pathname.replace('/api/v1', ''), key: request.headers.get('Idempotency-Key') })
        api.asked = false
        return HttpResponse.json({ outcome: 'done', advance: { id: RESTAURANT, version: 2 } })
      }),
    )
    const rendu = mount()
    await waitFor(() => expect(bubbleText()).toMatch(/^Sam dit que tu as payé/))
    return { api, user: userEvent.setup(), ...rendu }
  }

  it('une carte par personne qui a avancé : le virement d’après est celui de l’API ; sans virement d’où se retirer, la carte le tait', async () => {
    await shows(
      budgetState({
        advances: [
          { person: { first_name: 'Sam', is_me: true }, advanced: euros(10_240), next_month: '2026-12', next_transfer: euros(58_860) },
          { person: { first_name: 'Léa', is_me: false }, advanced: euros(4_500), next_month: null, next_transfer: null },
        ],
      }),
    )
    expect(plain(screen.getByText('Tu as avancé 102,40 €.').parentElement!.textContent)).toBe('Tu as avancé 102,40 €. Décembre : 588,60 € à verser.')
    expect(plain(screen.getByText('Léa a avancé 45 €.').parentElement!.textContent)).toBe('Léa a avancé 45 €.')
  })

  it('l’avance de l’autre dit que le virement d’après est le sien, pas le mien', async () => {
    await shows(
      budgetState({
        advances: [
          { person: { first_name: 'Léa', is_me: false }, advanced: euros(300), next_month: '2027-01', next_transfer: euros(107_100) },
          { person: { first_name: 'Léa', is_me: false }, advanced: euros(300), next_month: '2027-04', next_transfer: euros(107_100) },
        ],
      }),
    )
    expect(screen.getAllByText('Léa a avancé 3 €.').map((strong) => plain(strong.parentElement!.textContent))).toEqual([
      'Léa a avancé 3 €. Son virement de janvier : 1 071 €.',
      'Léa a avancé 3 €. Son virement d’avril : 1 071 €.',
    ])
  })

  it('sans avance, aucune carte', async () => {
    await shows(budgetState())
    expect(screen.queryByText(/a avancé|as avancé/)).toBeNull()
  })

  it('l’avance dite pour Léa passe avant la bulle du jour ; « Oui, c’est ça » la confirme, la bulle le dit et prend le focus', async () => {
    const { api, user, container } = await opensAsLea()
    expect(bubbleText()).toBe('Sam dit que tu as payé : Restaurants, 45 €. C’est ça ? Oui, c’est ça Non')
    await verifieAxe(container)
    const readsBefore = api.reads
    await user.click(within(bubbleRegion()).getByRole('button', { name: 'Oui, c’est ça' }))
    await waitFor(() => expect(bubbleText()).toBe('C’est compté. Merci.'))
    expect(document.activeElement).toBe(bubbleRegion())
    expect(api.sent).toEqual([{ path: `/budget/advances/${RESTAURANT}/confirmations`, key: expect.stringMatching(/^"[^"]+"$/) as string }])
    await waitFor(() => expect(api.reads).toBeGreaterThan(readsBefore))
  })

  it('« Non » l’annule : rien n’est compté pour Léa', async () => {
    const { api, user } = await opensAsLea()
    await user.click(within(bubbleRegion()).getByRole('button', { name: 'Non' }))
    await waitFor(() => expect(bubbleText()).toBe('D’accord. Je ne la compte pas.'))
    expect(api.sent.map(({ path }) => path)).toEqual([`/budget/advances/${RESTAURANT}/cancellations`])
  })

  it('deux touches sur « Oui, c’est ça » ne confirment qu’une fois', async () => {
    const { api } = await opensAsLea()
    const yes = within(bubbleRegion()).getByRole('button', { name: 'Oui, c’est ça' })
    fireEvent.click(yes)
    fireEvent.click(yes)
    await waitFor(() => expect(bubbleText()).toBe('C’est compté. Merci.'))
    expect(api.sent).toHaveLength(1)
  })

  it('déjà répondu ailleurs (409) : « Pas noté. », sans « Réessayer », et le budget se relit', async () => {
    const { api, user } = await opensAsLea()
    serveur.use(
      http.post(`${API}/budget/advances/:id/:answer`, () =>
        HttpResponse.json(
          { type: 'https://notre-popote.fr/problemes/deja_traitee', title: 'x', status: 409, code: 'deja_traitee' },
          { status: 409, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      ),
    )
    const readsBefore = api.reads
    await user.click(within(bubbleRegion()).getByRole('button', { name: 'Oui, c’est ça' }))
    await waitFor(() => expect(api.reads).toBeGreaterThan(readsBefore))
    expect(bubbleText()).toContain('Pas noté.')
    expect(within(bubbleRegion()).queryByRole('button', { name: 'Réessayer' })).toBeNull()
  })

  it.each([
    ['refusée', () => HttpResponse.json({ type: 'https://notre-popote.fr/problemes/erreur_interne', title: 'x', status: 500 }, { status: 500, headers: { 'Content-Type': 'application/problem+json' } }), 'Pas noté.'],
    ['sans réponse', () => HttpResponse.error(), 'Pas sûr que ce soit noté.'],
  ])('%s : le dit, et « Réessayer » rejoue la même réponse, avec sa clé', { timeout: 15_000 }, async (_case, failure, said) => {
    const { api, user } = await opensAsLea()
    const keys: (string | null)[] = []
    let down = true
    serveur.use(
      // Une fois la panne passée, la réponse tombe sur l'API simulée de `opensAsLea`.
      http.post(`${API}/budget/advances/:id/:answer`, ({ request }) => {
        if (!down) return
        keys.push(request.headers.get('Idempotency-Key'))
        return failure()
      }),
    )
    await user.click(within(bubbleRegion()).getByRole('button', { name: 'Oui, c’est ça' }))
    await waitFor(() => expect(bubbleText()).toContain(said), { timeout: 8_000 })
    expect(new Set(keys).size).toBe(1)
    down = false
    await user.click(within(bubbleRegion()).getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(bubbleText()).toBe('C’est compté. Merci.'))
    expect(api.sent).toEqual([{ path: `/budget/advances/${RESTAURANT}/confirmations`, key: keys[0] }])
  })

  it('une avance de plusieurs charges les nomme toutes, au total de l’API', async () => {
    serveur.use(
      http.get(`${API}/me`, () => HttpResponse.json(LEA)),
      http.get(`${API}/me/budget`, () => {
        const [line] = toConfirm('Électricité').lines
        const lines = [line!, { ...line!, label: 'Internet', kind: 'fixed' as const, amount: euros(3_000) }]
        return HttpResponse.json(budgetState({ pending_for_me: { proposal: null, advances_to_confirm: [{ ...toConfirm('Électricité'), lines, total: euros(7_500) }] } }))
      }),
    )
    mount()
    await waitFor(() => expect(bubbleText()).toBe('Sam dit que tu as payé : Électricité, Internet, 75 €. C’est ça ? Oui, c’est ça Non'))
  })

  it('affiche tel quel le nom d’une charge, même avec du HTML', async () => {
    await opensAsLea('<img src=x onerror=alert(1)> le resto')
    expect(bubbleText()).toBe('Sam dit que tu as payé : <img src=x onerror=alert(1)> le resto, 45 €. C’est ça ? Oui, c’est ça Non')
    expect(bubbleRegion().querySelector('img')).toBeNull()
  })
})

describe('sur PC, « Les dernières opérations » en tableau (§ 14, B14)', () => {
  const validated = (operation: Operation): Operation => ({ ...operation, status: 'validated', validated_at: '2026-11-12T20:00:00Z', validated_by: { first_name: 'Sam', is_me: true } })
  const page = (items: Operation[]) => HttpResponse.json({ items, next_cursor: null })

  /** La fausse API des opérations : les deux lectures de l'écran, et chaque demande notée. */
  function operationsAnswer({ toSort = [martin, pharmacy], done = [validated(energy), validated(leaTransfer)] }: { toSort?: Operation[] | 'down'; done?: Operation[] | 'down' } = {}) {
    const asked: URLSearchParams[] = []
    serveur.use(
      http.get(`${API}/budget/operations`, ({ request }) => {
        const query = new URL(request.url).searchParams
        asked.push(query)
        const answer = query.get('status') === 'to_sort' ? toSort : done
        return answer === 'down' ? HttpResponse.json({ code: 'panne' }, { status: 500 }) : page(answer)
      }),
    )
    return asked
  }
  const rows = (table: HTMLElement) => within(table).getAllByRole('row').map((row) => within(row).queryAllByRole('cell').map((cell) => plain(cell.textContent)))

  it('à côté des blocs : jour, libellé, étiquette, montant ; celles du joint à ranger en tête, puis les validées du mois', async () => {
    setViewport(DESKTOP)
    const asked = operationsAnswer()
    await shows(budgetState())
    const table = await screen.findByRole('table', { name: 'Les dernières opérations' })
    expect(within(table).getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Jour', 'Libellé', 'Étiquette', 'Montant'])
    await waitFor(() =>
      expect(rows(table).slice(1)).toEqual([
        ['mardi 10', 'VIR SEPA M. MARTIN', 'À toi de dire', '−45,00 €'],
        ['mardi 10', 'PRLV SEPA ENERGIE', 'Électricité validée', '−60,00 €'],
        ['lundi 2', 'VIR SEPA LEA', 'estimé Le virement de Léa validée', '+372,00 € reçu : 372,00 €'],
      ]),
    )
    // Mon compte perso a son écran (§ 8.1) : la pharmacie, à ranger chez moi, n'est pas une opération du joint.
    expect(within(table).queryByText('CB PHARMACIE DES QUAIS')).toBeNull()
    const done = asked.find((query) => query.get('status') === 'validated')
    expect([done?.get('scope'), done?.get('month')]).toEqual([null, '2026-11'])
    expect(section('Les postes')).toBeTruthy()
  })

  it('une opération validée entre les deux lectures ne se montre qu’une fois, validée', async () => {
    setViewport(DESKTOP)
    operationsAnswer({ toSort: [martin, energy], done: [validated(energy)] })
    await shows(budgetState())
    const table = await screen.findByRole('table', { name: 'Les dernières opérations' })
    await waitFor(() =>
      expect(rows(table).slice(1).map((cells) => cells.slice(1, 3))).toEqual([
        ['VIR SEPA M. MARTIN', 'À toi de dire'],
        ['PRLV SEPA ENERGIE', 'Électricité validée'],
      ]),
    )
  })

  it('au téléphone, ni tableau ni lecture des opérations : une ligne y mène, pour les rouvrir et les corriger', async () => {
    const asked = operationsAnswer()
    await shows(budgetState())
    expect(section('Les postes')).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
    expect(asked).toEqual([])
    expect(screen.getByRole('link', { name: 'Les dernières opérations' }).getAttribute('href')).toBe('/budget/operations')
  })

  it('au téléphone, les lignes vers les dernières opérations et vers un compte perso se lisent comme des liens : une flèche au bout', async () => {
    await shows(budgetState({ personal: { any_connected: true, mine: { connected: true, to_sort: 0, read_state: 'fresh' }, partner: { connected: false } } }))
    for (const name of ['Les dernières opérations', 'Mon compte']) expect(screen.getByRole('link', { name }).querySelector('svg.icone')).not.toBeNull()
  })

  it.each(['none', 'choosing_account'] as const)('sans compte joint branché (%s), aucune ligne vers les dernières opérations', async (state) => {
    await shows(budgetState({ bank: { ...budgetState().bank, state } }))
    expect(screen.queryByRole('link', { name: 'Les dernières opérations' })).toBeNull()
  })

  it('sur PC, chaque étiquette du tableau rouvre son opération dans « À ranger », pour la corriger', async () => {
    setViewport(DESKTOP)
    operationsAnswer()
    await shows(budgetState())
    const table = await screen.findByRole('table', { name: 'Les dernières opérations' })
    const label = await within(table).findByRole('link', { name: 'Électricité validée' })
    expect(label.getAttribute('href')).toBe(`/budget/operations?operation=${energy.id}`)
    expect(label.getAttribute('aria-describedby')).toBeTruthy()
    expect(plain(document.getElementById(label.getAttribute('aria-describedby')!)?.textContent ?? null)).toBe('Touche une étiquette pour la corriger.')
  })

  it('une lecture en panne ne cache que sa partie ; les deux en panne, le tableau ne se montre pas et le reste de l’écran demeure', async () => {
    setViewport(DESKTOP)
    operationsAnswer({ done: 'down' })
    const first = await shows(budgetState())
    const table = await screen.findByRole('table', { name: 'Les dernières opérations' })
    await waitFor(() => expect(rows(table).slice(1).map((cells) => cells[1])).toEqual(['VIR SEPA M. MARTIN']))
    first.unmount()

    operationsAnswer({ toSort: 'down', done: 'down' })
    await shows(budgetState())
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Les dernières opérations' })).toBeNull())
    expect(screen.queryByRole('table')).toBeNull()
    expect(section('Les postes')).toBeTruthy()
    expect(topBlock()).toBeTruthy()
  })

  it('sans opération ce mois-ci, la section le dit', async () => {
    setViewport(DESKTOP)
    operationsAnswer({ toSort: [], done: [] })
    await shows(budgetState())
    const latest = await screen.findByRole('region', { name: 'Les dernières opérations' })
    await waitFor(() => expect(plain(latest.textContent)).toBe('Les dernières opérationsAucune opération ce mois-ci.'))
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('passe axe', async () => {
    setViewport(DESKTOP)
    operationsAnswer()
    const { container } = await shows(budgetState())
    const table = await screen.findByRole('table', { name: 'Les dernières opérations' })
    await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(4))
    await verifieAxe(container)
  })
})
