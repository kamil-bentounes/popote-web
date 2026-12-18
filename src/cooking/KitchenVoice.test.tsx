import { onlineManager } from '@tanstack/react-query'
import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { HANDS_FREE_CHANNEL } from '../api/ressources/preferences'
import { verifieAxe } from '../test/axe'
import { API, fakeCooking, mount, problem, SAM as ME, session, sessionId } from '../test/cooking'
import { LEA_ID, SAM_ID } from '../test/foyer'
import { card, CURRY, fakeKitchen, kitchen, LASAGNES, sheet, timer } from '../test/kitchen'
import { FakeLocks } from '../test/locks'
import { FakeRecognition } from '../test/recognition'
import { DESKTOP, setViewport } from '../test/viewport'
import { ringAlarm } from './alarmSound'
import { handsFreeTabLock } from './useHandsFreeLease'

// « Maintenir pour parler » et mains libres (§ 11.5), sur le VRAI arbre de routes : seuls l'API, la reconnaissance, la voix et le son de
// l'appareil sont simulés.
vi.mock('./alarmSound', () => ({ ringAlarm: vi.fn<() => void>(), unlockAlarmSound: vi.fn<() => void>() }))
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
/** Ce que la fausse API a répondu à l'écoute mains libres, dans l'ordre. */
let leaseAnswers: string[] = []
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  onlineManager.setOnline(true)
  FakeRecognition.all = []
  vi.stubGlobal('webkitSpeechRecognition', FakeRecognition)
  server.use(http.get(`${API}/me`, () => HttpResponse.json(ME)))
  leaseAnswers = []
  server.events.on('response:mocked', ({ request }) => {
    if (new URL(request.url).pathname.endsWith('/hands-free')) leaseAnswers.push(request.method)
  })
})
afterEach(async () => {
  // Quitter l'écran rend l'écoute après coup : sa libération finit dans son test, et non sous les fausses réponses du suivant.
  cleanup()
  await vi.waitFor(() => {
    if (leaseAnswers.at(-1) === 'POST') throw new Error('L’écoute n’est pas encore rendue.')
  })
  server.events.removeAllListeners()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  server.resetHandlers()
})
afterAll(() => server.close())

const ID = sessionId(1)
const HOLD = 'Maintenir pour parler'
const NOT_UNDERSTOOD = 'Je n’ai pas compris. Dis par exemple « c’est fait », « répète » ou « pause ».'
const OPEN = 'Micro ouvert'
const CONSENT =
  'Ton appareil écoute tant que cet écran est ouvert, et son service de dictée peut recevoir ce qu’il entend. Popote, elle, n’en garde rien.'
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1'
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36'

/** La voix de l'appareil ; `spoken` garde ce qu'elle a dit. */
function deviceVoice() {
  const spoken: string[] = []
  vi.stubGlobal(
    'SpeechSynthesisUtterance',
    class {
      lang = ''
      voice = null
      readonly text: string
      constructor(text: string) {
        this.text = text
      }
    },
  )
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => [],
    cancel: () => undefined,
    speak: ({ text }: { text: string }) => spoken.push(text.replace(/\s+/g, ' ')),
  })
  return spoken
}

function open(script: Parameters<typeof fakeKitchen>[1], { speakReplies = false, handsFree = false } = {}) {
  fakeCooking(server, [
    session(1, {
      state: 'cooking',
      recipes: [
        { recipe_id: CURRY, title: 'Curry', image_id: null, servings: 4, recipe_servings: 4 },
        { recipe_id: LASAGNES, title: 'Lasagnes', image_id: null, servings: 6, recipe_servings: 6 },
      ],
    }),
  ])
  const handsFreeWrites: unknown[] = []
  server.use(
    http.get(`${API}/me/preferences`, () => HttpResponse.json({ person: { speak_replies: speakReplies }, device: { hands_free: handsFree } })),
    http.put(`${API}/me/device-preferences/hands_free`, async ({ request }) => {
      const change = (await request.json()) as { enabled: boolean }
      handsFreeWrites.push(change)
      return HttpResponse.json({ key: 'hands_free', ...change })
    }),
  )
  const api = fakeKitchen(server, script)
  const mounted = mount(`/cuisiner/session/${ID}/cuisine`)
  const { user } = mounted

  /** Garder le doigt sur le micro, dire sa phrase, lâcher : le navigateur finit d'écouter. */
  const talk = async (heard: string) => {
    const microphone = await screen.findByRole('button', { name: HOLD })
    await user.pointer({ keys: '[TouchA>]', target: microphone })
    const recognition = latest()
    recognition.hear(heard)
    await user.pointer({ keys: '[/TouchA]', target: microphone })
    recognition.end()
    return recognition
  }
  return { api, talk, handsFreeWrites, ...mounted }
}

const latest = () => {
  const recognition = FakeRecognition.all.at(-1)
  if (recognition === undefined) throw new Error('le micro n’écoute pas')
  return recognition
}
const gesture = (name: string) => screen.findByRole('heading', { level: 2, name })
const said = () => screen.getByRole('status', { name: 'Popote' }).textContent?.replace(/\s+/g, ' ').trim()

