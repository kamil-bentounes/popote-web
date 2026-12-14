import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AdvanceBlock, BlockResult, ExpenseBlock } from '../../api/ressources/budget-advances'
import { verifieAxe } from '../../test/axe'
import { euros } from '../../test/budget'
import { MotionProvider } from '../../ui/MotionProvider'
import { MoneyBlock } from './MoneyBlock'

// Le bloc d'une dépense en liquide ou d'une avance (§ 9), monté seul : la feuille de Popote qui le portera vient avec H5. Seul le
// réseau est simulé, par une fausse API qui note tout ce qu'on lui envoie.
const API = 'http://localhost:3000/api/v1'

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const problem = (status: number, code: string) =>
  HttpResponse.json(
    { type: `https://notre-popote.fr/problemes/${code}`, title: 'x', status, code },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  )

const market: ExpenseBlock = {
  genre: 'depense',
  id: 'b1',
  thread_id: 't1',
  version: 3,
  post: 'Courses',
  place: 'au marché',
  amount: euros(2_000),
  cash: true,
  payer: { first_name: 'Sam', is_me: true },
  incurred_on: '2026-11-13',
  owed: euros(2_000),
}

const charges = (overrides: Partial<AdvanceBlock> = {}): AdvanceBlock => ({
  genre: 'avance',
  id: 'b2',
  thread_id: 't1',
  version: 1,
  payer: { first_name: 'Sam', is_me: true },
  lines: [
    { label: 'Électricité', amount: euros(6_840) },
    { label: 'Internet', amount: euros(2_999) },
    { label: 'Assurance habitation', amount: euros(401) },
  ],
  owed: euros(10_240),
  deduct_month: '2026-12',
  transfer_before: euros(69_100),
  transfer_after: euros(58_860),
  carried: null,
  ...overrides,
})

const ADVANCE = { id: 'a1', version: 1 }
const notedExpense: BlockResult = {
  status: 'noted',
  advance: ADVANCE,
  post: { label: 'Courses', spent: euros(34_500), planned: euros(50_000) },
  owed: euros(2_000),
  deduct_month: '2026-12',
  transfer_after: euros(67_100),
  carried: null,
}
const notedCharges: BlockResult = {
  status: 'noted',
  advance: ADVANCE,
  post: null,
  owed: euros(10_240),
  deduct_month: '2026-12',
  transfer_after: euros(58_860),
  carried: null,
}

interface Sent {
  method: string
  path: string
  ifMatch: string | null
  key: string | null
  body: unknown
}

/** La fausse API : la validation d'un bloc rend `result` (ou ce que `answer` décide), la répétition d'une avance est notée. */
function fakeApi(result: BlockResult, answer?: (sent: Sent) => Response | undefined) {
  const sent: Sent[] = []
  const note = async (request: Request) => {
    const text = await request.clone().text()
    const one: Sent = {
      method: request.method,
      path: new URL(request.url).pathname.replace('/api/v1', ''),
      ifMatch: request.headers.get('If-Match'),
      key: request.headers.get('Idempotency-Key'),
      body: text === '' ? null : JSON.parse(text),
    }
    sent.push(one)
    return one
  }
  serveur.use(
    http.post(`${API}/threads/:thread/blocks/:block/validations`, async ({ request }) => {
      const one = await note(request)
      return answer?.(one) ?? HttpResponse.json({ result })
    }),
    http.patch(`${API}/budget/advances/:id`, async ({ request, params }) => {
      await note(request)
      return HttpResponse.json({ id: params.id, version: 2, recurring: true, state: 'confirmed' })
    }),
  )
  return sent
}

function mount(block: ExpenseBlock | AdvanceBlock) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  // Une lecture du budget déjà en cache : un bloc noté la marque à relire.
  queryClient.setQueryData(['budget', 'state'], { lu: true })
  const onModify = vi.fn<() => void>()
  const rendu = render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider>
          <MoneyBlock block={block} onModify={onModify} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  const reread = () => queryClient.getQueryState(['budget', 'state'])?.isInvalidated
  return { onModify, reread, user: userEvent.setup(), ...rendu }
}

// Les montants portent des espaces insécables : les attentes s'écrivent avec des espaces simples.
const plain = (text: string | null | undefined) =>
  (text ?? '')
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
const recap = () => plain(screen.getByRole('article').textContent)
const said = () => document.querySelector<HTMLElement>('output > .bulle')
const saidText = () => plain(said()?.textContent)
const writeLine = () => plain(document.querySelector('[data-write="b1"], [data-write="b2"]')?.textContent)

