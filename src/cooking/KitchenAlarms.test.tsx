import 'fake-indexeddb/auto'
import { onlineManager } from '@tanstack/react-query'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { IDBFactory } from 'fake-indexeddb'
import { MotionGlobalConfig, processFrame } from 'motion/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { CookingSession } from '../api/ressources/cooking'
import { KITCHEN_POLL_MS, type KitchenTimer } from '../api/ressources/cooking-kitchen'
import { verifieAxe } from '../test/axe'
import { API, fakeCooking, mount, problem, SAM as ME, session, sessionId } from '../test/cooking'
import { card, CURRY, fakeKitchen, kitchen, LASAGNES, SYNC_TOKEN } from '../test/kitchen'
import { ringAlarm, unlockAlarmSound } from './alarmSound'

// L'alarme des minuteurs (§ 11.3, § 19) sur le VRAI arbre de routes : seule l'API est simulée. Le son est remplacé par des espions
// (`alarmSound.test.ts` le teste) ; l'horloge simulée part de 10 h, heure du serveur comme de l'appareil, sauf décalage dit.
vi.mock('./alarmSound', () => ({ ringAlarm: vi.fn<() => void>(), unlockAlarmSound: vi.fn<() => void>() }))

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  vi.useFakeTimers({
    shouldAdvanceTime: true,
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'],
    now: new Date(TEN),
  })
  vi.mocked(ringAlarm).mockClear()
  vi.mocked(unlockAlarmSound).mockClear()
  onlineManager.setOnline(true)
  globalThis.indexedDB = new IDBFactory()
  server.use(http.get(`${API}/me`, () => HttpResponse.json(ME)))
})
afterEach(() => {
  vi.useRealTimers()
  server.resetHandlers()
})
afterAll(() => server.close())

const TEN = '2026-11-14T10:00:00Z'
const ID = sessionId(1)
const recipe = (recipe_id: string, title: string): CookingSession['recipes'][number] => ({
  recipe_id,
  title,
  image_id: null,
  servings: 4,
  recipe_servings: 4,
})
/** L'heure du serveur, `seconds` après 10 h. */
const atSecond = (seconds: number) => new Date(Date.parse(TEN) + seconds * 1_000).toISOString()
/** Le minuteur des lasagnes au four, qui finit `seconds` après 10 h. */
const lasagnes = (seconds: number, overrides: Partial<KitchenTimer> = {}): KitchenTimer => ({
  id: 't1',
  step_id: 'l3',
  label_code: null,
  appliance: 'four',
  recipe_ids: [LASAGNES],
  ends_at: atSecond(seconds),
  state: 'running',
  ...overrides,
})
const curry = (seconds: number): KitchenTimer => ({
  ...lasagnes(seconds),
  id: 't2',
  step_id: 'c5',
  appliance: 'plaques',
  recipe_ids: [CURRY],
})

function open(script: Partial<Parameters<typeof fakeKitchen>[1]> & { timers: KitchenTimer[]; state?: 'cooking' | 'paused' }) {
  const { timers, state = 'cooking', ...rest } = script
  fakeCooking(server, [session(1, { state, recipes: [recipe(CURRY, 'Curry'), recipe(LASAGNES, 'Lasagnes')] })])
  const api = fakeKitchen(server, { screens: { me: kitchen({ session_state: state, current: card('c1'), timers }) }, ...rest })
  return { api, ...mount(`/cuisiner/session/${ID}/cuisine`) }
}

const ready = () => screen.findByRole('heading', { level: 2, name: 'Émince 3 oignons.' })
const alarm = () => screen.queryByRole('dialog', { name: 'Un minuteur sonne' })
const shownAlarm = async () => {
  await waitFor(() => expect(alarm()).toBeInTheDocument())
  return alarm() as HTMLElement
}
const textOf = (element: Element | null) => element?.textContent?.replace(/\s+/g, ' ').trim()
/** Ce que dit la région `alert`, une phrase par alarme. */
const announced = () => Array.from(within(alarm() as HTMLElement).getByRole('alert').children, textOf).join(' ')
const out = (name = 'Four · Lasagnes') => screen.getByRole('button', { name: `Sorti, ${name}` })
const plus5 = (name = 'Four · Lasagnes') => screen.getByRole('button', { name: `+ 5 min, ${name}` })
const meanwhile = (name = 'Four · Lasagnes') =>
  within(screen.getByRole('list', { name: 'Pendant ce temps', hidden: true }))
    .getAllByRole('listitem', { hidden: true })
    .find((item) => item.textContent?.startsWith(name)) as HTMLElement
