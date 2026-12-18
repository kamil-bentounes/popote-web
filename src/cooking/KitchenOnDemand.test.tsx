import { onlineManager } from '@tanstack/react-query'
import { act, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { KITCHEN_POLL_MS, type KitchenTimer } from '../api/ressources/cooking-kitchen'
import { verifieAxe } from '../test/axe'
import { expectBackCloses } from '../test/back'
import { API, fakeCooking, mount, problem, SAM as ME, session, sessionId } from '../test/cooking'
import { card, CURRY, fakeKitchen, kitchen } from '../test/kitchen'

// Un minuteur à la demande (§ 11.3) et les replis de l'appareil (§ 19), sur le VRAI arbre de routes : seule l'API est simulée.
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
const KEEP_SCREEN_ON = 'Garde ton écran allumé pendant la cuisine.'
const KEEP_POPOTE_OPEN = 'Garde Popote ouverte : je ne pourrai pas te prévenir autrement.'

function open(script: Parameters<typeof fakeKitchen>[1]) {
  fakeCooking(server, [session(1, { state: 'cooking', recipes: [{ recipe_id: CURRY, title: 'Curry', image_id: null, servings: 4, recipe_servings: 4 }] })])
  const api = fakeKitchen(server, script)
  return { api, ...mount(`/cuisiner/session/${ID}/cuisine`) }
}

const gesture = (name: string) => screen.findByRole('heading', { level: 2, name })
const said = () => screen.getByRole('status', { name: 'Popote' }).textContent?.replace(/\s+/g, ' ').trim()
const more = () => screen.getByRole('button', { name: 'Plus d’actions' })
/** Le minuteur que l'API ajoute à l'écran quand il part : sans étape, sans appareil, sans recette. */
const yours = (id: string, minutes: number): KitchenTimer => ({
  id,
  step_id: null,
  label_code: null,
  appliance: null,
  recipe_ids: [],
  ends_at: new Date(Date.now() + minutes * 60_000).toISOString(),
  state: 'running',
})

/** « … », « Un minuteur », puis les minutes et « Lancer » dans sa feuille. */
async function startTimer(user: ReturnType<typeof open>['user'], minutes: string) {
  await user.click(more())
  await user.click(await screen.findByRole('button', { name: 'Un minuteur' }))
  const sheet = await screen.findByRole('dialog', { name: 'Un minuteur' })
  const field = within(sheet).getByRole('textbox', { name: 'Combien de minutes\u202f?' })
  await user.clear(field)
  if (minutes !== '') await user.type(field, minutes)
  await user.click(within(sheet).getByRole('button', { name: 'Lancer' }))
  return sheet
}

describe('un minuteur à la demande (§ 11.3)', () => {
  it('le retour arrière du navigateur ferme « Un minuteur » et laisse en cuisine', async () => {
    const { user, routeur } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    await gesture('Émince 3 oignons.')
    await expectBackCloses(routeur, async () => {
      await user.click(more())
      await user.click(await screen.findByRole('button', { name: 'Un minuteur' }))
      return screen.findByRole('dialog', { name: 'Un minuteur' })
    })
    expect(screen.getByRole('heading', { level: 2, name: 'Émince 3 oignons.' })).toBeInTheDocument()
  })

  it('se lance depuis « … » : l’API le reçoit avec l’identifiant tiré par l’écran, il rejoint « Pendant ce temps », la bulle le dit', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onTimer: (sent, change) => change('me', { timers: [yours(sent.id, sent.minutes)] }),
    })
    await gesture('Émince 3 oignons.')

    await startTimer(user, '8')

    await waitFor(() => expect(said()).toBe('C’est parti pour 8 min.'))
    expect(api.timersStarted).toEqual([{ body: { id: expect.stringMatching(UUID), minutes: 8 }, idempotencyKey: expect.any(String) }])
    const timers = screen.getByRole('list', { name: 'Pendant ce temps' })
    expect(within(timers).getByText('Minuteur')).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Un minuteur' })).not.toBeInTheDocument()
  })

  it('la bulle se tait quand il sonne : l’alarme a pris la parole', async () => {
    const { user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onTimer: (sent, change) => change('me', { timers: [yours(sent.id, sent.minutes)] }),
    })
    await gesture('Émince 3 oignons.')
    await startTimer(user, '1')
    await waitFor(() => expect(said()).toBe('C’est parti pour 1 min.'))

    await act(() => vi.advanceTimersByTimeAsync(60_000))

    expect(said()).toBe('')
  })

  it('« Vu » sur l’autre téléphone : la bulle se tait à la relecture suivante', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onTimer: (sent, change) => change('me', { timers: [yours(sent.id, sent.minutes)] }),
    })
    await gesture('Émince 3 oignons.')
    await startTimer(user, '10')
    await waitFor(() => expect(said()).toBe('C’est parti pour 10 min.'))

    api.change('me', { timers: [] })
    await act(() => vi.advanceTimersByTimeAsync(KITCHEN_POLL_MS))

    await waitFor(() => expect(said()).toBe(''))
  })

  it('renvoyé après une panne, c’est le même minuteur : même identifiant, même clé', async () => {
    let answers = 0
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onTimer: (sent, change) => {
        answers += 1
        if (answers === 1) return problem(503, 'indisponible')
        change('me', { timers: [yours(sent.id, sent.minutes)] })
      },
    })
    await gesture('Émince 3 oignons.')

    await startTimer(user, '8')

    await waitFor(() => expect(said()).toBe('C’est parti pour 8 min.'))
    const [first, second] = api.timersStarted
    expect(api.timersStarted).toHaveLength(2)
    expect(second).toEqual(first)
  })

  it.each(['2,5', '2.5', '8,0'])('« %s » minutes ne part pas : le champ demande un nombre entier', async (minutes) => {
    const { api, user } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    await gesture('Émince 3 oignons.')

    const sheet = await startTimer(user, minutes)

    expect(within(sheet).getByRole('alert')).toHaveTextContent('Un nombre entier de minutes, entre 1 et 600.')
    expect(api.timersStarted).toEqual([])
  })

  it.each(['0', '601', 'huit', ''])('« %s » minutes ne part pas : le champ dit quoi faire', async (minutes) => {
    const { api, user } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    await gesture('Émince 3 oignons.')

    const sheet = await startTimer(user, minutes)

    expect(within(sheet).getByRole('alert')).toHaveTextContent('Entre 1 et 600 minutes.')
    expect(within(sheet).getByRole('textbox', { name: 'Combien de minutes\u202f?' })).toHaveAttribute('aria-invalid', 'true')
    expect(api.timersStarted).toEqual([])
  })

  it('600 minutes, la borne, part', async () => {
    const { api, user } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    await gesture('Émince 3 oignons.')

    await startTimer(user, '600')

    await waitFor(() => expect(said()).toBe('C’est parti pour 10 h.'))
    expect(api.timersStarted.map(({ body }) => body.minutes)).toEqual([600])
  })

  it('dix minuteurs tournent déjà : la bulle dit d’en sortir un', async () => {
    const { user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onTimer: () => problem(409, 'trop_de_minuteurs'),
    })
    await gesture('Émince 3 oignons.')

    await startTimer(user, '8')

    await waitFor(() => expect(said()).toBe('Dix minuteurs tournent déjà : sors-en un d’abord.'))
  })

  it('un refus inattendu : la bulle dit qu’il n’est pas lancé', async () => {
    const { user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onTimer: () => problem(409, 'session_etat_incompatible'),
    })
    await gesture('Émince 3 oignons.')

    await startTimer(user, '8')

    await waitFor(() => expect(said()).toBe('Ton minuteur n’est pas lancé. Réessaie.'))
  })

  it('sans réseau, il ne se propose pas : il ne partirait pas', async () => {
    const { user } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    await gesture('Émince 3 oignons.')
    await user.click(more())
    const actions = await screen.findByRole('dialog', { name: 'En cuisine' })
    expect(within(actions).getByRole('button', { name: 'Un minuteur' })).toBeInTheDocument()

    act(() => onlineManager.setOnline(false))

    expect(within(actions).getByRole('button', { name: 'On partage cet écran' })).toBeInTheDocument()
    expect(within(actions).queryByRole('button', { name: 'Un minuteur' })).not.toBeInTheDocument()
  })

  it('sa feuille et les replis de l’appareil passent axe', async () => {
    const { user, container } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    await gesture('Émince 3 oignons.')
    await user.click(more())
    await user.click(await screen.findByRole('button', { name: 'Un minuteur' }))
    await screen.findByRole('dialog', { name: 'Un minuteur' })

    expect(await verifieAxe(container)).toEqual([])
  })
})

