import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { BudgetState } from '../api/ressources/budget'
import { verifieAxe } from '../test/axe'
import { budgetState } from '../test/budget'
import { API, fakeCooking, session, sessionId } from '../test/cooking'
import { fakeCost, purchase } from '../test/cost'
import { CostQuestions } from './CostQuestions'

// « C'était ces courses ? » (spec du monde Cuisiner, § 13) : seule l'API est simulée. Le jour de l'API est un vendredi, le 13.
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

/** La clé d'idempotence telle qu'elle part : un UUID v4 entre guillemets. */
const KEY = /^"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"$/
const SUNDAY = sessionId(1)
const TONIGHT = sessionId(2)
const MENU = sessionId(3)
const HARBOUR = purchase(1, 6180, '2026-11-12')
const MARKET = purchase(2, 1200, '2026-11-10')
const BAKERY = purchase(3, 2340, '2026-11-13')
const CORNER = purchase(4, 800, '2026-11-05')

function show({ budget = budgetState() }: { budget?: BudgetState } = {}) {
  fakeCooking(server, [
    session(1, { state: 'shopping', day: '2026-11-15' }),
    session(2, { state: 'ready', day: null, created_on: '2026-11-13' }),
    session(3, { state: 'menu' }),
  ])
  const budgetReads = { count: 0 }
  server.use(
    http.get(`${API}/me/budget`, () => {
      budgetReads.count += 1
      return HttpResponse.json(budget)
    }),
  )
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const shown = render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <CostQuestions />
      </QueryClientProvider>
    </StrictMode>,
  )
  return { user: userEvent.setup(), budgetReads, ...shown }
}

const questions = () => screen.findByRole('list', { name: 'Les achats de la banque' })
const question = async (amount: string) =>
  within(await questions())
    .getByText(amount, { exact: false })
    .closest('li') as HTMLElement
const ANSWER = /de courses par part\./