const elapse = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
/** Minute après minute : l'écran se redessine entre deux, comme sur un téléphone (un seul `act` ne rend qu'à la fin). */
const elapseMinutes = async (minutes: number) => {
  for (let minute = 0; minute < minutes; minute++) await elapse(60_000)
}
const offline = () => act(() => onlineManager.setOnline(false))
const online = () => act(() => onlineManager.setOnline(true))

describe('l’alarme d’un minuteur (§ 11.3)', () => {
  it('à zéro, plein écran : la marmite et sa cloche, « Dring ! », une région alert, le focus sur « Sorti », un son', async () => {
    open({ timers: [lasagnes(2)] })
    await ready()
    expect(alarm()).not.toBeInTheDocument()
    expect(ringAlarm).not.toHaveBeenCalled()

    await elapse(2_000)
    const shown = await shownAlarm()
    expect(within(shown).getByRole('heading', { name: 'Dring\u202f!' })).toBeInTheDocument()
    expect(within(shown).getByText('Sors « Lasagnes » du four.')).toBeVisible()
    await waitFor(() => expect(announced()).toBe('Dring ! Sors « Lasagnes » du four.'))
    expect(out()).toHaveFocus()
    expect(ringAlarm).toHaveBeenCalledOnce()
    expect(within(meanwhile()).getByText('sonne')).toBeInTheDocument()
    await verifieAxe(shown)
  })

  it('Échap ne la ferme pas : seuls « Sorti » et « + 5 min » répondent', async () => {
    open({ timers: [lasagnes(0)] })
    const shown = await shownAlarm()
    fireEvent(shown, new Event('cancel', { cancelable: true }))
    fireEvent.keyDown(shown, { key: 'Escape' })
    await elapse(100)
    expect(alarm()).toBeInTheDocument()
  })

  it('« Sorti » arrête le minuteur : le geste part, l’alarme s’en va tout de suite, sans attendre l’API', async () => {
    const { api, user } = open({
      timers: [lasagnes(0)],
      onGesture: (gesture, change) => {
        change('me', { timers: [] })
        return HttpResponse.json({
          kind: 'out',
          timer_id: gesture.target_id,
          outcome: 'applied',
          step_id: 'l3',
          done_at: atSecond(1),
          finished: null,
        })
      },
    })
    await shownAlarm()
    await user.click(out())
    expect(alarm()).not.toBeInTheDocument()
    await waitFor(() => expect(api.gestures).toEqual([{ key: expect.any(String), kind: 'out', target_id: 't1' }]))
    expect(await screen.findByText('Les minuteurs s’affichent ici')).toBeInTheDocument()
  })

  it('ouverte pendant la sonnerie, son dernier « Sorti » rend le focus à la carte, pas à la page', async () => {
    const { user } = open({
      timers: [lasagnes(0)],
      onGesture: (gesture, change) => {
        change('me', { timers: [] })
        return HttpResponse.json({
          kind: 'out',
          timer_id: gesture.target_id,
          outcome: 'applied',
          step_id: 'l3',
          done_at: atSecond(1),
          finished: null,
        })
      },
    })
    await shownAlarm()
    await user.click(out())
    expect(alarm()).not.toBeInTheDocument()
    expect(await ready()).toHaveFocus()
  })

  it('ouverte pendant la sonnerie sans carte, son « Sorti » donne le focus à la carte que la fin du minuteur apporte', async () => {
    fakeCooking(server, [session(1, { state: 'cooking', recipes: [recipe(CURRY, 'Curry'), recipe(LASAGNES, 'Lasagnes')] })])
    fakeKitchen(server, {
      screens: { me: kitchen({ current: null, timers: [lasagnes(0)] }) },
      onGesture: (gesture, change) => {
        change('me', { current: card('c2', { text: 'Fais dorer le poulet.' }), timers: [] })
        return HttpResponse.json({
          kind: 'out',
          timer_id: gesture.target_id,
          outcome: 'applied',
          step_id: 'l3',
          done_at: atSecond(1),
          finished: null,
        })
      },
    })
    const { user } = mount(`/cuisiner/session/${ID}/cuisine`)
    await shownAlarm()
    await user.click(out())

    const next = await screen.findByRole('heading', { level: 2, name: 'Fais dorer le poulet.' })
    await waitFor(() => expect(next).toHaveFocus())
  })

  it('un repos ou un préchauffage finit son étape à zéro : son alarme n’offre qu’un bouton, sans « + 5 min » qui ne rallongerait rien', async () => {
    open({
      timers: [
        lasagnes(-2, { id: 'a', label_code: 'preheat' }),
        lasagnes(-1, { id: 'b', appliance: null }),
        lasagnes(0, { id: 'c', step_id: null, appliance: null, recipe_ids: [] }),
        curry(0),
      ],
    })
    await shownAlarm()
    expect(screen.getAllByRole('button', { name: /^(Sorti|Retiré|Vu), / })).toHaveLength(4)
    expect(screen.getAllByRole('button', { name: /^\+ 5 min, / }).map((button) => button.getAttribute('aria-label'))).toEqual([
      '+ 5 min, Minuteur',
      '+ 5 min, Plaques · Curry',
    ])
  })

  it('rien n’est à sortir d’un four qui chauffe ni d’un minuteur sans appareil : leur alarme répond « Vu »', async () => {
    open({
      timers: [
        lasagnes(-3, { id: 'a', label_code: 'preheat', recipe_ids: [] }),
        lasagnes(-2, { id: 'b', appliance: null }),
        lasagnes(-1, { id: 'c', step_id: null, appliance: null, recipe_ids: [] }),
        lasagnes(0, { id: 'd', recipe_ids: [] }),
        curry(0),
      ],
    })
    await shownAlarm()
    expect(
      screen.getAllByRole('button', { name: /^(Sorti|Retiré|Vu), / }).map((button) => [button.textContent, button.getAttribute('aria-label')]),
    ).toEqual([
      ['Vu', 'Vu, Four'],
      ['Vu', 'Vu, Minuteur · Lasagnes'],
      ['Vu', 'Vu, Minuteur'],
      ['Sorti', 'Sorti, Four'],
      ['Retiré', 'Retiré, Plaques · Curry'],
    ])
  })

  it('« + 5 min » le relance : l’alarme s’en va, et sonne à nouveau à la nouvelle fin', async () => {
    const { api, user } = open({
      timers: [lasagnes(0)],
      onGesture: (gesture, change) => {
        change('me', { timers: [lasagnes(5 * 60)] })
        return HttpResponse.json({ kind: 'plus5', timer_id: gesture.target_id, outcome: 'applied', ends_at: atSecond(5 * 60) })
      },
    })
    await shownAlarm()
    await user.click(plus5())
    expect(alarm()).not.toBeInTheDocument()
    await waitFor(() => expect(api.gestures).toEqual([{ key: expect.any(String), kind: 'plus5', target_id: 't1' }]))
    expect(ringAlarm).toHaveBeenCalledOnce()

    await elapse(5 * 60_000)
    await shownAlarm()
    expect(ringAlarm).toHaveBeenCalledTimes(2)
  })

  it('sans réponse, il resonne chaque minute pendant 10 minutes, puis reste affiché en rouge clair : « attend depuis 12 min »', async () => {
    open({ timers: [lasagnes(0)] })
    const shown = await shownAlarm()
    await waitFor(() => expect(announced()).toBe('Dring ! Sors « Lasagnes » du four.'))
    expect(ringAlarm).toHaveBeenCalledOnce()

    await elapse(60_000)
    expect(ringAlarm).toHaveBeenCalledTimes(2)
    await elapseMinutes(8)
    expect(ringAlarm).toHaveBeenCalledTimes(10)
    expect(shown).toHaveClass('bg-jaune')

    await elapse(60_000)
    expect(ringAlarm).toHaveBeenCalledTimes(10)
    expect(textOf(shown)).toContain('« Lasagnes » attend depuis 10 min.')
    expect(within(shown).queryByRole('heading', { name: 'Dring\u202f!' })).not.toBeInTheDocument()
    expect(shown).toHaveClass('bg-tomate-pale')
    await elapseMinutes(2)
    expect(textOf(shown)).toContain('« Lasagnes » attend depuis 12 min.')
    expect(ringAlarm).toHaveBeenCalledTimes(10)
    // Annoncée une fois : les rappels et l'attente qui grandit ne se redisent pas (§ 19).
    expect(announced()).toBe('Dring ! Sors « Lasagnes » du four.')
    await verifieAxe(shown)
  })

  it('une attente de plusieurs heures se lit en heures : « attend depuis 6 h 19 »', async () => {
    open({ timers: [lasagnes(-379 * 60)] })
    const shown = await shownAlarm()
    expect(textOf(shown)).toContain('« Lasagnes » attend depuis 6 h 19.')
  })

  it('deux minuteurs à zéro ensemble s’affichent l’un sous l’autre, le plus ancien en haut ; « Sorti » sur l’un laisse l’autre', async () => {
    const { api, user } = open({ timers: [curry(1), lasagnes(-30)] })
    const shown = await shownAlarm()
    await elapse(1_000)
    const phrases = within(shown)
      .getAllByRole('button', { name: /^(Sorti|Retiré), / })
      .map((button) => button.getAttribute('aria-label'))
    expect(phrases).toEqual(['Sorti, Four · Lasagnes', 'Retiré, Plaques · Curry'])
    await waitFor(() => expect(announced()).toBe('Dring ! Sors « Lasagnes » du four. Dring ! Retire « Curry » du feu.'))
    expect(ringAlarm).toHaveBeenCalledTimes(2)

    await user.click(out())
    await waitFor(() => expect(api.gestures).toHaveLength(1))
    expect(alarm()).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retiré, Plaques · Curry' })).toHaveFocus()
  })

  it('« Sorti » sur l’autre téléphone l’arrête ici, à la relecture suivante', async () => {
    const { api } = open({ timers: [lasagnes(0)] })
    await shownAlarm()
    api.change('me', { timers: [] })
    await elapse(KITCHEN_POLL_MS)
    await waitFor(() => expect(alarm()).not.toBeInTheDocument())
    expect(api.gestures).toEqual([])
  })

  it('sonne aussi pendant la pause : les minuteurs continuent', async () => {
    open({ state: 'paused', timers: [lasagnes(1)] })
    // En pause, les cartes laissent la place à la pause (§ 11.6) : les minuteurs, eux, restent.
    await screen.findByRole('region', { name: 'La pause' })
    await elapse(1_000)
    expect(await shownAlarm()).toHaveTextContent('Sors « Lasagnes » du four.')
    expect(ringAlarm).toHaveBeenCalledOnce()
  })

  it('l’heure de l’appareil décalée de 10 minutes ne décale pas l’alarme : elle suit l’heure du serveur', async () => {
    // Le serveur a 10 minutes d'avance sur l'appareil : le minuteur finit 30 s après sa lecture.
    open({ timers: [lasagnes(10 * 60 + 30)], clockAheadMs: 10 * 60_000 })
    await ready()
    // Puis l'heure du téléphone avance encore de 10 minutes d'un coup : l'alarme suit l'horloge monotone, pas elle (§ 19).
    vi.setSystemTime(Date.now() + 10 * 60_000)
    await elapse(28_000)
    expect(alarm()).not.toBeInTheDocument()
    await elapse(3_000)
    await shownAlarm()
  })

  it('les minuteurs à la demande et les étapes sans appareil ont leur phrase ; celui à la demande sonne aussi chez qui ne l’a pas lancé', async () => {
    open({
      timers: [
        lasagnes(-3, { id: 'a', label_code: 'preheat', recipe_ids: [] }),
        lasagnes(-2, { id: 'b', appliance: null }),
        lasagnes(-1, { id: 'c', recipe_ids: [] }),
        lasagnes(0, { id: 'd', step_id: null, appliance: null, recipe_ids: [] }),
      ],
    })
    await waitFor(async () =>
      expect(announced()).toBe(
        'Dring ! Le four est chaud. Dring ! Le temps de « Lasagnes » est écoulé. Dring ! Le four a fini. Dring ! Le minuteur est fini.',
      ),
    )
  })

  it('un « Sorti » refusé le dit dans la bulle, et l’alarme revient', async () => {
    const { user } = open({ timers: [lasagnes(0)], onGesture: () => problem(409, 'session_etat_incompatible') })
    await shownAlarm()
    await user.click(out())
    await waitFor(() =>
      expect(textOf(screen.getByRole('status', { name: 'Popote', hidden: true }))).toBe('L’alarme n’est pas arrêtée. Réessaie.'),
    )
    await shownAlarm()
  })

  it('un minuteur déjà arrêté ailleurs (introuvable) n’est pas une erreur : rien ne se dit', async () => {
    const { api, user } = open({
      timers: [lasagnes(0)],
      onGesture: (_, change) => {
        change('me', { timers: [] })
        return problem(404, 'minuteur_introuvable')
      },
    })
    await shownAlarm()
    await user.click(out())
    await waitFor(() => expect(api.gestures).toHaveLength(1))
    await elapse(KITCHEN_POLL_MS)
    expect(alarm()).not.toBeInTheDocument()
    expect(textOf(screen.getByRole('status', { name: 'Popote' }))).toBe('')
  })
})