type Lock = { released: boolean; release: () => Promise<void> }

/** Un navigateur qui sait garder l'écran allumé ; `request` dit ce qu'il répond. */
function wakeLock(request: () => Promise<Lock>) {
  Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true })
  onTestFinished(() => {
    Reflect.deleteProperty(navigator, 'wakeLock')
  })
}

/** Un appareil qui sait recevoir une notification, avec cette permission et, ou non, un abonnement de ce navigateur. */
function push(permission: NotificationPermission, subscribed: boolean) {
  vi.stubGlobal('Notification', { permission })
  // La coque réconcilie l'abonnement d'un navigateur qui les a permises : coupées côté serveur, elle s'arrête là.
  server.use(http.get(`${API}/push-config`, () => HttpResponse.json({ enabled: false, public_key: null })))
  vi.stubGlobal('PushManager', class {})
  const subscription = subscribed ? {} : null
  Object.defineProperty(navigator, 'serviceWorker', {
    value: { getRegistration: () => Promise.resolve({ pushManager: { getSubscription: () => Promise.resolve(subscription) } }) },
    configurable: true,
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
    Reflect.deleteProperty(navigator, 'serviceWorker')
  })
}

describe('les replis de l’appareil (§ 19)', () => {
  it('sans écran gardé allumé ni notification possible, l’écran le dit, une ligne chacun', async () => {
    open({ screens: { me: kitchen({ current: card('c1') }) } })
    await gesture('Émince 3 oignons.')

    expect(await screen.findAllByText(KEEP_SCREEN_ON)).toHaveLength(1)
    expect(screen.getAllByText(KEEP_POPOTE_OPEN)).toHaveLength(1)
  })

  it('l’écran gardé allumé ne dit rien, ni pendant la demande, ni après', async () => {
    let grant: (lock: Lock) => void = () => undefined
    wakeLock(() => new Promise((resolve) => (grant = resolve)))
    open({ screens: { me: kitchen({ current: card('c1') }) } })
    await gesture('Émince 3 oignons.')

    expect(screen.queryByText(KEEP_SCREEN_ON)).not.toBeInTheDocument()
    grant({ released: false, release: () => Promise.resolve() })
    await vi.advanceTimersByTimeAsync(0)
    expect(screen.queryByText(KEEP_SCREEN_ON)).not.toBeInTheDocument()
  })

  it('le navigateur refuse de garder l’écran allumé : la ligne le dit', async () => {
    wakeLock(() => Promise.reject(new DOMException('économie d’énergie', 'NotAllowedError')))
    open({ screens: { me: kitchen({ current: card('c1') }) } })
    await gesture('Émince 3 oignons.')

    expect(await screen.findByText(KEEP_SCREEN_ON)).toBeInTheDocument()
  })

  it('les notifications permises et ce navigateur abonné : rien à dire', async () => {
    push('granted', true)
    open({ screens: { me: kitchen({ current: card('c1') }) } })
    await gesture('Émince 3 oignons.')
    await vi.advanceTimersByTimeAsync(0)

    expect(screen.queryByText(KEEP_POPOTE_OPEN)).not.toBeInTheDocument()
  })

  it.each([
    ['permises, mais ce navigateur n’est pas abonné', 'granted', false],
    ['pas encore demandées', 'default', true],
    ['refusées', 'denied', true],
  ] as const)('les notifications %s : l’écran dit de garder Popote ouverte', async (_, permission, subscribed) => {
    push(permission, subscribed)
    open({ screens: { me: kitchen({ current: card('c1') }) } })
    await gesture('Émince 3 oignons.')

    expect(await screen.findByText(KEEP_POPOTE_OPEN)).toBeInTheDocument()
  })
})