describe('maintenir pour parler', () => {
  it('le micro n’écoute que pendant l’appui, en français ; « Popote, c’est fait » fait l’étape comme « Fait », sans lire la suivante', async () => {
    const spoken = deviceVoice()
    const { api, user } = open(
      {
        screens: { me: kitchen({ current: card('c1') }) },
        onGesture: (_, change) => change('me', { current: card('c2', { text: 'Rince le riz.' }) }),
      },
      { speakReplies: true },
    )
    const microphone = await screen.findByRole('button', { name: HOLD })
    expect(FakeRecognition.all).toEqual([])

    await user.pointer({ keys: '[TouchA>]', target: microphone })
    const recognition = latest()
    expect(recognition).toMatchObject({ state: 'listening', lang: 'fr-FR', continuous: false, interimResults: false })
    recognition.hear('Popote, c’est fait.')
    expect(api.gestures).toEqual([])
    await user.pointer({ keys: '[/TouchA]', target: microphone })
    expect(recognition.state).toBe('stopped')
    recognition.end()

    await gesture('Rince le riz.')
    expect(api.gestures).toEqual([expect.objectContaining({ kind: 'done', target_id: 'c1', cook_id: null })])
    expect(spoken).toEqual([])
  })

  it('une demande par appui : un second doigt n’ouvre pas une seconde écoute, une phrase entendue juste après le lâcher compte', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onGesture: (_, change) => change('me', { current: card('c2', { text: 'Rince le riz.' }) }),
    })
    const microphone = await screen.findByRole('button', { name: HOLD })
    await user.pointer({ keys: '[TouchA>]', target: microphone })
    await user.pointer({ keys: '[TouchB>]', target: microphone })
    expect(FakeRecognition.all).toHaveLength(1)
    await user.pointer({ keys: '[/TouchB]', target: microphone })
    expect(latest().state).toBe('listening')
    await user.pointer({ keys: '[/TouchA]', target: microphone })
    expect(latest().state).toBe('stopped')

    latest().hear('c’est fait')
    latest().end()
    await gesture('Rince le riz.')
    expect(api.gestures).toHaveLength(1)

    await user.pointer({ keys: '[TouchA>]', target: microphone })
    expect(FakeRecognition.all).toHaveLength(2)
  })

  it('au clavier ou au lecteur d’écran, un appui ouvre l’écoute, qui se ferme seule après la phrase', async () => {
    const { api, user } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    ;(await screen.findByRole('button', { name: HOLD })).focus()
    await user.keyboard('{Enter}')
    expect(FakeRecognition.all).toHaveLength(1)
    latest().hear('pause')
    latest().end()
    await screen.findByRole('region', { name: 'La pause' })
    expect(api.pauses).toHaveLength(1)
  })

  it('« répète » : la bulle redit le geste en cours, et la voix de l’appareil le dit quand « Popote parle »', async () => {
    const spoken = deviceVoice()
    const { talk } = open({ screens: { me: kitchen({ current: card('c1', { text: 'Émince 3 oignons.' }) }) } }, { speakReplies: true })
    await talk('Popote, répète')
    await expect.poll(said).toBe('Émince 3 oignons.')
    expect(spoken).toEqual(['Émince 3 oignons.'])
  })

  it('« répète » sans « Popote parle » : la bulle seule', async () => {
    const spoken = deviceVoice()
    const { talk } = open({ screens: { me: kitchen({ current: card('c1', { text: 'Émince 3 oignons.' }) }) } })
    await talk('répète')
    await expect.poll(said).toBe('Émince 3 oignons.')
    expect(spoken).toEqual([])
  })

  it('« combien de lait de coco ? » : la quantité de la fiche, aux parts de la session, d’abord dans les recettes de la carte ; une fiche sans parts, sa quantité seule', async () => {
    const spoken = deviceVoice()
    const coconut = (quantity: number) => ({
      rank: 2,
      text: 'lait de coco',
      name: 'lait de coco',
      quantity,
      unit: 'cl',
      state: 'recognized' as const,
      food: { id: 'a2', name: 'Lait de coco ou crème de coco', everyday_name: 'lait de coco' },
    })
    const { api, talk } = open(
      {
        screens: { me: kitchen({ current: card('c1', { recipe_ids: [LASAGNES] }) }) },
        sheets: [
          {
            ...sheet(CURRY, 'Curry', [coconut(40), { ...coconut(200), text: 'farine', name: 'farine', unit: 'g', food: { id: 'a3', name: 'Farine de blé tendre ou froment T55', everyday_name: 'farine' } }]),
            servings: null,
          },
          { ...sheet(LASAGNES, 'Lasagnes', [coconut(60)]), servings: 6 },
        ],
      },
      { speakReplies: true },
    )
    await talk('Popote, combien de lait de coco ?')
    await expect.poll(said).toBe('60 cl, pour 6 parts.')
    expect(api.sheetReads).toEqual([`${LASAGNES}?servings=6`])
    expect(spoken).toEqual(['60 cl, pour 6 parts.'])

    await talk('combien de farine')
    await expect.poll(said).toBe('200 g.')

    await talk('combien de beurre')
    await expect.poll(said).toBe('Je ne trouve pas cet ingrédient dans les recettes.')
    expect([...api.sheetReads].sort()).toEqual([`${CURRY}?servings=4`, `${LASAGNES}?servings=6`])
  })

  it('« combien de sel ? » : un ingrédient sans quantité le dit ; une fiche qui ne se lit pas aussi', async () => {
    const butter = { id: 'a4', name: 'Beurre à 82% MG, doux', everyday_name: 'beurre' }
    const { talk } = open({
      screens: { me: kitchen({ current: card('c1', { recipe_ids: [CURRY] }) }) },
      sheets: [
        sheet(CURRY, 'Curry', [
          { rank: 1, text: 'sel', name: 'sel', quantity: null, unit: null, state: 'seasoning', food: null },
          { rank: 2, text: 'du beurre', name: 'beurre', quantity: null, unit: null, state: 'no_quantity', food: butter },
        ]),
      ],
    })
    await talk('combien de sel')
    await expect.poll(said).toBe('Sel : la recette ne dit pas combien.')

    await talk('combien de beurre')
    await expect.poll(said).toBe('Beurre : la recette ne dit pas combien.')

    await talk('combien de bœuf')
    await expect.poll(said).toBe('Les ingrédients ne se lisent pas pour l’instant.')
  })

  it('« un minuteur de 8 minutes » le lance comme « Un minuteur » ; hors des bornes, rien ne part', async () => {
    const { api, talk } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    await talk('Popote, un minuteur de 8 minutes')
    await expect.poll(said).toBe('C’est parti pour 8 min.')
    expect(api.timersStarted.map(({ body }) => body.minutes)).toEqual([8])

    await talk('un minuteur de 0 minute')
    await expect.poll(said).toBe('Entre 1 et 600 minutes.')
    expect(api.timersStarted).toHaveLength(1)
  })

  it('sans réseau, un minuteur ne part pas, et la bulle le dit', async () => {
    const { api, talk } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    await screen.findByRole('button', { name: HOLD })
    act(() => onlineManager.setOnline(false))
    await talk('un minuteur de 8 minutes')
    await expect.poll(said).toBe('Sans réseau, pas de minuteur à la demande.')
    expect(api.timersStarted).toEqual([])
  })

  it('« il reste combien au four ? » : le reste du premier minuteur du four ; sans minuteur au four, elle le dit', async () => {
    const { talk } = open({
      screens: {
        me: kitchen({
          current: card('c1'),
          timersIn: [timer('t1', 20 * 60_000), timer('t2', 11 * 60_000 + 30_000), timer('t3', 3 * 60_000, { appliance: 'plaques' })],
        }),
      },
    })
    await talk('Popote, il reste combien au four ?')
    await expect.poll(said).toBe('Encore 12 min pour le four.')

    await talk('il reste combien ?')
    await expect.poll(said).toBe('Encore 3 min pour les plaques.')

    await talk('il reste combien à l’autocuiseur')
    await expect.poll(said).toBe('Aucun minuteur ne tourne pour l’autocuiseur.')
  })

  it('« pause » met en pause ; ensuite, « c’est fait » et « pause » ne font rien, et la bulle le dit', async () => {
    const { api, talk } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    await talk('pause')
    await screen.findByRole('region', { name: 'La pause' })
    expect(api.pauses).toHaveLength(1)

    await talk('c’est fait')
    await expect.poll(said).toBe('Pas d’étape à finir pour l’instant.')
    await talk('pause')
    await expect.poll(said).toBe('C’est déjà en pause.')
    expect(api.gestures).toEqual([])
    expect(api.pauses).toHaveLength(1)
  })

  it('« annule » annule le dernier « Fait », comme « Annuler » ; sans « Fait » à annuler, elle le dit', async () => {
    const { api, talk } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onGesture: (_, change) => change('me', { current: card('c2', { text: 'Rince le riz.' }) }),
      onCancellation: (_, change) => change('me', { current: card('c1') }),
    })
    await talk('annule')
    await expect.poll(said).toBe('Rien à annuler.')
    expect(api.cancellations).toEqual([])

    await talk('c’est fait')
    await gesture('Rince le riz.')
    await talk('Popote, annule')
    await expect.poll(said).toBe('Ton « Fait » est annulé.')
    expect(api.cancellations).toEqual([api.gestures[0]?.key])
  })

  it('« annule » quand l’étape qui attendait le « Fait » est déjà donnée : « Trop tard… », sans rien envoyer', async () => {
    const { api, talk } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onGesture: (_, change) => change('me', { current: card('c2', { text: 'Rince le riz.' }), undoable_dones: [] }),
    })
    await talk('c’est fait')
    await gesture('Rince le riz.')

    await talk('Popote, annule')

    await expect.poll(said).toBe('Trop tard pour annuler : la suite est déjà donnée.')
    expect(api.cancellations).toEqual([])
  })

  it('aucune phrase n’arrête la session, ne retire ni ne supprime : rien ne part, et la bulle dit les phrases comprises', async () => {
    const { api, talk } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    for (const heard of ['Popote, arrête la session', 'supprime la recette', 'termine quand même']) {
      await talk(heard)
      await expect.poll(said).toBe(NOT_UNDERSTOOD)
    }
    expect(api.gestures).toEqual([])
    expect(api.stops).toEqual([])
    expect(api.forcedFinishes).toEqual([])
    expect(api.stopPreviews).toEqual([])
    expect(screen.getByRole('heading', { level: 2, name: 'Émince 3 oignons.' })).toBeInTheDocument()
  })

  it('aucun montant n’est dit : une question d’argent n’est pas comprise', async () => {
    const spoken = deviceVoice()
    const { talk } = open(
      {
        screens: { me: kitchen({ current: card('c1') }) },
        sheets: [sheet(CURRY, 'Curry', []), sheet(LASAGNES, 'Lasagnes', [])],
      },
      { speakReplies: true },
    )
    await talk('combien ça coûte')
    await expect.poll(said).toBe(NOT_UNDERSTOOD)
    await talk('combien d’euros')
    await expect.poll(said).toBe('Je ne trouve pas cet ingrédient dans les recettes.')
    expect(spoken.length).toBeGreaterThan(0)
    expect(spoken.join(' ')).not.toMatch(/€|euro|\d+,\d\d/i)
  })

  it('le micro refusé, ou rien d’entendu : la bulle le dit, et rien ne part', async () => {
    const { api, user } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    const microphone = await screen.findByRole('button', { name: HOLD })

    await user.pointer({ keys: '[TouchA>]', target: microphone })
    latest().fail('not-allowed')
    latest().end()
    await expect.poll(said).toBe('Le micro est refusé. Autorise-le dans les réglages du navigateur, ou fais-le au doigt.')
    await user.pointer({ keys: '[/TouchA]', target: microphone })

    await user.pointer({ keys: '[TouchA>]', target: microphone })
    await user.pointer({ keys: '[/TouchA]', target: microphone })
    latest().fail('no-speech')
    latest().end()
    await expect.poll(said).toBe('Je n’ai rien entendu. Garde le doigt sur le micro pendant que tu parles.')

    await user.pointer({ keys: '[TouchA>]', target: microphone })
    await user.pointer({ keys: '[/TouchA]', target: microphone })
    latest().fail('network')
    latest().end()
    await expect.poll(said).toBe('Je n’ai pas pu écouter. Réessaie, ou fais-le au doigt.')
    expect(api.gestures).toEqual([])
  })

  it('quitter l’écran coupe le micro : ce qu’il entend ensuite ne fait rien', async () => {
    const { api, user, routeur } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    await user.pointer({ keys: '[TouchA>]', target: await screen.findByRole('button', { name: HOLD }) })
    const recognition = latest()

    await act(() => routeur.navigate({ to: '/cuisiner' }))
    expect(recognition.state).toBe('aborted')
    recognition.hear('c’est fait')
    recognition.end()
    expect(api.gestures).toEqual([])
  })

  it('l’appli qui passe derrière une autre coupe le micro', async () => {
    const { api, user } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    await user.pointer({ keys: '[TouchA>]', target: await screen.findByRole('button', { name: HOLD }) })
    const recognition = latest()

    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    act(() => document.dispatchEvent(new Event('visibilitychange')))
    expect(recognition.state).toBe('aborted')
    recognition.hear('c’est fait')
    recognition.end()
    await screen.findByRole('button', { name: HOLD })
    expect(api.gestures).toEqual([])
    expect(said()).toBe('')
  })

  it('sans reconnaissance de la parole, le micro n’existe pas ; la barre reste, une seule', async () => {
    vi.stubGlobal('webkitSpeechRecognition', undefined)
    open({ screens: { me: kitchen({ current: card('c1') }) } })
    await gesture('Émince 3 oignons.')
    expect(screen.queryByRole('button', { name: HOLD })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Parler' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Parle-moi, ou écris' })).toHaveLength(1)
  })

  it('la barre de la cuisine n’a qu’un micro, et l’écran passe axe', async () => {
    const { container } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    await gesture('Émince 3 oignons.')
    expect(screen.getAllByRole('button', { name: /Parle-moi/ })).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Parler' })).not.toBeInTheDocument()
    expect(await verifieAxe(container)).toEqual([])
  })

  it('sur PC, la cuisine prend toute la largeur (spec Cuisiner § 15) : Popote y reste la barre, avec ce micro, sans colonne', async () => {
    setViewport(DESKTOP)
    open({ screens: { me: kitchen({ current: card('c1') }) } })
    await gesture('Émince 3 oignons.')
    expect(screen.getByRole('button', { name: 'Parle-moi, ou écris' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: HOLD })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Popote' })).not.toBeInTheDocument()
  })
})