describe('l’alarme sans réseau (§ 19)', () => {
  it('sonne à l’heure sans réseau ; « Sorti » attend le réseau, l’alarme se tait, et part au retour à l’heure de l’appui', async () => {
    const { api, user } = open({ timers: [lasagnes(5)] })
    await ready()
    offline()
    await elapse(5_000)
    await shownAlarm()
    await elapse(2_000)
    await user.click(out())
    expect(alarm()).not.toBeInTheDocument()
    expect(within(meanwhile()).getByText('En attente.')).toBeInTheDocument()
    await elapse(5 * 60_000)
    expect(alarm()).not.toBeInTheDocument()

    online()
    await waitFor(() => expect(api.gestures).toHaveLength(1))
    expect(api.gestures[0]).toEqual({
      key: expect.any(String),
      kind: 'out',
      target_id: 't1',
      sync_token: SYNC_TOKEN,
      elapsed_ms: expect.any(Number),
    })
    expect(api.gestures[0]?.elapsed_ms).toBeGreaterThanOrEqual(7_000)
    expect(api.gestures[0]?.elapsed_ms).toBeLessThan(8_000)
  })

  it('un minuteur relancé sans réseau (« + 5 min ») finit à l’heure affichée : 5 minutes après l’appui, ici comme pour l’API', async () => {
    const { api, user } = open({ timers: [lasagnes(0)] })
    await shownAlarm()
    offline()
    await elapse(60_000)
    const pressed = Date.now()
    await user.click(plus5())
    expect(alarm()).not.toBeInTheDocument()
    const relaunched = meanwhile()
    // Le reste s'arrondit à la seconde au-dessus : la fraction de seconde de l'appui peut montrer 5:01 jusqu'au tic suivant.
    expect(relaunched).toHaveTextContent(/5:0[01]/)
    expect(within(relaunched).getByText('En attente.')).toBeInTheDocument()

    await elapse(5 * 60_000 - 1_000)
    expect(alarm()).not.toBeInTheDocument()
    await elapse(1_000)
    await shownAlarm()

    online()
    await waitFor(() => expect(api.gestures).toHaveLength(1))
    const [sent] = api.gestures
    expect(sent).toEqual({
      key: expect.any(String),
      kind: 'plus5',
      target_id: 't1',
      sync_token: SYNC_TOKEN,
      elapsed_ms: expect.any(Number),
    })
    // L'API date l'appui de la lecture du jeton (10 h) plus le temps écoulé, et pose la fin 5 minutes après : celle qui a sonné ici.
    expect(Math.abs(Date.parse(TEN) + (sent?.elapsed_ms ?? 0) - pressed)).toBeLessThan(1_000)
  })
})