describe('le bloc d’une dépense en liquide ou d’une avance (§ 9)', () => {
  it('récapitule la dépense et ne note rien avant « Valider » ; « Modifier » rend la main sans rien envoyer (capture 36)', async () => {
    const sent = fakeApi(notedExpense)
    const { onModify, reread, user, container } = mount(market)
    expect(screen.getByRole('article', { name: 'Si j’ai bien compris :' })).toBeTruthy()
    expect(recap()).toBe('Si j’ai bien compris :Courses, au marché20 €En liquide, payé par toivendredi 13Le compte joint te doit20 €ValiderModifier')
    await user.click(screen.getByRole('button', { name: 'Modifier' }))
    expect(onModify).toHaveBeenCalledTimes(1)
    expect(sent).toEqual([])
    expect(reread()).toBe(false)
    expect(said()).toBeNull()
    await verifieAxe(container)
  })

  it('« Valider » note la dépense une fois : la bulle dit le poste, le bloc ce que doit le compte joint, le budget se relit', async () => {
    const sent = fakeApi(notedExpense)
    const { reread, user, container } = mount(market)
    await user.click(screen.getByRole('button', { name: 'Valider' }))
    await waitFor(() => expect(saidText()).toBe('C’est noté. Courses : 345 € sur 500.'))
    expect(document.activeElement).toBe(said())
    expect(recap()).toContain('Le compte joint te doit 20 €. Retirés de ton virement de décembre.')
    expect(screen.queryByRole('button', { name: 'Valider' })).toBeNull()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ method: 'POST', path: '/threads/t1/blocks/b1/validations', body: { version: 3, action: 'valider' } })
    expect(sent[0]!.key).toMatch(/^"[0-9a-f-]{36}"$/)
    expect(reread()).toBe(true)
    // Aucune question de répétition pour une dépense.
    expect(screen.queryByText(/je le refais chaque mois/)).toBeNull()
    await verifieAxe(container)
  })

  it('validé deux fois de suite, il n’agit qu’une fois', async () => {
    const sent = fakeApi(notedExpense)
    mount(market)
    const validate = screen.getByRole('button', { name: 'Valider' })
    fireEvent.click(validate)
    fireEvent.click(validate)
    await waitFor(() => expect(saidText()).toBe('C’est noté. Courses : 345 € sur 500.'))
    expect(sent).toHaveLength(1)
  })

  it('refusé : « Pas noté. », et « Réessayer » rejoue la même validation, avec sa clé', async () => {
    let first = true
    const sent = fakeApi(notedExpense, () => {
      if (!first) return undefined
      first = false
      return problem(500, 'erreur_interne')
    })
    const { user } = mount(market)
    await user.click(screen.getByRole('button', { name: 'Valider' }))
    await waitFor(() => expect(writeLine()).toBe('Pas noté. Réessayer'))
    expect(said()).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(saidText()).toBe('C’est noté. Courses : 345 € sur 500.'))
    expect(sent).toHaveLength(2)
    expect(sent[1]!.key).toBe(sent[0]!.key)
  })

  it('une avance de charges se retire du virement que l’API choisit, et demande si elle se refait chaque mois (captures 39, 40)', async () => {
    const sent = fakeApi(notedCharges)
    const { reread, user, container } = mount(charges())
    expect(screen.getByRole('article', { name: 'Trois charges à deux, payées par toi :' })).toBeTruthy()
    expect(recap()).toBe(
      'Trois charges à deux, payées par toi :Électricité68,40 €Internet29,99 €Assurance habitation4,01 €Le compte joint te doit102,40 €' +
        'Je les retire de ton virement de décembre : 588,60 € au lieu de 691 €.ValiderMe rembourser plutôt',
    )
    await user.click(screen.getByRole('button', { name: 'Valider' }))
    await waitFor(() => expect(saidText()).toBe('C’est compté. En décembre, tu verses 588,60 €.'))
    expect(reread()).toBe(true)
    expect(plain(screen.getByText(/je le refais chaque mois/).closest('.bulle')?.textContent)).toBe(
      'Tant que ces prélèvements partent de ton compte, je le refais chaque mois ?',
    )
    await verifieAxe(container)
    await user.click(screen.getByRole('button', { name: 'Oui, chaque mois' }))
    await waitFor(() => expect(plain(document.activeElement?.textContent)).toBe('D’accord. Préviens-moi quand ils partiront du compte joint.'))
    expect(sent.map(({ method, path }) => `${method} ${path}`)).toEqual(['POST /threads/t1/blocks/b2/validations', 'PATCH /budget/advances/a1'])
    expect(sent[1]).toMatchObject({ ifMatch: '"v1"', body: { recurring: true } })
    expect(sent[1]!.key).not.toBe(sent[0]!.key)
    expect(screen.queryByRole('button', { name: 'Juste cette fois' })).toBeNull()
  })

  it('« Juste cette fois » ne refait rien chaque mois et n’envoie rien', async () => {
    const sent = fakeApi(notedCharges)
    const { user } = mount(charges())
    await user.click(screen.getByRole('button', { name: 'Valider' }))
    await user.click(await screen.findByRole('button', { name: 'Juste cette fois' }))
    await waitFor(() => expect(plain(document.activeElement?.textContent)).toBe('D’accord. Juste ce mois-ci.'))
    expect(sent).toHaveLength(1)
  })

  it('plus grande que le virement : il tombe à 0 € et le reste passe sur le mois suivant, tels que l’API les donne', async () => {
    fakeApi({ ...notedCharges, transfer_after: euros(0), carried: { amount: euros(10_900), month: '2027-01' } })
    const { user } = mount(
      charges({
        lines: [{ label: 'Loyer', amount: euros(80_000) }],
        owed: euros(80_000),
        transfer_after: euros(0),
        carried: { amount: euros(10_900), month: '2027-01' },
      }),
    )
    expect(recap()).toContain('Je la retire de ton virement de décembre : 0 € au lieu de 691 €. Le reste, 109 €, passe sur janvier.')
    await user.click(screen.getByRole('button', { name: 'Valider' }))
    await waitFor(() => expect(saidText()).toBe('C’est compté. En décembre, tu verses 0 €. Le reste, 109 €, passe sur janvier.'))
  })

  it('se retire du bon virement : décembre déjà annoncé, c’est celui de janvier', async () => {
    fakeApi({ ...notedCharges, deduct_month: '2027-01', transfer_after: euros(58_860) })
    const { user } = mount(charges({ deduct_month: '2027-01' }))
    expect(recap()).toContain('Je les retire de ton virement de janvier : 588,60 € au lieu de 691 €.')
    await user.click(screen.getByRole('button', { name: 'Valider' }))
    await waitFor(() => expect(saidText()).toBe('C’est compté. En janvier, tu verses 588,60 €.'))
  })

  it('une charge déjà passée sur le compte joint n’est pas comptée deux fois : rien ne se relit, aucune question', async () => {
    fakeApi({ status: 'deja_passee', line: 'Électricité', op_date: '2026-11-10' })
    const { reread, user } = mount(charges())
    await user.click(screen.getByRole('button', { name: 'Valider' }))
    await waitFor(() => expect(saidText()).toBe('L’électricité est déjà passée sur le compte joint, le 10.'))
    expect(reread()).toBe(false)
    expect(screen.queryByText(/je le refais chaque mois/)).toBeNull()
  })

  it('« Me rembourser plutôt » : rien n’est retiré du virement, Popote dit quoi se virer', async () => {
    const sent = fakeApi({ status: 'reimburse', advance: ADVANCE, owed: euros(10_240) })
    const { user } = mount(charges())
    await user.click(screen.getByRole('button', { name: 'Me rembourser plutôt' }))
    await waitFor(() => expect(saidText()).toBe('D’accord. Vire-toi 102,40 € depuis le compte joint, je le verrai passer.'))
    expect(sent[0]!.body).toEqual({ version: 1, action: 'rembourser' })
    expect(screen.queryByText(/je le refais chaque mois/)).toBeNull()
  })

  it('dite pour Léa : aucun virement n’est retouché, Léa la confirmera', async () => {
    fakeApi({ status: 'pending_confirmation', advance: ADVANCE, payer: { first_name: 'Léa', is_me: false } })
    const { user } = mount(charges({ payer: { first_name: 'Léa', is_me: false } }))
    expect(recap()).not.toContain('virement')
    expect(recap()).toContain('Le compte joint doit à Léa102,40 €')
    expect(screen.queryByRole('button', { name: 'Me rembourser plutôt' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Valider' }))
    await waitFor(() => expect(saidText()).toBe('C’est noté. Léa le confirmera : rien ne change pour Léa d’ici là.'))
    expect(screen.queryByText(/je le refais chaque mois/)).toBeNull()
  })
})