describe('mains libres', () => {
  /** Ouvre « … », où se trouve l'interrupteur. */
  const actions = async (user: ReturnType<typeof open>['user']) => {
    await user.click(await screen.findByRole('button', { name: 'Plus d’actions' }))
    return screen.findByRole('dialog', { name: 'En cuisine' })
  }
  const listening = () => {
    const recognition = latest()
    expect(recognition.state).toBe('listening')
    return recognition
  }
  /** Les requêtes qui écrivent, depuis l'appel : une phrase qui ne s'adresse pas à Popote n'en fait partir aucune. */
  const writes = () => {
    const sent: string[] = []
    server.events.on('request:start', ({ request }) => {
      if (request.method !== 'GET') sent.push(`${request.method} ${new URL(request.url).pathname}`)
    })
    return sent
  }
  const shown = () => screen.findByRole('img', { name: OPEN })

  it('éteint au départ ; un appui l’allume, avec ce qu’il implique écrit une fois : le micro reste ouvert, le point rouge le dit', async () => {
    const { api, user, handsFreeWrites } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    await screen.findByRole('button', { name: HOLD })
    expect(FakeRecognition.all).toEqual([])
    expect(api.handsFree).toEqual([])
    expect(screen.queryByRole('img', { name: OPEN })).not.toBeInTheDocument()

    const handsFree = within(await actions(user)).getByRole('switch', { name: 'Mains libres' })
    await waitFor(() => expect(handsFree).toBeEnabled())
    expect(handsFree).not.toBeChecked()
    expect(handsFree).toHaveAccessibleDescription(CONSENT)
    await user.click(handsFree)
    await waitFor(() => expect(handsFree).toBeChecked())
    expect(handsFreeWrites).toEqual([{ enabled: true }])
    expect(listening()).toMatchObject({ lang: 'fr-FR', continuous: true, interimResults: false })
    await user.keyboard('{Escape}')
    expect(await shown()).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: HOLD })).not.toBeInTheDocument()

    await user.click(within(await actions(user)).getByRole('switch', { name: 'Mains libres' }))
    await waitFor(() => expect(latest().state).toBe('aborted'))
    expect(handsFreeWrites).toEqual([{ enabled: true }, { enabled: false }])
    await user.keyboard('{Escape}')
    expect(await screen.findByRole('button', { name: HOLD })).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: OPEN })).not.toBeInTheDocument()
    expect(FakeRecognition.all).toHaveLength(1)
    expect(api.handsFree).toEqual(['POST', 'DELETE'])
  })

  it('l’API qui refuse de l’allumer : la feuille le dit, et rien n’écoute', async () => {
    const { user } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    server.use(http.put(`${API}/me/device-preferences/hands_free`, () => problem(404, 'not_found')))
    const sheetOfActions = await actions(user)
    const handsFree = within(sheetOfActions).getByRole('switch', { name: 'Mains libres' })
    await waitFor(() => expect(handsFree).toBeEnabled())
    await user.click(handsFree)
    expect(await within(sheetOfActions).findByRole('alert')).not.toBeEmptyDOMElement()
    expect(handsFree).not.toBeChecked()
    expect(FakeRecognition.all).toEqual([])
  })

  it('une phrase sans « Popote » ne fait rien et ne part nulle part ; « Popote, c’est fait » finit l’étape, lit la suivante, et « Popote, annule » l’annule', async () => {
    const spoken = deviceVoice()
    const { api } = open(
      {
        screens: { me: kitchen({ current: card('c1') }) },
        onGesture: (_, change) => change('me', { current: card('c2', { text: 'Rince le riz.' }) }),
        onCancellation: (_, change) => change('me', { current: card('c1') }),
      },
      { handsFree: true },
    )
    await shown()
    const recognition = listening()
    const sent = writes()
    recognition.hear('c’est fait')
    recognition.hear('Je lui ai dit : Popote, c’est fait.')
    recognition.hear('répète')
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(sent).toEqual([])
    expect(said()).toBe('')
    expect(spoken).toEqual([])

    recognition.hear('Popote, c’est fait.')
    await gesture('Rince le riz.')
    expect(api.gestures).toEqual([expect.objectContaining({ kind: 'done', target_id: 'c1', cook_id: null })])
    await expect.poll(() => spoken).toEqual(['Rince le riz.'])

    recognition.hear('Popote, annule')
    await expect.poll(said).toBe('Ton « Fait » est annulé.')
    expect(api.cancellations).toEqual([api.gestures[0]?.key])
    expect(FakeRecognition.all).toEqual([recognition])
  })

  it('aucune phrase n’arrête la session ni ne supprime, aucun montant n’est dit ; la réponse est dite à voix haute', async () => {
    const spoken = deviceVoice()
    const { api } = open(
      { screens: { me: kitchen({ current: card('c1') }) }, sheets: [sheet(CURRY, 'Curry', []), sheet(LASAGNES, 'Lasagnes', [])] },
      { handsFree: true },
    )
    await shown()
    const heard = ['Popote, arrête la session', 'Popote, supprime la recette', 'Popote, retire les lasagnes', 'Popote, combien ça coûte']
    for (const [index, phrase] of heard.entries()) {
      latest().hear(phrase)
      await expect.poll(() => spoken).toHaveLength(index + 1)
    }
    expect(spoken).toEqual(heard.map(() => NOT_UNDERSTOOD))
    expect(said()).toBe(NOT_UNDERSTOOD)
    expect(api.gestures).toEqual([])
    expect(api.stops).toEqual([])
    expect(api.forcedFinishes).toEqual([])
    expect(api.stopPreviews).toEqual([])
    expect(screen.getByRole('heading', { level: 2, name: 'Émince 3 oignons.' })).toBeInTheDocument()
  })

  it('« Popote, c’est fait » pendant une alarme : l’étape est faite, l’alarme reste, le micro écoute toujours', async () => {
    const { api } = open(
      {
        screens: { me: kitchen({ current: card('c1'), timersIn: [timer('t1', 0)] }) },
        onGesture: (_, change) => change('me', { current: card('c2', { text: 'Rince le riz.' }) }),
      },
      { handsFree: true },
    )
    await screen.findByRole('dialog', { name: 'Un minuteur sonne' })
    expect(ringAlarm).toHaveBeenCalled()
    await shown()
    listening().hear('Popote, c’est fait')
    await expect.poll(() => api.gestures).toEqual([expect.objectContaining({ kind: 'done', target_id: 'c1' })])
    expect(screen.getByRole('dialog', { name: 'Un minuteur sonne' })).toBeInTheDocument()
    expect(FakeRecognition.all).toHaveLength(1)
    listening()
  })

  it('l’écoute ne se coupe pas d’elle-même : après une minute de silence elle écoute, et le navigateur qui s’arrête est relancé', async () => {
    open({ screens: { me: kitchen({ current: card('c1') }) } }, { handsFree: true })
    await shown()
    const first = listening()
    await act(() => vi.advanceTimersByTimeAsync(60_000))
    expect(first.state).toBe('listening')

    first.fail('no-speech')
    first.end()
    const second = listening()
    expect(second).not.toBe(first)
    // Sur un téléphone Android, l'écoute finit après chaque phrase.
    second.hear('Popote, répète')
    second.end()
    expect(listening()).not.toBe(second)
    await expect.poll(said).toBe('Émince 3 oignons.')
    expect(screen.getByRole('img', { name: OPEN })).toBeInTheDocument()
  })

  it('une écoute qui finit aussitôt, trois fois de suite, n’est pas relancée sans fin : elle s’arrête et le dit', async () => {
    open({ screens: { me: kitchen({ current: card('c1') }) } }, { handsFree: true })
    await shown()
    for (let attempt = 0; attempt < 3; attempt += 1) listening().end()
    await expect.poll(said).toBe('Je n’ai pas pu écouter. Réessaie, ou fais-le au doigt.')
    expect(FakeRecognition.all).toHaveLength(3)
    expect(screen.getByRole('button', { name: HOLD })).toBeInTheDocument()
  })

  it.each([
    ['not-allowed', 'Le micro est refusé. Autorise-le dans les réglages du navigateur, ou fais-le au doigt.'],
    ['network', 'Je n’ai pas pu écouter. Réessaie, ou fais-le au doigt.'],
  ])('une écoute en erreur « %s » s’arrête et le dit ; « maintenir pour parler » revient', async (error, phrase) => {
    open({ screens: { me: kitchen({ current: card('c1') }) } }, { handsFree: true })
    await shown()
    latest().fail(error)
    latest().end()
    await expect.poll(said).toBe(phrase)
    expect(FakeRecognition.all).toHaveLength(1)
    expect(screen.queryByRole('img', { name: OPEN })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: HOLD })).toBeInTheDocument()
  })

  it('l’appli derrière une autre coupe le micro et rend l’écoute, reprise à son retour ; quitter l’écran le coupe : ce qu’il entend ensuite ne fait rien', async () => {
    const { api, routeur } = open({ screens: { me: kitchen({ current: card('c1') }) } }, { handsFree: true })
    await shown()
    const first = listening()
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    act(() => document.dispatchEvent(new Event('visibilitychange')))
    expect(first.state).toBe('aborted')
    first.hear('Popote, c’est fait')
    first.end()
    expect(FakeRecognition.all).toHaveLength(1)
    await waitFor(() => expect(api.handsFree).toEqual(['POST', 'DELETE']))

    visibility.mockReturnValue('visible')
    act(() => document.dispatchEvent(new Event('visibilitychange')))
    await shown()
    const second = listening()
    expect(second).not.toBe(first)
    expect(api.handsFree).toEqual(['POST', 'DELETE', 'POST'])

    await act(() => routeur.navigate({ to: '/cuisiner' }))
    expect(second.state).toBe('aborted')
    second.hear('Popote, c’est fait')
    second.end()
    expect(FakeRecognition.all).toHaveLength(2)
    expect(api.gestures).toEqual([])
  })

  it.each([
    ['un iPhone', IPHONE],
    ['un téléphone Android', ANDROID],
  ])('sur %s, où l’essai du socle a échoué, il n’existe pas : « maintenir pour parler » seul', async (_, userAgent) => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
    const { user } = open({ screens: { me: kitchen({ current: card('c1') }) } }, { handsFree: true })
    const sheetOfActions = await actions(user)
    expect(within(sheetOfActions).queryByRole('switch', { name: 'Mains libres' })).not.toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(await screen.findByRole('button', { name: HOLD })).toBeInTheDocument()
    expect(FakeRecognition.all).toEqual([])
    expect(screen.queryByRole('img', { name: OPEN })).not.toBeInTheDocument()
  })

  it('sans reconnaissance de la parole, ni interrupteur ni micro', async () => {
    vi.stubGlobal('webkitSpeechRecognition', undefined)
    const { user } = open({ screens: { me: kitchen({ current: card('c1') }) } }, { handsFree: true })
    const sheetOfActions = await actions(user)
    expect(within(sheetOfActions).queryByRole('switch', { name: 'Mains libres' })).not.toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('img', { name: OPEN })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: HOLD })).not.toBeInTheDocument()
  })

  it('cet appareil prend l’écoute de la session avant d’ouvrir le micro, la reprend toutes les 20 s, et la rend en quittant l’écran', async () => {
    let grant = () => {}
    const granted = new Promise<void>((resolve) => {
      grant = resolve
    })
    const { api, routeur } = open(
      { screens: { me: kitchen({ current: card('c1') }) }, onHandsFree: async (method) => void (method === 'POST' && (await granted)) },
      { handsFree: true },
    )
    await waitFor(() => expect(api.handsFree).toEqual(['POST']))
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(FakeRecognition.all).toEqual([])
    expect(screen.getByRole('button', { name: HOLD })).toBeInTheDocument()

    grant()
    await shown()
    const recognition = listening()
    await act(() => vi.advanceTimersByTimeAsync(20_000))
    expect(api.handsFree).toEqual(['POST', 'POST'])
    expect(recognition.state).toBe('listening')

    await act(() => routeur.navigate({ to: '/cuisiner' }))
    expect(recognition.state).toBe('aborted')
    await waitFor(() => expect(api.handsFree).toEqual(['POST', 'POST', 'DELETE']))
    await act(() => vi.advanceTimersByTimeAsync(60_000))
    expect(api.handsFree).toEqual(['POST', 'POST', 'DELETE'])
  })

  it.each([
    ['Léa, sur son téléphone,', LEA_ID, 'Léa écoute déjà sur son téléphone.'],
    ['mon compte, sur un autre appareil,', SAM_ID, 'Tu écoutes déjà sur un autre appareil.'],
  ])('%s écoute déjà : le micro reste fermé, la bulle le dit et « maintenir pour parler » reste ; libérée, l’écoute s’ouvre ici', async (_, listener, phrase) => {
    let taken = true
    const { api } = open(
      {
        screens: { me: kitchen({ current: card('c1') }) },
        onHandsFree: (method) => (method === 'POST' && taken ? problem(409, 'mains_libres_prises', { listener: { person_id: listener, mine: false } }) : undefined),
      },
      { handsFree: true },
    )
    await expect.poll(said).toBe(phrase)
    expect(FakeRecognition.all).toEqual([])
    expect(screen.getByRole('button', { name: HOLD })).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: OPEN })).not.toBeInTheDocument()

    taken = false
    await act(() => vi.advanceTimersByTimeAsync(20_000))
    await shown()
    listening()
    expect(api.handsFree).toEqual(['POST', 'POST'])
  })

  /** Les onglets de ce navigateur, qui se passent l'écoute de la session. */
  const browserTabs = () => {
    const locks = new FakeLocks()
    vi.spyOn(navigator, 'locks', 'get').mockReturnValue(locks as unknown as LockManager)
    return { otherTab: () => locks.otherTab(handsFreeTabLock(ID)) }
  }

  it('un autre onglet de ce navigateur écoute déjà : aucune prise ne part, le micro reste fermé, la bulle le dit et « maintenir pour parler » reste ; l’autre onglet fermé, l’écoute s’ouvre ici', async () => {
    const other = browserTabs().otherTab()
    await other.granted
    const { api } = open({ screens: { me: kitchen({ current: card('c1') }) } }, { handsFree: true })
    await act(() => vi.advanceTimersByTimeAsync(2_000))
    await expect.poll(said).toBe('Tu écoutes déjà sur un autre appareil.')
    await act(() => vi.advanceTimersByTimeAsync(20_000))
    expect(api.handsFree).toEqual([])
    expect(FakeRecognition.all).toEqual([])
    expect(screen.getByRole('button', { name: HOLD })).toBeInTheDocument()

    other.release()
    await shown()
    listening()
    expect(api.handsFree).toEqual(['POST'])
  })

  it('l’onglet qu’on quitte pour celui-ci lui passe l’écoute en rendant la sienne : elle s’ouvre ici, sans dire qu’elle est prise ailleurs', async () => {
    const other = browserTabs().otherTab()
    await other.granted
    const { api } = open({ screens: { me: kitchen({ current: card('c1') }) } }, { handsFree: true })
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(api.handsFree).toEqual([])

    other.release()
    await shown()
    listening()
    await act(() => vi.advanceTimersByTimeAsync(2_000))
    expect(said()).not.toBe('Tu écoutes déjà sur un autre appareil.')
  })

  it('mains libres éteint dans l’onglet qui écoute l’éteint dans celui-ci, qui attendait son tour : aucune prise ne part, le micro reste fermé', async () => {
    const other = browserTabs().otherTab()
    await other.granted
    const { api } = open({ screens: { me: kitchen({ current: card('c1') }) } }, { handsFree: true })
    await act(() => vi.advanceTimersByTimeAsync(2_000))
    await expect.poll(said).toBe('Tu écoutes déjà sur un autre appareil.')

    const otherTabPreferences = new BroadcastChannel(HANDS_FREE_CHANNEL)
    otherTabPreferences.postMessage(false)
    otherTabPreferences.close()
    await act(() => vi.advanceTimersByTimeAsync(100))
    other.release()
    await act(() => vi.advanceTimersByTimeAsync(45_000))
    expect(api.handsFree).toEqual([])
    expect(FakeRecognition.all).toEqual([])
    expect(screen.getByRole('button', { name: HOLD })).toBeInTheDocument()
  })

  it('l’autre onglet rend l’écoute en éteignant mains libres : la bulle ne dit plus qu’on écoute ailleurs', async () => {
    const other = browserTabs().otherTab()
    await other.granted
    open({ screens: { me: kitchen({ current: card('c1') }) } }, { handsFree: true })
    await act(() => vi.advanceTimersByTimeAsync(2_000))
    await expect.poll(said).toBe('Tu écoutes déjà sur un autre appareil.')

    const otherTabPreferences = new BroadcastChannel(HANDS_FREE_CHANNEL)
    otherTabPreferences.postMessage(false)
    otherTabPreferences.close()
    await act(() => vi.advanceTimersByTimeAsync(100))
    other.release()
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(said()).not.toContain('écoutes déjà')
  })

  it('cet onglet passé derrière un autre ne lui passe l’écoute qu’après la réponse de sa libération, qui sinon rendrait le bail repris', async () => {
    const tabs = browserTabs()
    let answer = () => {}
    const answered = new Promise<void>((resolve) => {
      answer = resolve
    })
    const order: string[] = []
    open(
      {
        screens: { me: kitchen({ current: card('c1') }) },
        onHandsFree: async (method) => {
          if (method === 'DELETE') await answered
          order.push(method)
        },
      },
      { handsFree: true },
    )
    await shown()
    const other = tabs.otherTab()
    void other.granted.then(() => order.push('l’autre onglet'))
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    act(() => document.dispatchEvent(new Event('visibilitychange')))
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(order).toEqual(['POST'])

    answer()
    await waitFor(() => expect(order).toEqual(['POST', 'DELETE', 'l’autre onglet']))
    other.release()
  })

  it('une reprise que Léa a prise entre-temps ferme le micro, et la bulle le dit', async () => {
    let taken = false
    open(
      {
        screens: { me: kitchen({ current: card('c1') }) },
        onHandsFree: (method) => (method === 'POST' && taken ? problem(409, 'mains_libres_prises', { listener: { person_id: LEA_ID, mine: false } }) : undefined),
      },
      { handsFree: true },
    )
    await shown()
    const recognition = listening()
    taken = true
    await act(() => vi.advanceTimersByTimeAsync(20_000))
    await expect.poll(said).toBe('Léa écoute déjà sur son téléphone.')
    expect(recognition.state).toBe('aborted')
    expect(screen.getByRole('button', { name: HOLD })).toBeInTheDocument()
  })

  it('Léa rend l’écoute : elle s’ouvre ici à la reprise suivante, et la bulle ne dit plus que Léa écoute', async () => {
    let taken = true
    open(
      {
        screens: { me: kitchen({ current: card('c1') }) },
        onHandsFree: (method) => (method === 'POST' && taken ? problem(409, 'mains_libres_prises', { listener: { person_id: LEA_ID, mine: false } }) : undefined),
      },
      { handsFree: true },
    )
    await expect.poll(said).toBe('Léa écoute déjà sur son téléphone.')

    taken = false
    await act(() => vi.advanceTimersByTimeAsync(20_000))
    await shown()
    expect(said()).not.toContain('écoute déjà')
  })

  it('une reprise sans réseau garde le micro ouvert ; deux de suite le ferment, jusqu’à la prochaine prise réussie', async () => {
    let down = false
    const { api } = open(
      {
        screens: { me: kitchen({ current: card('c1') }) },
        onHandsFree: (method) => (method === 'POST' && down ? HttpResponse.error() : undefined),
      },
      { handsFree: true },
    )
    await shown()
    const first = listening()
    down = true
    await act(() => vi.advanceTimersByTimeAsync(20_000))
    expect(first.state).toBe('listening')
    await act(() => vi.advanceTimersByTimeAsync(20_000))
    await waitFor(() => expect(first.state).toBe('aborted'))
    expect(screen.getByRole('button', { name: HOLD })).toBeInTheDocument()

    down = false
    await act(() => vi.advanceTimersByTimeAsync(20_000))
    await shown()
    expect(listening()).not.toBe(first)
    expect(api.handsFree).toEqual(['POST', 'POST', 'POST', 'POST'])
  })

  it('quitter l’écran pendant une prise rend l’écoute après sa réponse, jamais avant : elle ne reste pas prise', async () => {
    let answer = () => {}
    const answered = new Promise<void>((resolve) => {
      answer = resolve
    })
    const order: string[] = []
    const { api, routeur } = open(
      {
        screens: { me: kitchen({ current: card('c1') }) },
        onHandsFree: async (method) => {
          if (method === 'POST') await answered
          order.push(method)
        },
      },
      { handsFree: true },
    )
    await waitFor(() => expect(api.handsFree).toEqual(['POST']))
    await act(() => routeur.navigate({ to: '/cuisiner' }))
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(api.handsFree).toEqual(['POST'])

    answer()
    await waitFor(() => expect(order).toEqual(['POST', 'DELETE']))
    expect(FakeRecognition.all).toEqual([])
  })

  it('micro ouvert, l’écran passe axe', async () => {
    const { container } = open({ screens: { me: kitchen({ current: card('c1') }) } }, { handsFree: true })
    await shown()
    expect(await verifieAxe(container)).toEqual([])
  })
})