describe('« C’était ces courses ? »', () => {
  it('demande pour chaque achat proposé, une fois, trois au plus et les plus récents d’abord, sans lire les sessions au menu', async () => {
    const cost = fakeCost(server, { candidates: { [SUNDAY]: [HARBOUR, MARKET], [TONIGHT]: [BAKERY, HARBOUR, CORNER] } })
    show()

    const items = within(await questions()).getAllByRole('listitem')
    expect(items.map((item) => item.querySelector('p')?.textContent?.replace(/\s/g, ' '))).toEqual([
      '23,40 € aujourd’hui : c’était ces courses ?',
      '61,80 € hier : c’était ces courses ?',
      '12 € mardi : c’était ces courses ?',
    ])
    expect(items[1]!.querySelector('strong')).toHaveTextContent('61,80 € hier :')
    expect(cost.reads).not.toContain(MENU)
  })

  it('« Oui » : les courses par part et le poste « Courses » du Budget, et l’achat ne revient pas', async () => {
    const cost = fakeCost(server, { candidates: { [SUNDAY]: [HARBOUR, MARKET] } })
    const { user } = show()

    await user.click(within(await question('61,80 €')).getByRole('button', { name: 'Oui' }))

    const answer = await screen.findByText(ANSWER)
    expect(answer.closest('p')).toHaveTextContent('6,18 € de courses par part. Courses : 325 € sur 500 ce mois-ci.')
    expect(answer.closest('p')).toHaveFocus()
    expect(cost.writes).toEqual([
      { method: 'POST', path: `cost-links/${SUNDAY}`, key: expect.stringMatching(KEY), body: { operation_id: HARBOUR.operation_id } },
    ])
    await waitFor(() => expect(cost.reads.filter((read) => read === SUNDAY)).toHaveLength(2))
    expect(within(await questions()).getAllByRole('listitem')).toHaveLength(2)
    expect(screen.getAllByText(/c’était ces courses/).map((asked) => asked.textContent?.replace(/\s/g, ' '))).toEqual([
      '12 € mardi : c’était ces courses ?',
    ])
  })

  it('« Environ » quand la liste portait autre chose que la session, et rien du Budget sans poste « Courses »', async () => {
    fakeCost(server, { candidates: { [SUNDAY]: [HARBOUR] }, costs: { [SUNDAY]: { cents_per_part: 618, approximate: true } } })
    const { user } = show({ budget: budgetState({ posts: [] }) })

    await user.click(within(await question('61,80 €')).getByRole('button', { name: 'Oui' }))

    expect((await screen.findByText(ANSWER)).closest('p')?.textContent?.replace(/\s/g, ' ')).toBe('Environ 6,18 € de courses par part.')
  })

  it('deux sessions ont couru ensemble : « Oui » demande laquelle, et l’achat va à celle choisie', async () => {
    const cost = fakeCost(server, {
      candidates: { [SUNDAY]: [HARBOUR], [TONIGHT]: [HARBOUR] },
      days: { [SUNDAY]: '2026-11-15', [TONIGHT]: '2026-11-13' },
    })
    const { user } = show()

    await user.click(within(await question('61,80 €')).getByRole('button', { name: 'Oui' }))

    const choice = await screen.findByRole('group', { name: 'C’était pour dimanche, ou pour aujourd’hui\u202f?' })
    expect(within(choice).getByRole('button', { name: 'Pour dimanche' })).toHaveFocus()
    await user.click(within(choice).getByRole('button', { name: 'Pour aujourd’hui' }))

    expect((await screen.findByText(ANSWER)).closest('p')).toHaveFocus()
    expect(cost.writes.map(({ path, body }) => ({ path, body }))).toEqual([
      { path: `cost-links/${SUNDAY}`, body: { operation_id: HARBOUR.operation_id } },
      { path: `cost-links/${SUNDAY}`, body: { operation_id: HARBOUR.operation_id, session_id: TONIGHT } },
    ])
    expect(cost.writes[0]!.key).not.toBe(cost.writes[1]!.key)
  })

  it('deux sessions le même jour : la question ne répète pas le jour, et les boutons se distinguent', async () => {
    fakeCost(server, {
      candidates: { [SUNDAY]: [HARBOUR], [TONIGHT]: [HARBOUR] },
      days: { [SUNDAY]: '2026-11-13', [TONIGHT]: '2026-11-13' },
    })
    const { user } = show()

    await user.click(within(await question('61,80 €')).getByRole('button', { name: 'Oui' }))

    const choice = await screen.findByRole('group', { name: 'C’était pour laquelle\u202f?' })
    expect(
      within(choice)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Pour aujourd’hui (1)', 'Pour aujourd’hui (2)'])
  })

  it('« Non » : l’achat sort de la question de chaque session qui le proposait, et ne revient pas', async () => {
    const cost = fakeCost(server, { candidates: { [SUNDAY]: [HARBOUR], [TONIGHT]: [HARBOUR, BAKERY] } })
    const { user } = show()

    await user.click(within(await question('61,80 €')).getByRole('button', { name: 'Non' }))

    expect(await screen.findByText('Noté : ce n’étaient pas ces courses.')).toHaveFocus()
    expect(cost.writes.map(({ path, body }) => ({ path, body }))).toEqual([
      { path: `refusals/${SUNDAY}`, body: { operation_id: HARBOUR.operation_id } },
      { path: `refusals/${TONIGHT}`, body: { operation_id: HARBOUR.operation_id } },
    ])
    expect(cost.writes.every(({ key }) => KEY.test(key ?? ''))).toBe(true)
    expect(cost.writes[0]!.key).not.toBe(cost.writes[1]!.key)
    await waitFor(() => expect(cost.reads.filter((read) => read === TONIGHT)).toHaveLength(2))
    expect(screen.getAllByText(/c’était ces courses/).map((asked) => asked.textContent?.replace(/\s/g, ' '))).toEqual([
      '23,40 € aujourd’hui : c’était ces courses ?',
    ])
  })

  it('l’autre téléphone a déjà répondu : la question le dit à la place de ses boutons', async () => {
    const cost = fakeCost(server, { candidates: { [SUNDAY]: [HARBOUR] } })
    const { user } = show()
    const asked = await question('61,80 €')

    cost.linkElsewhere(HARBOUR.operation_id, TONIGHT)
    await user.click(within(asked).getByRole('button', { name: 'Oui' }))

    expect(await screen.findByText('Ces courses sont déjà rattachées à une session.')).toHaveFocus()
    expect(within(asked).queryByRole('button')).toBeNull()
  })

  it('un « Oui » qui ne part pas le dit, et la question reste pour réessayer', async () => {
    const cost = fakeCost(server, { candidates: { [SUNDAY]: [HARBOUR] } })
    const { user } = show()
    const asked = await question('61,80 €')

    cost.failNext(500)
    await user.click(within(asked).getByRole('button', { name: 'Oui' }))

    await waitFor(() => expect(within(asked).getByRole('status')).toHaveTextContent('Ce n’est pas parti. Réessaie.'))
    await user.click(within(asked).getByRole('button', { name: 'Oui' }))
    expect(await screen.findByText(ANSWER)).toBeInTheDocument()
  })

  it('rien à demander tant que la banque ne propose rien, et le Budget n’est pas lu pour rien', async () => {
    const cost = fakeCost(server, { candidates: {} })
    const { budgetReads } = show()

    await waitFor(() => expect(cost.reads).toEqual(expect.arrayContaining([SUNDAY, TONIGHT])))
    expect(screen.queryByRole('list')).toBeNull()
    expect(budgetReads.count).toBe(0)
  })

  it('l’accessibilité des questions', async () => {
    fakeCost(server, { candidates: { [SUNDAY]: [HARBOUR, MARKET] } })
    const { container } = show()
    await questions()

    expect(await verifieAxe(container)).toEqual([])
  })
})
