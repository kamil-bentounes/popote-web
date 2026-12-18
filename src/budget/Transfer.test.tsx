import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { configure, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BudgetState, BudgetTransfer } from '../api/ressources/budget'
import { creeRouteur } from '../router'
import { verifieAxe } from '../test/axe'
import { bubble, budgetState, euros, LEA_SEAT, SAM_SEAT, transfer } from '../test/budget'
import { posedSetup, proposal } from '../test/budget-settings'
import { MotionProvider } from '../ui/MotionProvider'
import { holds } from './useBudgetWrites'
import { nouvelleCle } from '../api/idempotence'

// Le virement du mois (spec du monde Budget, § 4, § 6, § 7, § 12.1) sur le VRAI arbre de routes et le vrai client : seul le réseau est simulé.
const API = 'http://localhost:3000/api/v1'
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const LEA = { id: 'p2', email: 'lea@exemple.fr', display_name: 'Léa', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const MINE = '00000000-0000-4000-8000-0000000000a1'
const HERS = '00000000-0000-4000-8000-0000000000a2'
const PROPOSAL = '00000000-0000-4000-8000-0000000000e1'
const CREDIT = '00000000-0000-4000-8000-0000000000c9'
const LATER_CREDIT = '00000000-0000-4000-8000-0000000000ca'
const KEY = /^"[0-9a-f-]{36}"$/

type Sent = { path: string; key: string | null; body: unknown }

const serveur = setupServer()
beforeAll(() => {
  serveur.listen({ onUnhandledFrame: 'error' })
  // Une écriture, puis la relecture de l'état : la seconde par défaut ne suffit pas quand toute la suite tourne.
  configure({ asyncUtilTimeout: 3000 })
})
beforeEach(() => serveur.use(http.get(`${API}/me`, () => HttpResponse.json(SAM))))
afterEach(() => {
  serveur.resetHandlers()
  onlineManager.setOnline(true)
  vi.useRealTimers()
})
afterAll(() => {
  serveur.close()
  configure({ asyncUtilTimeout: 1000 })
})

/**
 * Le budget côté API : B1 rend `state` et compte ses lectures (`reads`), chaque écriture est notée, et `after` dit ce que B1 rendra
 * ensuite. `status` force la réponse (`'down'` : aucune réponse), `codes` le code de son erreur.
 */
function fakeApi(initial: BudgetState) {
  const api = {
    state: initial,
    reads: 0,
    planVersion: 7,
    sent: [] as Sent[],
    after: new Map<string, BudgetState>(),
    status: new Map<string, number | 'down'>(),
    codes: new Map<string, string>(),
  }
  const write = (route: string) =>
    http.post(`${API}/budget/${route}`, async ({ request }) => {
      const path = new URL(request.url).pathname.replace('/api/v1', '')
      const text = await request.text()
      api.sent.push({ path, key: request.headers.get('Idempotency-Key'), body: text === '' ? null : JSON.parse(text) })
      const kind = path.split('/').at(-1)!
      const status = api.status.get(kind)
      if (status === 'down') return HttpResponse.error()
      if (status !== undefined) {
        const code = api.codes.get(kind) ?? (status === 429 ? 'rappel_deja_envoye' : 'refuse')
        return HttpResponse.json({ type: 'about:blank', title: 'Non', status, code, instance: 'r1' }, { status, headers: { 'Content-Type': 'application/problem+json' } })
      }
      const next = api.after.get(kind)
      if (next) api.state = next
      return HttpResponse.json({}, { status: 201 })
    })
  serveur.use(
    http.get(`${API}/me/budget`, () => {
      api.reads++
      return HttpResponse.json(api.state)
    }),
    http.get(`${API}/budget/setup`, () => HttpResponse.json(posedSetup({ plan_version: api.planVersion }))),
    write('transfers/:id/declarations'),
    write('transfers/:id/retractions'),
    write('transfers/:id/reminders'),
    write('operations/:id/transfer-attributions'),
    write('acceptances'),
    write('proposals/:id/answers'),
  )
  return api
}

function mount() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: ['/budget'] }) })
  return render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
}