describe('le son et le mouvement de l’alarme', () => {
  it('le son se débloque au premier appui sur l’écran de cuisine, au doigt comme au clavier', async () => {
    const { user } = open({ timers: [] })
    const heading = await ready()
    expect(unlockAlarmSound).not.toHaveBeenCalled()
    await user.click(heading)
    expect(unlockAlarmSound).toHaveBeenCalled()
    vi.mocked(unlockAlarmSound).mockClear()
    act(() => screen.getByRole('button', { name: 'Plus d’actions' }).focus())
    await user.keyboard('{Enter}')
    expect(unlockAlarmSound).toHaveBeenCalled()
  })

  it('la cloche balance ; en mouvement réduit, ni la cloche ni la marmite ne bougent', async () => {
    const bell = () => (alarm() as HTMLElement).querySelector<HTMLElement>('[data-cloche]')
    open({ timers: [lasagnes(0)] })
    await shownAlarm()
    await elapse(1_000)
    expect(bell()?.style.transform ?? '').not.toMatch(/rotate\(-?[1-9]/)
    cleanup()

    Object.assign(MotionGlobalConfig, { skipAnimations: false, useManualTiming: true })
    onTestFinished(() => {
      Object.assign(MotionGlobalConfig, { skipAnimations: true, useManualTiming: false })
    })
    mount(`/cuisiner/session/${ID}/cuisine`, { reducedMotion: false })
    await shownAlarm()
    await waitFor(async () => {
      await elapse(50)
      act(() => processFrame(performance.now()))
      expect(bell()?.style.transform).toMatch(/rotate\(-?[1-9]/)
    })
  })
})
