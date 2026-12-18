import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { KITCHEN_POLL_MS, kitchenOptions, type OtherCook } from '../api/ressources/cooking-kitchen'
import { verifieAxe } from '../test/axe'
import { expectBackCloses } from '../test/back'
import { focusLikeBrowsers } from '../test/focus'
import { API, fakeCooking, mount, problem, SAM as ME, session, sessionId } from '../test/cooking'
import { LEA } from '../test/foyer'
import { card, CURRY, fakeKitchen, kitchen, LEA_COOK, MY_COOK, TOM } from '../test/kitchen'
import { ownerOf } from './kept-kitchen'
import { useKitchenGestures } from './useKitchenGestures'

// Les gestes de l'écran de cuisine (§ 11.2, § 11.4) sur le VRAI arbre de routes : seule l'API est simulée.
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  onlineManager.setOnline(true)
  server.use(http.get(`${API}/me`, () => HttpResponse.json(ME)))
})
afterEach(() => {
  vi.useRealTimers()
  server.resetHandlers()
})
afterAll(() => server.close())

const ID = sessionId(1)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const cooking = () =>
  session(1, {
    state: 'cooking',
    recipes: [
      {
        recipe_id: CURRY,
        title: 'Curry',
        image_id: null,
        servings: 4,
        recipe_servings: 4,
      },
    ],
  })

function open(script: Parameters<typeof fakeKitchen>[1], options?: Parameters<typeof mount>[1]) {
  const sessions = fakeCooking(server, [cooking()])
  const api = fakeKitchen(server, script)
  return { api, sessions, ...mount(`/cuisiner/session/${ID}/cuisine`, options) }
}

const lea = (current: OtherCook['current']): OtherCook => ({
  cook_id: LEA_COOK,
  person_id: LEA.id,
  display_name: null,
  name: null,
  current,
})
const tom = (current: OtherCook['current'] = null): OtherCook => ({
  cook_id: TOM,
  person_id: null,
  display_name: 'Tom',
  name: 'Tom',
  current,
})
const todo = (step_id: string, text: string, cook_id = LEA_COOK) => ({
  step_id,
  label_code: null,
  text,
  cook_id,
})
const gesture = (name: string) => screen.findByRole('heading', { level: 2, name })
const done = (name = 'Fait') => screen.getByRole('button', { name })
const said = () => screen.getByRole('status', { name: 'Popote' }).textContent?.replace(/\s+/g, ' ').trim()
const elapse = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const more = () => screen.getByRole('button', { name: 'Plus d’actions' })