// Les montants portent des espaces insécables : les attentes s'écrivent avec des espaces simples.
const plain = (text: string | null) => (text ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()
const bubbleRegion = () => {
  const region = screen.queryAllByRole('status').find((candidate) => candidate.closest('.bulle') !== null)
  if (region === undefined) throw new Error('la bulle n’est pas encore là')
  return region
}
const bubbleText = () => plain(bubbleRegion().textContent)
const rows = () => within(screen.getByRole('region', { name: 'Les virements' })).getAllByRole('listitem')
const rowTexts = () => rows().map((row) => plain(row.textContent))
const writeLine = () => plain(document.querySelector('[data-write-line]')?.textContent ?? '')
const button = (name: string) => screen.queryByRole('button', { name })

async function opens(state: BudgetState) {
  const api = fakeApi(state)
  const rendu = mount()
  await waitFor(() => expect(bubbleRegion().textContent).not.toBe('Je lis le budget…'))
  return { api, user: userEvent.setup(), ...rendu }
}

// Le 1er décembre : le virement de Sam est à verser, celui de Léa aussi.
const due = (mine: Partial<BudgetTransfer> = {}, hers: Partial<BudgetTransfer> = {}, overrides: Partial<BudgetState> = {}) =>
  budgetState({
    today: '2026-12-01',
    month: '2026-12',
    bubble: bubble({ situation: 'transfer_due', amount: euros(69_100), month: '2026-12', since: 'month_start' }),
    transfers: [
      transfer({ month: '2026-12', state: 'to_pay', received: euros(0), received_on: null, ...mine }),
      transfer({ id: HERS, month: '2026-12', person: { first_name: 'Léa', is_me: false, color_slot: 2 }, amount: euros(37_200), state: 'to_pay', received: euros(0), received_on: null, ...hers }),
    ],
    month_paid: false,
    ...overrides,
  })

const announced = (source: BudgetTransfer['announced_source'] = 'declared') =>
  due({ state: 'announced', announced_source: source, announced_at: '2026-12-01T09:00:00Z' }, {}, { bubble: bubble({ situation: 'transfer_announced', month: '2026-12' }) })

const receivedOtherPending = (hers: Partial<BudgetTransfer> = {}) =>
  due({ state: 'received', received: euros(69_100), received_on: '2026-12-02' }, hers, {
    today: '2026-12-02',
    bubble: bubble({ situation: 'transfer_received_other_pending', amount: euros(69_100), month: '2026-12' }),
  })

describe('le virement du mois', () => {
  it('« C’est fait » : un seul envoi avec sa clé et la version lue du virement, « Merci ! », la ligne passe à « Annoncé » et prend le focus', async () => {
    const { api, user, container } = await opens(due({ version: 4 }))
    api.after.set('declarations', announced())
    expect(bubbleText()).toBe('Nouveau mois : verse 691 € sur le compte joint.')
    expect(await verifieAxe(container)).toEqual([])
    await user.click(button('C’est fait')!)
    await waitFor(() => expect(bubbleText()).toBe('Merci ! Je regarde ce soir s’il est arrivé.'))
    expect(api.sent).toEqual([{ path: `/budget/transfers/${MINE}/declarations`, key: expect.stringMatching(KEY), body: { transfer_version: 4 } }])
    expect(rowTexts()[0]).toBe('STon virement691 €Annoncé')
    await waitFor(() => expect(document.activeElement).toBe(rows()[0]))
    expect(button('C’est fait')).toBeNull()
  })

  it('sans banque, « C’est fait » tient lieu de reçu : rien ne promet de regarder la banque, la ligne dit « Versé »', async () => {
    const withoutBank = { bank: { ...budgetState().bank, state: 'none' as const, bank_name: null, granted_by: null, valid_until: null, access_days_left: null } }
    const { api, user } = await opens(due({}, {}, withoutBank))
    api.after.set('declarations', { ...announced(), ...withoutBank, transfers: announced().transfers.map((line) => ({ ...line, state: 'announced' as const })) })
    await user.click(button('C’est fait')!)
    await waitFor(() => expect(bubbleText()).toBe('Merci ! Je le compte comme versé.'))
    expect(rowTexts()).toEqual(['STon virement691 €Versé', 'LLéa372 €Versé'])
  })

  it('double appui sur « C’est fait » : un seul envoi', async () => {
    const { api, user } = await opens(due())
    api.after.set('declarations', announced())
    await user.dblClick(button('C’est fait')!)
    await waitFor(() => expect(bubbleText()).toBe('Merci ! Je regarde ce soir s’il est arrivé.'))
    expect(api.sent).toHaveLength(1)
  })

  it('« En retard » après le 5 : la ligne le dit, et « C’est fait » reste là', async () => {
    await opens(due({ state: 'late' }, {}, { today: '2026-12-07', bubble: bubble({ situation: 'transfer_due', amount: euros(69_100), month: '2026-12', since: 'month_start', late: true }) }))
    expect(rowTexts()[0]).toBe('STon virement691 €En retard')
    expect(button('C’est fait')).not.toBeNull()
  })

  it('« Pas encore fait » défait une coche automatique : « Annoncé, vu sur ton compte perso » repasse à « À verser »', async () => {
    const { api, user } = await opens(announced('personal_auto'))
    api.after.set('retractions', due())
    expect(rowTexts()[0]).toBe('STon virement691 €Annoncé, vu sur ton compte perso')
    await user.click(button('Pas encore fait')!)
    await waitFor(() => expect(rowTexts()[0]).toBe('STon virement691 €À verser'))
    expect(api.sent).toEqual([{ path: `/budget/transfers/${MINE}/retractions`, key: expect.stringMatching(KEY), body: { transfer_version: 1 } }])
    expect(bubbleText()).toBe('Nouveau mois : verse 691 € sur le compte joint.')
    await waitFor(() => expect(document.activeElement).toBe(rows()[0]))
  })

  it('reçu : « Reçu le 2 », « 691 € bien reçus. » et « Lui rappeler » pour Léa', async () => {
    await opens(receivedOtherPending())
    expect(bubbleText()).toBe('691 € bien reçus. Léa n’a pas encore versé.')
    expect(rowTexts()).toEqual(['STon virement691 €Reçu le 2', 'LLéa372 €À verser'])
    expect(button('Lui rappeler')).not.toBeNull()
  })

  it('reçu, et Léa a annoncé le sien : la bulle le dit, sans « Lui rappeler »', async () => {
    await opens(receivedOtherPending({ state: 'announced', announced_at: '2026-12-02T07:00:00Z', announced_source: 'declared' }))
    expect(bubbleText()).toBe('691 € bien reçus. Léa a annoncé le sien : je regarde ce soir s’il est arrivé.')
    expect(rowTexts()[1]).toBe('LLéa372 €Annoncé')
    expect(button('Lui rappeler')).toBeNull()
  })

  it('reçu en partie : « Reçu 650 € sur 691 € »', async () => {
    await opens(due({ state: 'partly_received', received: euros(65_000) }))
    expect(rowTexts()[0]).toBe('STon virement691 €Reçu 650 € sur 691 €')
  })

  it('« Lui rappeler » : un seul envoi, sans montant, « Rappel parti. », puis plus de bouton', async () => {
    const { api, user, container } = await opens(receivedOtherPending())
    api.after.set('reminders', receivedOtherPending({ reminded_today: true }))
    await user.dblClick(button('Lui rappeler')!)
    await waitFor(() => expect(bubbleText()).toBe('Rappel parti. Sur son téléphone, sans aucun montant.'))
    expect(api.sent).toEqual([{ path: `/budget/transfers/${HERS}/reminders`, key: expect.stringMatching(KEY), body: null }])
    expect(button('Lui rappeler')).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(rows()[1]))
    expect(await verifieAxe(container)).toEqual([])
  })

  it('le rappel du jour déjà parti (rechargement, autre appareil) : la bulle le dit, et « Lui rappeler » ne revient que demain', async () => {
    await opens(receivedOtherPending({ reminded_today: true }))
    expect(bubbleText()).toBe('Rappel déjà parti aujourd’hui. Un seul par jour.')
    expect(button('Lui rappeler')).toBeNull()
  })

  it('un rappel parti entre-temps d’un autre appareil (`429 rappel_deja_envoye`) : rien n’est parti, la bulle le dit et le budget est relu', async () => {
    const { api, user } = await opens(receivedOtherPending())
    api.status.set('reminders', 429)
    api.state = receivedOtherPending({ reminded_today: true })
    const readsBefore = api.reads
    await user.click(button('Lui rappeler')!)
    await waitFor(() => expect(bubbleText()).toBe('Rappel déjà parti aujourd’hui. Un seul par jour.'))
    expect(api.reads).toBeGreaterThan(readsBefore)
    expect(button('Lui rappeler')).toBeNull()
    expect(writeLine()).toBe('')
  })

  // L'API refuse le rappel d'un virement annoncé (`409 virement_deja_annonce`), même reçu en partie depuis : le bouton n'y est pas.
  it('le virement de Léa reçu en partie : « Lui rappeler » seulement tant qu’elle ne l’a pas annoncé', async () => {
    const partly = { state: 'partly_received' as const, received: euros(30_000) }
    const { unmount } = await opens(receivedOtherPending({ ...partly, announced_at: '2026-12-01T20:00:00Z', announced_source: 'declared' }))
    expect(bubbleText()).toBe('691 € bien reçus. Léa a versé 300 € sur 372 €.')
    expect(button('Lui rappeler')).toBeNull()
    unmount()
    await opens(receivedOtherPending(partly))
    expect(button('Lui rappeler')).not.toBeNull()
  })

  it.each(['virement_deja_annonce', 'virement_recu'])(
    'Léa a annoncé ou versé le sien entre-temps (`409 %s`) : rien n’est parti, le budget relu le dit, sans « Pas noté »',
    async (code) => {
      const { api, user } = await opens(receivedOtherPending())
      api.status.set('reminders', 409)
      api.codes.set('reminders', code)
      api.state = receivedOtherPending({ state: 'announced', announced_at: '2026-12-02T07:00:00Z', announced_source: 'declared' })
      await user.click(button('Lui rappeler')!)
      await waitFor(() => expect(bubbleText()).toBe('691 € bien reçus. Léa a annoncé le sien : je regarde ce soir s’il est arrivé.'))
      expect(button('Lui rappeler')).toBeNull()
      expect(writeLine()).toBe('')
    },
  )

  it('un rappel sans réponse : la relecture le trouve noté si le budget dit le rappel du jour', async () => {
    const { api, user } = await opens(receivedOtherPending())
    api.status.set('reminders', 'down')
    api.state = receivedOtherPending({ reminded_today: true })
    await user.click(button('Lui rappeler')!)
    await waitFor(() => expect(bubbleText()).toBe('Rappel parti. Sur son téléphone, sans aucun montant.'), { timeout: 5000 })
    expect(writeLine()).toBe('')
    const write = { kind: 'remind', transferId: HERS, key: nouvelleCle() } as const
    expect(holds(receivedOtherPending(), write)).toBe(false)
    expect(holds(receivedOtherPending({ reminded_today: true }), write)).toBe(true)
  })

  it('aucun « Lui rappeler » tant que Léa n’a pas dit « D’accord » : sa ligne dit « À confirmer »', async () => {
    await opens(receivedOtherPending({ state: 'to_confirm' }))
    expect(rowTexts()[1]).toBe('LLéa372 €À confirmer')
    expect(button('Lui rappeler')).toBeNull()
  })

  it('« Le mois est payé ! » : la somme reçue, que l’API donne, et « Pour tout décembre »', async () => {
    const base = budgetState()
    await opens(
      due({ state: 'received', received: euros(69_100), received_on: '2026-12-02' }, { state: 'received', received: euros(37_200), received_on: '2026-12-03' }, {
        today: '2026-12-03',
        bubble: bubble({ situation: 'all_sorted' }),
        month_paid: true,
        to_finish: { ...base.to_finish!, mode: 'whole_month', note: 'both_received_covered', amount: euros(106_300), per_day: null, balance: null },
      }),
    )
    expect(bubbleText()).toBe('Le mois est payé ! 1 063 € sur le compte, à vous deux.')
    expect(rowTexts()).toEqual(['STon virement691 €Reçu le 2', 'LLéa372 €Reçu le 3'])
  })

  describe('l’écran de Léa', () => {
    beforeEach(() => serveur.use(http.get(`${API}/me`, () => HttpResponse.json(LEA))))
    const herView = (overrides: Partial<BudgetState> = {}, mine: Partial<BudgetTransfer> = {}, his: Partial<BudgetTransfer> = {}) =>
      budgetState({
        today: '2026-12-03',
        month: '2026-12',
        partner: { joined: true, first_name: 'Sam' },
        my_share: { state: 'accepted', amount: euros(37_200) },
        bubble: bubble({ situation: 'transfer_due', amount: euros(37_200), month: '2026-12', since: 'month_start', other_already_paid: true }),
        transfers: [
          transfer({ id: HERS, month: '2026-12', person: { first_name: 'Léa', is_me: true, color_slot: 2 }, amount: euros(37_200), state: 'to_pay', received: euros(0), received_on: null, ...mine }),
          transfer({ month: '2026-12', person: { first_name: 'Sam', is_me: false, color_slot: 1 }, received_on: '2026-12-02', ...his }),
        ],
        month_paid: false,
        ...overrides,
      })

    it('« Bonjour Léa ! À toi : 372 € à verser. » et « C’est fait » sur SON virement', async () => {
      const { api, user } = await opens(herView())
      expect(bubbleText()).toBe('Bonjour Léa ! À toi : 372 € à verser.')
      expect(rowTexts()).toEqual(['LTon virement372 €À verser', 'SSam691 €Reçu le 2'])
      await user.click(button('C’est fait')!)
      await waitFor(() => expect(api.sent).toHaveLength(1))
      expect(api.sent[0]!.path).toBe(`/budget/transfers/${HERS}/declarations`)
    })

    it('avant son accord : « Sam a posé le budget. », « D’accord », sa ligne « À confirmer », aucun bouton de virement', async () => {
      const toConfirm = herView({ my_share: { state: 'to_confirm', amount: euros(37_200) }, bubble: bubble({ situation: 'share_to_confirm' }) }, { state: 'to_confirm' })
      const { api, user, container } = await opens(toConfirm)
      api.after.set('acceptances', herView({ bubble: bubble({ situation: 'all_sorted' }) }, { state: 'waiting_for_partner' }))
      expect(bubbleText()).toBe('Sam a posé le budget. Ta part : 372 € par mois. D’accord ?')
      expect(rowTexts()[0]).toBe('LTon virement372 €À confirmer')
      expect(button('C’est fait')).toBeNull()
      expect(button('Lui rappeler')).toBeNull()
      expect(await verifieAxe(container)).toEqual([])
      await user.click(button('D’accord')!)
      await waitFor(() => expect(bubbleText()).not.toContain('a posé le budget'))
      expect(api.sent).toEqual([{ path: '/budget/acceptances', key: expect.stringMatching(KEY), body: { plan_version: 7 } }])
      await waitFor(() => expect(document.activeElement).toBe(bubbleRegion()))
    })

    it('« Voir le détail » mène aux réglages du budget (ses revenus à corriger, les charges à deux, la règle), puis part avec l’accord', async () => {
      const toConfirm = herView({ my_share: { state: 'to_confirm', amount: euros(37_200) }, bubble: bubble({ situation: 'share_to_confirm' }) }, { state: 'to_confirm' })
      const { api, user } = await opens(toConfirm)
      api.after.set('acceptances', herView({ bubble: bubble({ situation: 'all_sorted' }) }, { state: 'waiting_for_partner' }))
      expect(screen.getByRole('link', { name: 'Voir le détail' }).getAttribute('href')).toBe('/budget/reglages')
      await user.click(button('D’accord')!)
      await waitFor(() => expect(screen.queryByRole('link', { name: 'Voir le détail' })).toBeNull())
    })

    it('« Réessayer » après un refus rejoue la même clé avec la même version, même si le budget a changé depuis', async () => {
      const toConfirm = herView({ my_share: { state: 'to_confirm', amount: euros(37_200) }, bubble: bubble({ situation: 'share_to_confirm' }) }, { state: 'to_confirm' })
      const { api, user } = await opens(toConfirm)
      api.status.set('acceptances', 409)
      await user.click(button('D’accord')!)
      await waitFor(() => expect(writeLine()).toBe('Pas noté.Réessayer'))
      api.planVersion = 8
      await user.click(button('Réessayer')!)
      await waitFor(() => expect(api.sent).toHaveLength(2))
      expect(api.sent[1]).toEqual(api.sent[0])
      expect(api.sent[1]!.body).toEqual({ plan_version: 7 })
    })

    it('le budget a changé depuis sa lecture (`409 plan_perime`) : il est relu, et « D’accord » repart avec la version d’aujourd’hui et une clé neuve', async () => {
      const toConfirm = (cents: number) => herView({ my_share: { state: 'to_confirm', amount: euros(cents) }, bubble: bubble({ situation: 'share_to_confirm' }) }, { state: 'to_confirm', amount: euros(cents) })
      const { api, user } = await opens(toConfirm(37_200))
      api.status.set('acceptances', 409)
      api.codes.set('acceptances', 'plan_perime')
      api.state = toConfirm(40_000)
      await user.click(button('D’accord')!)
      await waitFor(() => expect(api.sent).toHaveLength(1))
      api.planVersion = 8
      await waitFor(() => expect(bubbleText()).toBe('Sam a posé le budget. Ta part : 400 € par mois. D’accord ?'))
      expect(writeLine()).toBe('Le budget a changé entre-temps : le voici à jour.')
      expect(button('Réessayer')).toBeNull()

      api.status.delete('acceptances')
      api.after.set('acceptances', herView({ bubble: bubble({ situation: 'all_sorted' }) }, { state: 'waiting_for_partner' }))
      await user.click(button('D’accord')!)
      await waitFor(() => expect(bubbleText()).not.toContain('a posé le budget'))
      expect(api.sent.map(({ body }) => body)).toEqual([{ plan_version: 7 }, { plan_version: 8 }])
      expect(api.sent[1]!.key).not.toBe(api.sent[0]!.key)
      expect(writeLine()).toBe('')
    })

    it('Sam propose un changement entre-temps (`409 proposition_en_cours`) : le budget relu le montre, sans « Réessayer » qui serait refusé encore', async () => {
      serveur.use(
        http.get(`${API}/budget/proposals/current`, () =>
          HttpResponse.json({ proposal: proposal({ id: PROPOSAL, i_am_author: false, author_seat_id: SAM_SEAT, author_name: 'Sam' }), last_answered: null }),
        ),
      )
      const toConfirm = herView({ my_share: { state: 'to_confirm', amount: euros(37_200) }, bubble: bubble({ situation: 'share_to_confirm' }) }, { state: 'to_confirm' })
      const { api, user } = await opens(toConfirm)
      api.status.set('acceptances', 409)
      api.codes.set('acceptances', 'proposition_en_cours')
      api.state = {
        ...toConfirm,
        bubble: bubble({ situation: 'plan_change_to_answer' }),
        pending_for_me: { proposal: { id: PROPOSAL, kind: 'plan', author: { first_name: 'Sam', is_me: false }, created_at: '2026-12-01T08:00:00Z' }, advances_to_confirm: [] },
      }
      await user.click(button('D’accord')!)
      await waitFor(() => expect(bubbleText()).toContain('Sam propose un changement.'))
      expect(writeLine()).toBe('Un changement attend d’abord une réponse.')
      expect(button('Réessayer')).toBeNull()
      expect(button('Non')).not.toBeNull()
      await waitFor(() => expect(document.activeElement).toBe(bubbleRegion()))
    })
  })

  describe('une proposition reçue', () => {
    const proposed = () =>
      due({}, {}, {
        bubble: bubble({ situation: 'plan_change_to_answer' }),
        pending_for_me: { proposal: { id: PROPOSAL, kind: 'plan', author: { first_name: 'Léa', is_me: false }, created_at: '2026-12-01T08:00:00Z' }, advances_to_confirm: [] },
      })
    // Ce qu'elle change, que la bulle dit avant « D'accord » : mon revenu, et les virements qu'il donnerait.
    beforeEach(() =>
      serveur.use(
        http.get(`${API}/budget/proposals/current`, () =>
          HttpResponse.json({ proposal: proposal({ id: PROPOSAL, i_am_author: false, author_seat_id: LEA_SEAT, author_name: 'Léa' }), last_answered: null }),
        ),
      ),
    )

    it('« Non » : la réponse part, la bulle change, et aucun virement ne bouge', async () => {
      const { api, user } = await opens(proposed())
      api.after.set('answers', due())
      await waitFor(() => expect(bubbleText()).toBe('Léa propose un changement. Ton revenu : 2 800 € au lieu de 2 600 €. À partir de décembre : toi 714 €, Léa 357 €. D’accord ?'))
      const before = rowTexts()
      await user.click(button('Non')!)
      await waitFor(() => expect(bubbleText()).toBe('Nouveau mois : verse 691 € sur le compte joint.'))
      expect(api.sent).toEqual([{ path: `/budget/proposals/${PROPOSAL}/answers`, key: expect.stringMatching(KEY), body: { answer: 'refuse' } }])
      expect(rowTexts()).toEqual(before)
      await waitFor(() => expect(document.activeElement).toBe(bubbleRegion()))
    })

    // `custom_bps` est la part de la première place du budget (`/budget/setup`), Sam ici.
    it('des parts « Autre » changées : la bulle dit la part de chacun, la mienne d’abord', async () => {
      const share = { type: 'share_rule' as const, before: { rule: 'custom', custom_bps: 6_300 }, after: { rule: 'custom', custom_bps: 6_500 } }
      serveur.use(
        http.get(`${API}/budget/proposals/current`, () =>
          HttpResponse.json({ proposal: proposal({ id: PROPOSAL, i_am_author: false, author_seat_id: LEA_SEAT, author_name: 'Léa', changes: [share] }), last_answered: null }),
        ),
      )
      await opens(proposed())
      await waitFor(() => expect(bubbleText()).toContain('Partage : toi 65 %, Léa 35 % au lieu de toi 63 %, Léa 37 %.'))
    })

    it('« D’accord » : la réponse part', async () => {
      const { api, user } = await opens(proposed())
      api.after.set('answers', due())
      await user.click(await screen.findByRole('button', { name: 'D’accord' }))
      await waitFor(() => expect(api.sent).toHaveLength(1))
      expect(api.sent[0]!.body).toEqual({ answer: 'accept' })
    })
  })

  describe('deux virements du même montant, un seul arrivé', () => {
    const same = (mine: Partial<BudgetTransfer>, hers: Partial<BudgetTransfer>) =>
      due({ amount: euros(53_200), ...mine }, { amount: euros(53_200), ...hers }, { today: '2026-12-02', bubble: bubble({ situation: 'all_sorted' }) })
    const credit = (my_answer: 'mine' | 'not_mine' | null = null, operation_id = CREDIT) => ({ operation_id, date: '2026-12-02', my_answer })
    const tied = (mine = [credit()]) => same({ state: 'tied', tied_credits: mine }, { state: 'tied', tied_credits: [credit()] })
    const question = () => screen.queryByRole('group', { name: /C’est le tien/ })

    it('annoncé par un seul : l’API l’attribue, aucune question', async () => {
      await opens(same({ state: 'received', received: euros(53_200), received_on: '2026-12-02' }, { state: 'to_pay' }))
      expect(rowTexts()).toEqual(['STon virement532 €Reçu le 2', 'LLéa532 €À verser'])
      expect(screen.queryByText(/C’est le tien/)).toBeNull()
    })

    it('annoncé par les deux : « 1 virement reçu, à départager » et « C’est le tien ? » ; « le mien » donne sa place au crédit : attribué', async () => {
      const { api, user, container } = await opens(tied())
      api.after.set('transfer-attributions', same({ state: 'received', received: euros(53_200), received_on: '2026-12-02' }, { state: 'to_pay' }))
      expect(rowTexts()).toEqual(['STon virement532 €1 virement reçu, à départager', 'LLéa532 €1 virement reçu, à départager'])
      const asked = screen.getByRole('group', { name: /Un virement de 532\s€ est arrivé\. C’est le tien\s\?/ })
      expect(await verifieAxe(container)).toEqual([])
      await user.click(within(asked).getByRole('button', { name: 'Oui, c’est le mien' }))
      await waitFor(() => expect(rowTexts()[0]).toBe('STon virement532 €Reçu le 2'))
      expect(api.sent).toEqual([{ path: `/budget/operations/${CREDIT}/transfer-attributions`, key: expect.stringMatching(KEY), body: { seat_id: SAM_SEAT } }])
      expect(question()).toBeNull()
      await waitFor(() => expect(document.activeElement).toBe(rows()[0]))
    })

    it('« Non » : aucune place ; l’autre n’a pas répondu, le budget relu garde la réponse et la question ne revient pas', async () => {
      const { api, user } = await opens(tied())
      api.after.set('transfer-attributions', tied([credit('not_mine')]))
      await user.click(within(question()!).getByRole('button', { name: 'Non' }))
      await waitFor(() => expect(question()).toBeNull())
      expect(api.sent[0]!.body).toEqual({ seat_id: null })
      expect(rowTexts()).toEqual(['STon virement532 €1 virement reçu, à départager', 'LLéa532 €1 virement reçu, à départager'])
    })

    it('le mien reçu en partie : la question dit le crédit, ce qui me restait à verser, pas mon virement entier', async () => {
      // L'API ne lie le crédit qu'aux virements dont le reste dû est son montant : ici 1 343 € − 433 € reçus.
      await opens(
        due(
          { amount: euros(134_300), received: euros(43_300), state: 'tied', tied_credits: [credit()] },
          { amount: euros(91_000), state: 'tied', tied_credits: [credit()] },
          { today: '2026-12-02', bubble: bubble({ situation: 'all_sorted' }) },
        ),
      )
      expect(screen.getByRole('group', { name: /^Un virement de 910\s€ est arrivé\. C’est le tien\s\?$/ })).toBeInTheDocument()
    })

    it('déjà répondu (sur un autre appareil, avant de recharger) : le budget le dit, la question ne se pose plus', async () => {
      await opens(tied([credit('mine')]))
      expect(rowTexts()[0]).toBe('STon virement532 €1 virement reçu, à départager')
      expect(question()).toBeNull()
    })

    it('deux crédits à départager : la question porte sur le premier sans réponse', async () => {
      const { api, user } = await opens(tied([credit('mine'), credit(null, LATER_CREDIT)]))
      await user.click(within(question()!).getByRole('button', { name: 'Oui, c’est le mien' }))
      await waitFor(() => expect(api.sent).toHaveLength(1))
      expect(api.sent[0]!.path).toBe(`/budget/operations/${LATER_CREDIT}/transfer-attributions`)
    })

    it('la relecture après une panne : la réponse n’est notée que si le budget la porte', () => {
      const write = { kind: 'claim' as const, transferId: MINE, operationId: CREDIT, seatId: SAM_SEAT, key: nouvelleCle() }
      expect(holds(budgetState({ transfers: [], next_transfers: [] }), write)).toBe(false)
      expect(holds(tied(), write)).toBe(false)
      expect(holds(tied([credit('not_mine')]), write)).toBe(false)
      expect(holds(tied([credit('mine')]), write)).toBe(true)
      expect(holds(tied([credit('not_mine')]), { ...write, seatId: null })).toBe(true)
      expect(holds(same({ state: 'received' }, {}), write)).toBe(true)
    })
  })

  describe('le calendrier : les dates viennent de l’API, jamais de l’appareil', () => {
    const prepared = (today: string, month: string) => {
      const base = budgetState()
      return budgetState({
        today,
        transfers_focus: 'next',
        bubble: bubble({ situation: 'transfer_due', amount: euros(69_100), month, since: 'prepared' }),
        next_transfers: base.next_transfers.map((next, index) => ({ ...next, id: index === 0 ? MINE : HERS, version: 1, month, forecast: false, calendar: 'prepared' as const })),
      })
    }

    it('le 29 : le virement de décembre, à verser, avec « C’est fait » ; l’horloge de l’appareil n’y change rien', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-20T10:00:00Z') })
      const { api, user } = await opens(prepared('2026-11-29', '2026-12'))
      expect(bubbleText()).toBe('Décembre se prépare : ton virement est prêt, 691 € à verser sur le compte joint avant le 1er.')
      expect(rowTexts()).toEqual(['STon virement de décembre691 €À verser', 'LLéa, décembre372 €À verser'])
      await user.click(button('C’est fait')!)
      await waitFor(() => expect(api.sent).toHaveLength(1))
      expect(api.sent[0]!.path).toBe(`/budget/transfers/${MINE}/declarations`)
    })

    it('le 28 février d’une année sans 29 : le virement de mars, avec son mois', async () => {
      await opens({ ...prepared('2027-02-28', '2027-03'), month: '2027-02' })
      expect(rowTexts()).toEqual(['STon virement de mars691 €À verser', 'LLéa, mars372 €À verser'])
      expect(button('C’est fait')).not.toBeNull()
    })

    it('le 28 : le virement affiché est « prévu », sans « C’est fait »', async () => {
      await opens(budgetState({ today: '2026-11-28', transfers_focus: 'next' }))
      expect(rowTexts()).toEqual(['STon virement de décembre, prévu691 €À verser', 'LLéa, décembre, prévu372 €À verser'])
      expect(button('C’est fait')).toBeNull()
    })

    it('reçu le 30 : « Reçu le 30 » ; le 1er, la variante de début de mois dit « Pour tout décembre » si les deux le sont', async () => {
      const base = budgetState()
      await opens(
        budgetState({
          today: '2026-12-01',
          month: '2026-12',
          transfers: [transfer({ month: '2026-12', received_on: '2026-11-30' }), transfer({ id: HERS, month: '2026-12', person: { first_name: 'Léa', is_me: false, color_slot: 2 }, amount: euros(37_200), received: euros(37_200), received_on: '2026-11-30' })],
          to_finish: { ...base.to_finish!, mode: 'whole_month', note: 'both_received_covered', amount: euros(106_300), per_day: null, balance: null },
          bubble: bubble({ situation: 'all_sorted' }),
        }),
      )
      expect(rowTexts()).toEqual(['STon virement691 €Reçu le 30', 'LLéa372 €Reçu le 30'])
      expect(screen.getByRole('heading', { name: /Pour tout décembre/ })).toBeTruthy()
    })

    it('le bloc « Sur le compte joint » et ses quatre lignes', async () => {
      const base = budgetState()
      // Les deux reçus, le titre devient « Pour tout décembre » (spec § 6).
      const notes = [
        ['on_account', 'awaiting_both_transfers', /Sur le compte joint/, 'Il attend vos deux virements de décembre.'],
        ['on_account', 'missing_other_transfer', /Sur le compte joint/, 'Il manque le virement de Léa.'],
        ['on_account', 'other_paid_missing_mine', /Sur le compte joint/, 'Léa a versé sa part. Il manque la tienne.'],
        ['whole_month', 'both_received_covered', /Pour tout décembre/, 'Vos 3 charges sont couvertes.'],
      ] as const
      for (const [mode, note, heading, line] of notes) {
        const { unmount } = await opens(due({}, {}, { to_finish: { ...base.to_finish!, mode, note, amount: euros(37_200), per_day: null, balance: null } }))
        expect(screen.getByRole('heading', { name: heading })).toBeTruthy()
        expect(screen.getByText(line)).toBeTruthy()
        unmount()
      }
    })

    it('la variante de début de mois disparaît le 6, et sans banque : l’API rend « Pour finir »', async () => {
      await opens(due({ state: 'received', received: euros(69_100), received_on: '2026-12-02' }, {}, { today: '2026-12-06', bubble: bubble({ situation: 'all_sorted' }) }))
      expect(screen.getByRole('heading', { name: /Pour finir décembre/ })).toBeTruthy()
      expect(screen.queryByRole('heading', { name: /Sur le compte joint|Pour tout/ })).toBeNull()
    })

    it('à partir du 6, la dernière phrase de « Pour finir » dit le virement qui manque encore (§ 6)', async () => {
      const base = budgetState()
      const notes = [
        ['missing_other_transfer', 'Il manque le virement de Léa.'],
        ['other_paid_missing_mine', 'Léa a versé sa part. Il manque la tienne.'],
        ['awaiting_both_transfers', 'Il manque vos deux virements de décembre.'],
      ] as const
      for (const [note, line] of notes) {
        const { unmount } = await opens(due({}, {}, { today: '2026-12-06', to_finish: { ...base.to_finish!, note } }))
        expect(screen.getByRole('heading', { name: /Pour finir décembre/ })).toBeTruthy()
        const details = screen.getByText((_, element) => element?.tagName === 'P' && element.textContent!.startsWith('Soit '))
        expect(details.textContent).toMatch(new RegExp(`\\. ${line}$`))
        unmount()
      }
    })
  })

  describe('les trois cas d’une écriture', () => {
    it('hors ligne : « En attente. », puis « C’est fait » part seul, une fois, au retour du réseau', async () => {
      const { api, user } = await opens(due())
      api.after.set('declarations', announced())
      onlineManager.setOnline(false)
      await user.click(button('C’est fait')!)
      await waitFor(() => expect(writeLine()).toBe('En attente.'))
      expect(api.sent).toEqual([])
      onlineManager.setOnline(true)
      await waitFor(() => expect(bubbleText()).toBe('Merci ! Je regarde ce soir s’il est arrivé.'))
      expect(api.sent).toHaveLength(1)
      expect(writeLine()).toBe('')
    })

    it('sans réponse : « Je vérifie… » relit le budget ; c’est noté', async () => {
      const { api, user } = await opens(due())
      api.status.set('declarations', 'down')
      let answer: () => void = () => undefined
      const answered = new Promise<void>((resolve) => (answer = resolve))
      await user.click(button('C’est fait')!)
      serveur.use(
        http.get(`${API}/me/budget`, async () => {
          await answered
          return HttpResponse.json(announced())
        }),
      )
      await waitFor(() => expect(writeLine()).toBe('Je vérifie…Vérifier'), { timeout: 5000 })
      expect(button('Vérifier')).toHaveAttribute('aria-busy', 'true')
      expect(api.sent).toHaveLength(3)
      expect(new Set(api.sent.map((sent) => sent.key)).size).toBe(1)
      answer()
      await waitFor(() => expect(bubbleText()).toBe('Merci ! Je regarde ce soir s’il est arrivé.'))
      expect(writeLine()).toBe('')
    })

    it('sans réponse, pas noté : « Pas sûr que ce soit noté. » et « Réessayer » rejoue la même clé', async () => {
      const { api, user } = await opens(due())
      api.status.set('declarations', 'down')
      api.after.set('declarations', announced())
      await user.click(button('C’est fait')!)
      await waitFor(() => expect(writeLine()).toBe('Pas sûr que ce soit noté.Réessayer'), { timeout: 5000 })
      api.status.delete('declarations')
      await user.click(button('Réessayer')!)
      await waitFor(() => expect(bubbleText()).toBe('Merci ! Je regarde ce soir s’il est arrivé.'))
      expect(api.sent).toHaveLength(4)
      expect(new Set(api.sent.map((sent) => sent.key)).size).toBe(1)
    })

    it('sans réponse et la relecture échoue : « Vérifier » relit sans rien écrire', async () => {
      const { api, user } = await opens(due())
      api.status.set('declarations', 'down')
      await user.click(button('C’est fait')!)
      serveur.use(http.get(`${API}/me/budget`, () => HttpResponse.error()))
      await waitFor(() => expect(writeLine()).toBe('Pas sûr que ce soit noté.Vérifier'), { timeout: 5000 })
      expect(bubbleText()).toBe('Nouveau mois : verse 691 € sur le compte joint.')
      serveur.use(http.get(`${API}/me/budget`, () => HttpResponse.json(announced())))
      await user.click(button('Vérifier')!)
      await waitFor(() => expect(bubbleText()).toBe('Merci ! Je regarde ce soir s’il est arrivé.'))
      expect(api.sent).toHaveLength(3)
      expect(writeLine()).toBe('')
    })

    it('sans réponse et la relecture échoue, puis ne trouve rien : « Réessayer » prend la place de « Vérifier », sous le focus', async () => {
      const { api, user } = await opens(due())
      api.status.set('declarations', 'down')
      const reading = { down: true }
      serveur.use(http.get(`${API}/me/budget`, () => (reading.down ? HttpResponse.error() : undefined)))
      await user.click(button('C’est fait')!)
      await waitFor(() => expect(writeLine()).toBe('Pas sûr que ce soit noté.Vérifier'), { timeout: 5000 })
      reading.down = false
      await user.click(button('Vérifier')!)
      await waitFor(() => expect(writeLine()).toBe('Pas sûr que ce soit noté.Réessayer'))
      expect(button('Réessayer')).toHaveFocus()
      expect(api.sent).toHaveLength(3)
    })

    it('refusé par l’API (`409`) : « Pas noté. », le budget est relu, et « Réessayer » rejoue la même clé', async () => {
      const { api, user } = await opens(due())
      api.status.set('declarations', 409)
      api.after.set('declarations', announced())
      const readsBefore = api.reads
      await user.click(button('C’est fait')!)
      await waitFor(() => expect(writeLine()).toBe('Pas noté.Réessayer'))
      await waitFor(() => expect(api.reads).toBeGreaterThan(readsBefore))
      api.status.delete('declarations')
      await user.click(button('Réessayer')!)
      await waitFor(() => expect(bubbleText()).toBe('Merci ! Je regarde ce soir s’il est arrivé.'))
      expect(api.sent).toHaveLength(2)
      expect(api.sent[1]!.key).toBe(api.sent[0]!.key)
    })

    it('le virement a changé depuis sa lecture (`409 virement_perime`) : le budget est relu, et « C’est fait » repart avec la version à jour et une clé neuve', async () => {
      const { api, user } = await opens(due())
      api.status.set('declarations', 409)
      api.codes.set('declarations', 'virement_perime')
      api.after.set('declarations', announced())
      api.state = due({ version: 2, amount: euros(70_000) }, {}, { bubble: bubble({ situation: 'transfer_due', amount: euros(70_000), month: '2026-12', since: 'month_start' }) })
      await user.click(button('C’est fait')!)
      await waitFor(() => expect(bubbleText()).toBe('Nouveau mois : verse 700 € sur le compte joint.'))
      expect(writeLine()).toBe('Ton virement a changé entre-temps : le voici à jour.')
      expect(button('Réessayer')).toBeNull()

      api.status.delete('declarations')
      await user.click(button('C’est fait')!)
      await waitFor(() => expect(bubbleText()).toBe('Merci ! Je regarde ce soir s’il est arrivé.'))
      expect(api.sent.map(({ body }) => body)).toEqual([{ transfer_version: 1 }, { transfer_version: 2 }])
      expect(api.sent[1]!.key).not.toBe(api.sent[0]!.key)
      expect(writeLine()).toBe('')
    })
  })
})

