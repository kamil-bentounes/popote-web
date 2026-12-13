import { onlineManager } from '@tanstack/react-query'
import { act, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { verifieAxe } from '../test/axe'
import { API, fakeCooking, mount, SAM as ME, session, sessionId } from '../test/cooking'
import { card, CURRY, fakeKitchen, kitchen, LASAGNES, sheet, timer } from '../test/kitchen'
import { DESKTOP, setViewport } from '../test/viewport'

// « Maintenir pour parler » (§ 11.5), sur le VRAI arbre de routes : seuls l'API, la reconnaissance et la voix de l'appareil sont simulées.
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  onlineManager.setOnline(true)
  FakeRecognition.all = []
  vi.stubGlobal('webkitSpeechRecognition', FakeRecognition)
  server.use(http.get(`${API}/me`, () => HttpResponse.json(ME)))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  server.resetHandlers()
})
afterAll(() => server.close())

const ID = sessionId(1)
const HOLD = 'Maintenir pour parler'
const NOT_UNDERSTOOD = 'Je n’ai pas compris. Dis par exemple « c’est fait », « répète » ou « pause ».'

/** La reconnaissance de l'appareil : elle rend ce que le test lui fait entendre, et ne finit que quand le test le dit. */
class FakeRecognition {
  static all: FakeRecognition[] = []
  lang = ''
  continuous = true
  interimResults = true
  state: 'new' | 'listening' | 'stopped' | 'aborted' = 'new'
  onresult:
    ((event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null = null
  onerror: ((event: { error: string }) => void) | null = null
  onend: (() => void) | null = null

  start() {
    this.state = 'listening'
    FakeRecognition.all.push(this)
  }
  stop() {
    if (this.state === 'listening') this.state = 'stopped'
  }
  abort() {
    this.state = 'aborted'
  }
  hear(transcript: string) {
    act(() => this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript }], { isFinal: true })] }))
  }
  fail(error: string) {
    act(() => this.onerror?.({ error }))
  }
  /** Le navigateur a fini d'écouter : après le lâcher, ou seul, après la phrase. */
  end() {
    if (this.state === 'listening') this.state = 'stopped'
    act(() => this.onend?.())
  }
}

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

function open(script: Parameters<typeof fakeKitchen>[1], { speakReplies = false } = {}) {
  fakeCooking(server, [
    session(1, {
      state: 'cooking',
      recipes: [
        { recipe_id: CURRY, title: 'Curry', image_id: null, servings: 4, recipe_servings: 4 },
        { recipe_id: LASAGNES, title: 'Lasagnes', image_id: null, servings: 6, recipe_servings: 6 },
      ],
    }),
  ])
  server.use(
    http.get(`${API}/me/preferences`, () => HttpResponse.json({ person: { speak_replies: speakReplies }, device: { hands_free: false } })),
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
  return { api, talk, ...mounted }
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
      quantity,
      unit: 'cl',
      state: 'recognized' as const,
      food: { id: 'a2', name: 'lait de coco' },
    })
    const { api, talk } = open(
      {
        screens: { me: kitchen({ current: card('c1', { recipe_ids: [LASAGNES] }) }) },
        sheets: [
          {
            ...sheet(CURRY, 'Curry', [coconut(40), { ...coconut(200), text: 'farine', unit: 'g', food: { id: 'a3', name: 'farine' } }]),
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
    const { talk } = open({
      screens: { me: kitchen({ current: card('c1', { recipe_ids: [CURRY] }) }) },
      sheets: [sheet(CURRY, 'Curry', [{ rank: 1, text: 'sel', quantity: null, unit: null, state: 'seasoning', food: null }])],
    })
    await talk('combien de sel')
    await expect.poll(said).toBe('Sel : la recette ne dit pas combien.')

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