describe('« Fait » (§ 11.2)', () => {
  it('envoie un seul appui sur la carte en cours : la carte suivante arrive et prend le focus, l’anneau avance, sans attendre de recalcul', async () => {
    const { api, user } = open({
      screens: {
        me: kitchen({ current: card('c1'), progress: { done: 7, total: 31 } }),
      },
      onGesture: (_, change) =>
        change('me', {
          current: card('c2', { text: 'Rince le riz.' }),
          progress: { done: 8, total: 31 },
        }),
    })
    await gesture('Émince 3 oignons.')
    await user.click(done())

    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Rince le riz.' })).toHaveFocus())
    expect(screen.getByText('8 étapes faites sur 31')).toBeInTheDocument()
    expect(api.gestures).toEqual([
      {
        key: expect.stringMatching(UUID),
        kind: 'done',
        target_id: 'c1',
        cook_id: null,
      },
    ])
  })

  it('un double appui n’envoie qu’un « Fait » : le bouton attend la carte suivante', async () => {
    let answer!: () => void
    const held = new Promise<void>((resolve) => (answer = resolve))
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
    })
    server.use(
      http.post(`${API}/cooking-sessions/:id/gestures`, async ({ request }) => {
        api.gestures.push((await request.json()) as (typeof api.gestures)[number])
        await held
        api.change('me', { current: card('c2', { text: 'Rince le riz.' }) })
        return HttpResponse.json({
          step_id: 'c1',
          done_at: new Date().toISOString(),
        })
      }),
    )
    await gesture('Émince 3 oignons.')
    await user.click(done())
    await user.click(done())
    expect(done()).toHaveAttribute('aria-disabled', 'true')
    answer()

    expect(await gesture('Rince le riz.')).toBeInTheDocument()
    await waitFor(() => expect(done()).not.toHaveAttribute('aria-disabled'))
    expect(api.gestures).toHaveLength(1)
  })

  it('deux « Fait » dans le même instant, avant que le bouton ne se dise occupé, n’en envoient qu’un', async () => {
    const api = fakeKitchen(server, { screens: { me: kitchen({ current: card('c1') }) } })
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const read = await queryClient.fetchQuery(kitchenOptions(ID, null))
    const { result } = renderHook(() => useKitchenGestures(ID, ownerOf(ME), read), {
      wrapper: ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>,
    })
    act(() => {
      result.current.done(null, 'c1')
      result.current.done(null, 'c1')
    })

    await waitFor(() => expect(result.current.busy).toBe(false))
    expect(api.gestures).toHaveLength(1)
  })

  it('« Annuler » reste 10 s sous la nouvelle carte, puis dans « … » ; il rejoue la clé du « Fait » et la carte revient', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onGesture: (_, change) => change('me', { current: card('c2', { text: 'Rince le riz.' }) }),
      onCancellation: (_, change) => change('me', { current: card('c1') }),
    })
    await gesture('Émince 3 oignons.')
    await user.click(done())
    await gesture('Rince le riz.')
    expect(screen.getByRole('button', { name: 'Annuler' })).toBeInTheDocument()

    await elapse(10_000)
    expect(screen.queryByRole('button', { name: 'Annuler' })).not.toBeInTheDocument()
    await user.click(more())
    await user.click(await screen.findByRole('button', { name: 'Annuler le dernier Fait' }))

    expect(await gesture('Émince 3 oignons.')).toBeInTheDocument()
    expect(api.cancellations).toEqual([api.gestures[0]?.key])
    expect(said()).toBe('Ton « Fait » est annulé.')
    await user.click(more())
    expect(screen.queryByRole('button', { name: 'Annuler le dernier Fait' })).not.toBeInTheDocument()
  })

  it('« Annuler » refusé, une étape qui en dépend déjà donnée : la phrase de l’API, plus d’« Annuler » nulle part', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onGesture: (_, change) => change('me', { current: card('c2', { text: 'Rince le riz.' }) }),
      onCancellation: () => problem(409, 'annulation_impossible'),
    })
    await gesture('Émince 3 oignons.')
    await user.click(done())
    await gesture('Rince le riz.')
    await user.click(screen.getByRole('button', { name: 'Annuler' }))

    await waitFor(() => expect(said()).toBe('Trop tard pour annuler : la suite est déjà donnée.'))
    expect(api.cancellations).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Annuler' })).not.toBeInTheDocument()
    await user.click(more())
    expect(screen.queryByRole('button', { name: 'Annuler le dernier Fait' })).not.toBeInTheDocument()
  })

  it('« Annuler » n’est pas offert quand l’étape qui attendait le « Fait » est déjà donnée : ni sous la carte, ni dans « … »', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onGesture: (_, change) => change('me', { current: card('c2', { text: 'Rince le riz.' }), undoable_dones: [] }),
    })
    await gesture('Émince 3 oignons.')
    await user.click(done())
    await gesture('Rince le riz.')

    expect(screen.queryByRole('button', { name: 'Annuler' })).not.toBeInTheDocument()
    await user.click(more())
    expect(screen.queryByRole('button', { name: 'Annuler le dernier Fait' })).not.toBeInTheDocument()
    expect(api.cancellations).toEqual([])
  })

  it('« Annuler » s’en va dès que la cuisine relue dit la suite donnée, avant ses 10 s', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onGesture: (_, change) => change('me', { current: card('c2', { text: 'Rince le riz.' }) }),
    })
    await gesture('Émince 3 oignons.')
    await user.click(done())
    await gesture('Rince le riz.')
    expect(screen.getByRole('button', { name: 'Annuler' })).toBeInTheDocument()

    api.change('me', { undoable_dones: [] })
    await elapse(KITCHEN_POLL_MS)

    expect(screen.queryByRole('button', { name: 'Annuler' })).not.toBeInTheDocument()
  })

  it('« Fait » sur une étape qui n’est plus à moi n’écrit rien : la nouvelle carte, et « Le plan a changé. »', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onGesture: (_, change) => {
        change('me', { current: card('c9', { text: 'Lave la salade.' }) })
        return problem(409, 'plan_perime')
      },
    })
    await gesture('Émince 3 oignons.')
    await user.click(done())

    expect(await gesture('Lave la salade.')).toBeInTheDocument()
    expect(said()).toBe('Le plan a changé. Regarde ta nouvelle carte.')
    expect(api.gestures).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Annuler' })).not.toBeInTheDocument()
  })

  it('« Fait » d’un cuisinier noté parti n’écrit rien : la carte s’en va, et la bulle dit comment revenir', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onGesture: (_, change) => {
        change('me', { current: null, my_cook_id: null, my_absent_cook_id: MY_COOK })
        return problem(409, 'cuisinier_absent')
      },
    })
    await gesture('Émince 3 oignons.')
    await user.click(done())

    await waitFor(() => expect(said()).toBe('Tu n’es pas en cuisine : « Je suis là ! » t’y remet.'))
    expect(screen.queryByRole('button', { name: 'Fait' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Je suis là\u202f!' })).toBeInTheDocument()
    expect(api.gestures).toHaveLength(1)
  })

  it('le « Fait » d’un autre cuisinier noté parti ne dit pas « Tu » : c’est lui qui n’est plus en cuisine', async () => {
    const { user } = open({
      screens: {
        me: kitchen({ current: card('c1'), others: [tom()] }),
        [TOM]: kitchen({ current: card('t1', { text: 'Lave la salade.' }) }),
      },
      onGesture: (_, change) => {
        change('me', { others: [] })
        return problem(409, 'cuisinier_absent')
      },
    })
    await gesture('Lave la salade.')
    await user.click(done('Fait, pour Tom'))

    await waitFor(() => expect(said()).toBe('Ce cuisinier n’est plus en cuisine.'))
  })

  it('« Fait » refusé par un plan refait qui déplace la fin de plus de 5 min : la bulle dit « Le plan a changé. », pas la fin', async () => {
    const { user } = open({
      screens: { me: kitchen({ current: card('c1'), finish_at: '2026-11-14T11:20:00Z' }) },
      onGesture: (_, change) => {
        change('me', { current: card('c9', { text: 'Lave la salade.' }), finish_at: '2026-11-14T11:40:00Z' })
        return problem(409, 'plan_perime')
      },
    })
    await gesture('Émince 3 oignons.')
    await user.click(done())

    await gesture('Lave la salade.')
    expect(await screen.findByText('Fin vers 12 h 40', { selector: 'p' })).toBeInTheDocument()
    expect(said()).toBe('Le plan a changé. Regarde ta nouvelle carte.')
  })

  it('« Fait » sur une étape que l’autre a désormais : « Léa l’a déjà prise. » et la carte suivante', async () => {
    const { user } = open({
      screens: { me: kitchen({ current: card('c1'), others: [lea(null)] }) },
      onGesture: (_, change) => {
        change('me', {
          current: card('c2', { text: 'Rince le riz.' }),
          others: [lea({ step_id: 'c1', label_code: null, text: 'Émince 3 oignons.' })],
        })
        return problem(409, 'etape_deja_prise')
      },
    })
    await gesture('Émince 3 oignons.')
    await user.click(done())

    expect(await gesture('Rince le riz.')).toBeInTheDocument()
    expect(said()).toBe('Léa l’a déjà prise.')
  })

  it('un « Fait » qui ne part pas le dit, et la carte reste', async () => {
    const { user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onGesture: () => problem(403, 'geste_d_un_autre_compte'),
    })
    await gesture('Émince 3 oignons.')
    await user.click(done())

    await waitFor(() => expect(said()).toBe('Ton « Fait » n’est pas parti. Réessaie.'))
    expect(screen.getByRole('heading', { level: 2, name: 'Émince 3 oignons.' })).toBeInTheDocument()
    expect(done()).not.toHaveAttribute('aria-disabled')
  })

  it('le « Fait » d’un cuisinier sans compte ajouté ici porte son cook_id, et son « Annuler » se nomme par lui', async () => {
    const { api, user } = open({
      screens: {
        me: kitchen({ current: card('c1'), others: [tom()] }),
        [TOM]: kitchen({ current: card('t1', { text: 'Lave la salade.' }) }),
      },
      onGesture: (_, change) => change(TOM, { current: card('t2', { text: 'Coupe le pain.' }) }),
    })
    await gesture('Lave la salade.')
    await user.click(done('Fait, pour Tom'))

    await gesture('Coupe le pain.')
    expect(api.gestures).toEqual([expect.objectContaining({ target_id: 't1', cook_id: TOM })])
    expect(screen.getByRole('button', { name: 'Annuler, pour Tom' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Annuler' })).not.toBeInTheDocument()
  })
})

describe('« Aider Léa » (§ 11.2)', () => {
  it('liste ses étapes déjà faisables, et pas celles d’un autre ; en prendre une la donne à moi', async () => {
    const { api, user } = open({
      screens: {
        me: kitchen({
          current: null,
          others: [lea({ step_id: 'l1', label_code: null, text: 'Rince le riz.' })],
          others_todo: [
            todo('l2', 'Râpe le fromage.'),
            todo('l3', 'Lave la salade.'),
            todo('x1', 'Coupe le pain.', 'ffffffff-ffff-4fff-8fff-ffffffffffff'),
          ],
        }),
      },
      onClaim: (claim, change) =>
        change('me', {
          current: card(claim.stepId, { text: 'Lave la salade.' }),
          others_todo: [todo('l2', 'Râpe le fromage.')],
        }),
    })
    await user.click(await screen.findByRole('button', { name: 'Aider Léa' }))
    const sheet = await screen.findByRole('dialog', { name: 'Aider Léa' })
    expect(
      within(sheet)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(expect.arrayContaining(['Râpe le fromage.', 'Lave la salade.']))
    expect(within(sheet).queryByRole('button', { name: 'Rince le riz.' })).not.toBeInTheDocument()
    expect(within(sheet).queryByRole('button', { name: 'Coupe le pain.' })).not.toBeInTheDocument()
    await user.click(within(sheet).getByRole('button', { name: 'Lave la salade.' }))

    expect(await gesture('Lave la salade.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(api.claims).toEqual([{ stepId: 'l3', helped_cook_id: LEA_COOK, cook_id: null }])
  })

  it('le retour arrière du navigateur ferme « Aider Léa » et laisse en cuisine', async () => {
    const { user, routeur } = open({
      screens: { me: kitchen({ current: null, others: [lea({ step_id: 'l1', label_code: null, text: 'Rince le riz.' })], others_todo: [todo('l2', 'Râpe le fromage.')] }) },
    })
    await expectBackCloses(routeur, async () => {
      await user.click(await screen.findByRole('button', { name: 'Aider Léa' }))
      return screen.findByRole('dialog', { name: 'Aider Léa' })
    })
    expect(screen.getByRole('button', { name: 'Aider Léa' })).toBeInTheDocument()
  })

  it('l’étape prise, sa carte a le focus : « Aider Léa », qui l’avait, est parti avec la dernière étape à prendre', async () => {
    focusLikeBrowsers()
    const { user } = open(
      {
        screens: { me: kitchen({ current: null, others: [lea(null)], others_todo: [todo('l2', 'Râpe le fromage.')] }) },
        onClaim: (claim, change) => change('me', { current: card(claim.stepId, { text: 'Râpe le fromage.' }), others_todo: [] }),
      },
      // La feuille redescend : la réponse arrive pendant qu'elle est encore ouverte, et la page derrière refuse le focus.
      { reducedMotion: false },
    )
    await user.click(await screen.findByRole('button', { name: 'Aider Léa' }))
    await user.click(await screen.findByRole('button', { name: 'Râpe le fromage.' }))

    const taken = await gesture('Râpe le fromage.')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(taken).toHaveFocus())
  })

  it('deux téléphones prennent la même étape : celui qui la perd lit « Léa l’a déjà prise. », et sans étape faisable, plus d’« Aider »', async () => {
    const { user } = open({
      screens: {
        me: kitchen({
          current: null,
          others: [lea(null)],
          others_todo: [todo('l2', 'Râpe le fromage.')],
        }),
      },
      onClaim: (_, change) => {
        change('me', {
          others: [lea({ step_id: 'l2', label_code: null, text: 'Râpe le fromage.' })],
          others_todo: [],
        })
        return problem(409, 'etape_deja_prise')
      },
    })
    await user.click(await screen.findByRole('button', { name: 'Aider Léa' }))
    await user.click(await screen.findByRole('button', { name: 'Râpe le fromage.' }))

    await waitFor(() => expect(said()).toBe('Léa l’a déjà prise.'))
    expect(screen.queryByRole('button', { name: 'Aider Léa' })).not.toBeInTheDocument()
  })
})

describe('le plan qui se refait (§ 11.4)', () => {
  it('la fin qui bouge de plus de 5 min se redit ; de 5 min ou moins, seule l’heure du haut change', async () => {
    const { api } = open({
      screens: {
        me: kitchen({ current: card('c1'), finish_at: '2026-11-14T11:20:00Z' }),
      },
    })
    await gesture('Émince 3 oignons.')

    api.change('me', { finish_at: '2026-11-14T11:25:00Z' })
    await elapse(KITCHEN_POLL_MS)
    expect(await screen.findByText('Fin vers 12 h 25')).toBeInTheDocument()
    expect(said()).toBe('')

    api.change('me', { finish_at: '2026-11-14T11:30:00Z' })
    await elapse(KITCHEN_POLL_MS)
    await waitFor(() => expect(said()).toBe('Fin vers 12 h 30 maintenant.'))
  })

  it('un « Fait » qui déplace la fin de plus de 5 min la fait redire', async () => {
    const { user } = open({
      screens: { me: kitchen({ current: card('c1'), finish_at: '2026-11-14T11:20:00Z' }) },
      onGesture: (_, change) => change('me', { current: card('c2', { text: 'Rince le riz.' }), finish_at: '2026-11-14T11:40:00Z' }),
    })
    await gesture('Émince 3 oignons.')
    await user.click(done())

    await gesture('Rince le riz.')
    await waitFor(() => expect(said()).toBe('Fin vers 12 h 40 maintenant.'))
  })
})

describe('l’écran qui ne se met pas en veille (§ 11)', () => {
  it('garde l’écran allumé tant qu’il est affiché, le redemande au retour sur l’appli, et le rend en partant', async () => {
    // Le navigateur rend le verrou de lui-même quand la page se cache : `released` le dit au retour.
    const locks: { released: boolean; release: () => Promise<void> }[] = []
    const release = vi.fn<() => Promise<void>>(() => Promise.resolve())
    const request = vi.fn<(type: 'screen') => Promise<{ released: boolean; release: () => Promise<void> }>>(() => {
      const lock = { released: false, release }
      locks.push(lock)
      return Promise.resolve(lock)
    })
    Object.defineProperty(navigator, 'wakeLock', {
      value: { request },
      configurable: true,
    })
    try {
      const { routeur } = open({
        screens: { me: kitchen({ current: card('c1') }) },
      })
      await gesture('Émince 3 oignons.')
      await waitFor(() => expect(request).toHaveBeenCalledWith('screen'))
      const before = request.mock.calls.length
      for (const lock of locks) lock.released = true

      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
      document.dispatchEvent(new Event('visibilitychange'))
      await waitFor(() => expect(request).toHaveBeenCalledTimes(before + 1))

      release.mockClear()
      await act(() => routeur.navigate({ to: '/cuisiner' }))
      await waitFor(() => expect(release).toHaveBeenCalled())
    } finally {
      Reflect.deleteProperty(navigator, 'wakeLock')
      vi.restoreAllMocks()
    }
  })

  it('les gestes passent axe, « Annuler » et « Aider » compris', async () => {
    const { user, container } = open({
      screens: {
        me: kitchen({
          current: card('c1'),
          others: [lea(null)],
          others_todo: [todo('l2', 'Râpe le fromage.')],
        }),
      },
      onGesture: (_, change) => change('me', { current: card('c2', { text: 'Rince le riz.' }) }),
    })
    await gesture('Émince 3 oignons.')
    await user.click(done())
    await gesture('Rince le riz.')
    expect(await verifieAxe(container)).toEqual([])
  })
})