describe('les virements d’un mois passé jamais versés (§ 4, « En retard »)', () => {
  const MY_LATE = '00000000-0000-4000-8000-0000000000a3'
  const HER_LATE = '00000000-0000-4000-8000-0000000000a4'
  const lateOf = (id: string, overrides: Partial<BudgetTransfer>) =>
    transfer({ id, month: '2026-11', state: 'late', received: euros(0), received_on: null, ...overrides })
  const partner = { person: { first_name: 'Léa', is_me: false, color_slot: 2 }, seat_id: LEA_SEAT }
  const late = [
    lateOf(MY_LATE, { amount: euros(68_850) }),
    lateOf(HER_LATE, { ...partner, amount: euros(37_200) }),
  ]
  const lateBubble = bubble({ situation: 'transfer_due', amount: euros(68_850), month: '2026-11', since: 'month_start', late: true })

  it('restent dus : leurs lignes disent « En retard », la bulle nomme le mois, et « C’est fait » déclare celui de novembre', async () => {
    const { api, user, container } = await opens(due({}, {}, { late_transfers: late, bubble: lateBubble }))
    expect(bubbleText()).toBe('Ton virement de novembre est en retard : verse 688,50 € sur le compte joint.')
    expect(rowTexts()).toEqual([
      'STon virement de novembre688,50 €En retard',
      'LLéa, novembre372 €En retard',
      'STon virement691 €À verser',
      'LLéa372 €À verser',
    ])
    await verifieAxe(container)
    await user.click(button('C’est fait')!)
    await waitFor(() => expect(api.sent.map(({ path }) => path)).toEqual([`/budget/transfers/${MY_LATE}/declarations`]))
  })

  it('plusieurs mois en retard : une rangée par mois, le plus ancien d’abord', async () => {
    const october = [
      lateOf('00000000-0000-4000-8000-0000000000a5', { month: '2026-10', amount: euros(66_000) }),
      lateOf('00000000-0000-4000-8000-0000000000a6', { month: '2026-10', ...partner, amount: euros(36_000) }),
    ]
    await opens(due({}, {}, { late_transfers: [...october, ...late], bubble: lateBubble }))
    const months = within(screen.getByRole('region', { name: 'Les virements' }))
      .getAllByRole('list')
      .map((list) => within(list).getAllByRole('listitem').map((row) => plain(row.textContent)))
    expect(months).toEqual([
      ['STon virement d’octobre660 €En retard', 'LLéa, octobre360 €En retard'],
      ['STon virement de novembre688,50 €En retard', 'LLéa, novembre372 €En retard'],
      ['STon virement691 €À verser', 'LLéa372 €À verser'],
    ])
  })

  describe('dès le jour de préparation, ceux du mois qui finit', () => {
    // Le 29 novembre : décembre se prépare, et les virements de novembre ne sont pas arrivés.
    const preparing = (mine: Partial<BudgetTransfer>, hers: Partial<BudgetTransfer>, overrides: Partial<BudgetState> = {}) => {
      const base = budgetState()
      return budgetState({
        today: '2026-11-29',
        transfers_focus: 'next',
        bubble: lateBubble,
        transfers: [lateOf(MY_LATE, { amount: euros(69_100), ...mine }), lateOf(HER_LATE, { ...partner, amount: euros(37_200), ...hers })],
        next_transfers: base.next_transfers.map((next, index) => ({ ...next, id: index === 0 ? MINE : HERS, version: 1, forecast: false, calendar: 'prepared' as const })),
        ...overrides,
      })
    }

    it('restent dus au-dessus de ceux du mois suivant, et chaque ligne dit son mois', async () => {
      await opens(preparing({}, {}))
      expect(rowTexts()).toEqual([
        'STon virement de novembre691 €En retard',
        'LLéa, novembre372 €En retard',
        'STon virement de décembre691 €À verser',
        'LLéa, décembre372 €À verser',
      ])
    })

    it('la bulle nomme le mois en retard, pas un « Nouveau mois », et « C’est fait » déclare celui de novembre', async () => {
      const { api, user } = await opens(preparing({}, {}, { bubble: { ...lateBubble, amount: euros(69_100) } }))
      expect(bubbleText()).toBe('Ton virement de novembre est en retard : verse 691 € sur le compte joint.')
      await user.click(button('C’est fait')!)
      await waitFor(() => expect(api.sent.map(({ path }) => path)).toEqual([`/budget/transfers/${MY_LATE}/declarations`]))
    })

    it('reçu en partie, ou annoncé avec la banque, il reste aussi', async () => {
      await opens(
        preparing(
          { state: 'partly_received', received: euros(65_000) },
          { state: 'announced', announced_at: '2026-11-28T09:00:00Z', announced_source: 'declared' },
        ),
      )
      expect(rowTexts()).toEqual([
        'STon virement de novembre691 €Reçu 650 € sur 691 €',
        'LLéa, novembre372 €Annoncé',
        'STon virement de décembre691 €À verser',
        'LLéa, décembre372 €À verser',
      ])
    })

    it('reçus, ou annoncés sans banque (l’annonce tient lieu de reçu) : seuls ceux du mois suivant', async () => {
      const received = { state: 'received', received: euros(69_100), received_on: '2026-11-02' } as const
      const announcedWithoutBank = { state: 'announced', announced_at: '2026-11-28T09:00:00Z', announced_source: 'declared' } as const
      await opens(preparing(received, announcedWithoutBank, { bank: { ...budgetState().bank, state: 'none' } }))
      expect(rowTexts()).toEqual(['STon virement de décembre691 €À verser', 'LLéa, décembre372 €À verser'])
    })
  })
})
