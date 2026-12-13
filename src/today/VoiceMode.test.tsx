import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssistantLimit, Segment, Thread, TurnReply } from '../api/ressources/assistant'
import { INACTIVITE_MS, reveil } from '../etats/reveil'
import { today as texts } from '../textes/today'
import { verifieAxe } from '../test/axe'
import { API, mountHome, plain } from '../test/home'
import { todayState } from '../test/today'
import { END_OF_SENTENCE_MS, IDLE_MS } from './voice/listening'

// Le mode vocal (spec § 7 ; plan H7), sur le vrai accueil : le micro et le réseau sont simulés. Le micro rend des paquets de voix
// (un son au-dessus du seuil) ou de silence, à 16 kHz.

const microphone = vi.hoisted(() => ({
  feed: null as ((samples: Float32Array) => void) | null,
  opened: 0,
  refused: false,
}))
vi.mock('./voice/microphone', () => ({
  openMicrophone: (onSamples: (samples: Float32Array) => void) => {
    if (microphone.refused) return Promise.reject(new DOMException('Permission refusée', 'NotAllowedError'))
    microphone.opened += 1
    microphone.feed = onSamples
    return Promise.resolve({
      sampleRate: RATE,
      close: () => {
        if (microphone.feed === onSamples) microphone.feed = null
      },
    })
  },
}))

const RATE = 16_000
const CHUNK = 1_600

/** `ms` millisecondes de voix (`level` > 0) ou de silence, par paquets de 100 ms, comme le fil audio les rend. */
async function hear(ms: number, level: number) {
  await act(async () => {
    for (let fed = 0; fed < (ms * RATE) / 1000; fed += CHUNK) {
      const feed = microphone.feed
      if (feed === null) return
      feed(new Float32Array(CHUNK).map((_, index) => level * Math.sin(index / 4)))
    }
  })
}
const speak = (ms: number) => hear(ms, 0.3)
const silence = (ms: number) => hear(ms, 0)
/** Une phrase : la voix, puis le silence qui la finit. */
async function sentence() {
  await speak(1_000)
  await silence(END_OF_SENTENCE_MS)
}

const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const NOW = new Date('2026-11-13T19:00:00Z')
const THREAD_ID = '00000000-0000-4000-8000-0000000000a1'
const NORMAL: AssistantLimit = {
  available: true,
  mode: 'normal',
  cause: null,
  back_at: null,
  remaining_day_pct: 80,
  remaining_month_pct: 90,
  day_back_at: null,
  month_back_at: null,
  warn_below_pct: 20,
}
const problem = (status: number, code: string) => ({ type: `https://notre-popote.fr/problemes/${code}`, title: code, status, code })
const PROBLEM = { 'Content-Type': 'application/problem+json' }

const server = setupServer()
let stopWake: () => void
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  Object.assign(microphone, { feed: null, opened: 0, refused: false })
  stopWake = reveil.demarre()
  server.use(
    http.get(`${API}/me`, () => HttpResponse.json(SAM)),
    http.get(`${API}/me/today`, () => HttpResponse.json(todayState())),
    http.get(`${API}/assistant/limite`, () => HttpResponse.json(NORMAL)),
  )
})
afterEach(() => {
  stopWake()
  server.resetHandlers()
  vi.useRealTimers()
})
afterAll(() => server.close())

interface Transcription {
  type: string | null
  key: string | null
  bytes: number
}

/**
 * La dictée et l'assistant de l'API, en mémoire : `transcribe` répond à la n-ième dictée, `answer` au n-ième tour (gardé dans le fil).
 * Les dictées et les tours reçus sont rendus, et chaque validation reçue est comptée.
 */
function assistant({
  transcribe = () => HttpResponse.json({ text: 'Des lasagnes et un yaourt', usage: { audio_seconds: 2 } }),
  answer = (turnId) => HttpResponse.json(reply(turnId, [{ t: 'txt', v: 'Lasagnes, yaourt. Je valide\u202f?' }])),
}: { transcribe?: (index: number) => Response | Promise<Response>; answer?: (turnId: string) => Response | Promise<Response> } = {}) {
  const thread: Thread = { id: THREAD_ID, messages: [], pending_block: null, last_block: null, last_turn: null }
  const transcriptions: Transcription[] = []
  const turns: { turn_id: string; text: string }[] = []
  const validations: string[] = []
  server.use(
    http.get(`${API}/threads`, () =>
      HttpResponse.json({ items: [{ id: THREAD_ID, last_activity_at: NOW.toISOString(), expires_at: '2026-11-14T23:00:00Z', has_pending_block: false }], next_cursor: null }),
    ),
    http.get(`${API}/threads/:id`, () => HttpResponse.json(thread)),
    http.post(`${API}/assistant/transcriptions`, async ({ request }) => {
      transcriptions.push({ type: request.headers.get('Content-Type'), key: request.headers.get('Idempotency-Key'), bytes: (await request.arrayBuffer()).byteLength })
      return transcribe(transcriptions.length - 1)
    }),
    http.post(`${API}/threads/:id/messages`, async ({ request }) => {
      const turn = (await request.json()) as { turn_id: string; text: string }
      turns.push(turn)
      const response = await answer(turn.turn_id)
      if (response.ok) {
        const { segments } = (await response.clone().json()) as TurnReply
        thread.messages.push(
          { role: 'person', at: NOW.toISOString(), segments: [{ t: 'txt', v: turn.text }], block_ref: null },
          { role: 'assistant', at: NOW.toISOString(), segments, block_ref: null },
        )
      }
      return response
    }),
    http.post(`${API}/threads/:id/validations`, ({ request }) => {
      validations.push(request.url)
      return HttpResponse.json({}, { status: 500 })
    }),
  )
  return { transcriptions, turns, validations }
}
const reply = (turnId: string, segments: Segment[]): TurnReply => ({ turn_id: turnId, segments, action: null, mode: 'normal', back_at: null, reduced_reason: null, remaining_today: null, served_by: null })

async function openVoice() {
  const user = userEvent.setup()
  const rendu = mountHome({ reduced: true })
  const opener = await screen.findByRole('button', { name: texts.talkBar.microphone })
  await user.click(opener)
  const dialog = await screen.findByRole('dialog', { name: texts.voice.name })
  return { user, dialog, opener, ...rendu }
}

const status = () => plain(within(screen.getByRole('dialog')).getByRole('status').textContent)
const micButton = () => within(screen.getByRole('dialog')).getByRole('button', { name: texts.voice.microphone })
const potState = () => screen.getByRole('dialog').querySelector('.marmite')?.getAttribute('data-etat')
const stored = () =>
  [localStorage, sessionStorage].flatMap((storage) => Array.from({ length: storage.length }, (_, index) => storage.getItem(storage.key(index) ?? '') ?? '')).join('\n')
const bubbles = () => [...screen.getByRole('dialog').querySelectorAll<HTMLElement>('[data-from]')].map((bubble) => `${bubble.dataset.from} : ${plain(bubble.textContent)}`)

describe('le mode vocal', () => {
  it('s’ouvre par le micro de la barre et écoute tout de suite', async () => {
    assistant()
    const { dialog } = await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    expect(status()).toBe(plain(texts.voice.listening))
    expect(within(dialog).getByText(texts.voice.name)).toBeTruthy()
    expect(micButton()).toHaveAttribute('aria-pressed', 'true')
    expect(micButton()).toHaveFocus()
    expect(potState()).toBe('ecoute')
    expect(await verifieAxe(dialog)).toEqual([])
  })

  it('s’arrête après 8 s de silence, puis reprend au micro', async () => {
    assistant()
    const { user } = await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await silence(IDLE_MS - 200)
    expect(microphone.feed).not.toBeNull()
    await silence(200)
    expect(microphone.feed).toBeNull()
    expect(status()).toBe(plain(texts.voice.paused))
    expect(micButton()).toHaveAttribute('aria-pressed', 'false')
    expect(potState()).toBe('repos')
    const opened = microphone.opened
    await user.click(micButton())
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    expect(microphone.opened).toBe(opened + 1)
    expect(status()).toBe(plain(texts.voice.listening))
  })

  it('coupe l’écoute au micro rouge, et quand l’appli passe en arrière-plan', async () => {
    assistant()
    const { user } = await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await user.click(micButton())
    expect(microphone.feed).toBeNull()
    expect(status()).toBe(plain(texts.voice.paused))
    await user.click(micButton())
    await waitFor(() => expect(microphone.feed).not.toBeNull())

    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    visibility.mockRestore()
    expect(microphone.feed).toBeNull()
    expect(status()).toBe(plain(texts.voice.paused))
  })

  it('micro refusé : le dit, sans autre blocage, et « Écrire » ouvre la feuille de Popote', async () => {
    assistant()
    microphone.refused = true
    const { user, dialog } = await openVoice()
    await waitFor(() => expect(dialog).toHaveTextContent(plain(texts.voice.refused.strong)))
    expect(plain(dialog.textContent)).toContain(plain(texts.voice.refused.after))
    expect(potState()).toBe('inquiet')
    await user.click(within(dialog).getByRole('button', { name: texts.voice.write }))
    expect(screen.queryByRole('dialog', { name: texts.voice.name })).toBeNull()
    expect(await screen.findByRole('dialog', { name: texts.popote.title })).toBeTruthy()
  })

  it('une phrase dite part à la dictée, en WAV avec sa clé ; le texte compris s’écrit et part comme un tour ; rien n’est noté', async () => {
    const { transcriptions, turns, validations } = assistant()
    await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    expect(microphone.feed).toBeNull()
    await waitFor(() => expect(bubbles()).toEqual(['person : Des lasagnes et un yaourt', 'popote : Lasagnes, yaourt. Je valide ?']))
    expect(status()).toBe(plain(texts.voice.answering))
    expect(potState()).toBe('parole')
    expect(transcriptions).toEqual([{ type: 'audio/wav', key: expect.stringMatching(/^"[0-9a-f-]{36}"$/), bytes: expect.any(Number) }])
    expect(transcriptions[0]!.bytes).toBeGreaterThan(44)
    expect(turns).toEqual([expect.objectContaining({ text: 'Des lasagnes et un yaourt' })])
    expect(validations).toEqual([])
    // Le son n'est écrit nulle part dans le navigateur : ni le WAV (« RIFF », ou « UklGR » en base 64) ni ses octets.
    expect(stored()).not.toMatch(/RIFF|UklGR/)
  })

  it('ne dit rien de plus quand la dictée n’a rien compris : l’écoute se met en pause', async () => {
    const { turns } = assistant({ transcribe: () => HttpResponse.json({ text: '  ', usage: { audio_seconds: 1 } }) })
    await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    await waitFor(() => expect(status()).toBe(plain(texts.voice.paused)))
    expect(turns).toEqual([])
    expect(bubbles()).toEqual([])
  })

  it('dictée coupée côté serveur : « Écris-moi, je ne t’entends pas pour le moment. » et « Écrire »', async () => {
    assistant({ transcribe: () => HttpResponse.json(problem(503, 'dictee_indisponible'), { status: 503, headers: PROBLEM }) })
    const { dialog } = await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    await waitFor(() => expect(dialog).toHaveTextContent(plain(texts.voice.unheard.strong)))
    expect(within(dialog).getByRole('button', { name: texts.voice.write })).toBeTruthy()
    expect(potState()).toBe('inquiet')
  })

  it('Popote au repos : « Je me repose », la limite relue, le micro ne se rouvre pas', async () => {
    let limitReads = 0
    server.use(
      http.get(`${API}/assistant/limite`, () => {
        limitReads += 1
        return HttpResponse.json(limitReads === 1 ? NORMAL : { ...NORMAL, available: false, mode: 'rest', cause: 'month' })
      }),
    )
    assistant({ transcribe: () => HttpResponse.json(problem(409, 'popote_au_repos'), { status: 409, headers: PROBLEM }) })
    const { user, dialog } = await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    await waitFor(() => expect(status()).toContain(plain(texts.popote.resting.title)))
    expect(dialog).toHaveTextContent(plain(texts.popote.resting.later.strong))
    expect(potState()).toBe('sommeil')
    expect(limitReads).toBeGreaterThan(1)
    const opened = microphone.opened
    await user.click(micButton())
    expect(microphone.opened).toBe(opened)
  })

  it('une dictée en panne se réessaie avec le même son et la même clé', async () => {
    const { transcriptions, turns } = assistant({
      transcribe: (index) => (index === 0 ? HttpResponse.json(problem(500, 'erreur_interne'), { status: 500, headers: PROBLEM }) : HttpResponse.json({ text: 'Un yaourt', usage: { audio_seconds: 1 } })),
    })
    const { user, dialog } = await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    await waitFor(() => expect(dialog).toHaveTextContent(plain(texts.popote.failed.strong)))
    expect(potState()).toBe('inquiet')
    await user.click(within(dialog).getByRole('button', { name: texts.popote.retry }))
    await waitFor(() => expect(turns).toEqual([expect.objectContaining({ text: 'Un yaourt' })]))
    expect(transcriptions).toHaveLength(2)
    expect(transcriptions[1]).toEqual(transcriptions[0])
  })

  it('un tour en panne se réessaie depuis le mode vocal', async () => {
    let attempts = 0
    const { turns } = assistant({
      answer: (turnId) => {
        attempts += 1
        return attempts === 1 ? HttpResponse.json(problem(500, 'erreur_interne'), { status: 500, headers: PROBLEM }) : HttpResponse.json(reply(turnId, [{ t: 'txt', v: 'Noté pour le yaourt.' }]))
      },
    })
    const { user, dialog } = await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    await waitFor(() => expect(dialog).toHaveTextContent(plain(texts.popote.failed.strong)))
    await user.click(within(dialog).getByRole('button', { name: texts.popote.retry }))
    await waitFor(() => expect(bubbles().at(-1)).toBe('popote : Noté pour le yaourt.'))
    expect(turns).toHaveLength(2)
    expect(turns[1]!.turn_id).toBe(turns[0]!.turn_id)
  })

  it('fermer coupe le micro et la dictée en cours, et rend le focus au micro de la barre', async () => {
    let aborted = false
    assistant()
    server.use(
      http.post(`${API}/assistant/transcriptions`, ({ request }) => new Promise<Response>(() => request.signal.addEventListener('abort', () => (aborted = true)))),
    )
    const { user, dialog, opener } = await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await speak(1_000)
    await user.click(within(dialog).getByRole('button', { name: texts.voice.close }))
    expect(microphone.feed).toBeNull()
    expect(screen.queryByRole('dialog', { name: texts.voice.name })).toBeNull()
    expect(opener).toHaveFocus()

    const { dialog: again } = await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    await user.click(within(again).getByRole('button', { name: texts.voice.close }))
    await waitFor(() => expect(aborted).toBe(true))
  })
})

describe('le mode vocal quand le serveur dort', () => {
  it('dit « Je me réveille… » une fois, sans l’écran de réveil : la coque n’est pas inerte, le focus reste', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    vi.setSystemTime(NOW)
    let wake: () => void = () => undefined
    const woken = new Promise<void>((resolve) => (wake = resolve))
    assistant({
      transcribe: async () => {
        await woken
        return HttpResponse.json({ text: 'Un yaourt', usage: { audio_seconds: 1 } })
      },
    })
    const { dialog } = await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    const region = within(dialog).getByRole('status')
    const said: string[] = []
    const observer = new MutationObserver(() => said.push(plain(region.textContent)))
    observer.observe(region, { subtree: true, childList: true, characterData: true })
    // L'API n'a rien répondu depuis cinq minutes : elle s'est endormie pendant que la personne cherchait ses mots.
    vi.setSystemTime(Date.now() + INACTIVITE_MS)
    await sentence()
    await waitFor(() => expect(status()).toBe(plain(texts.voice.noting)))
    await act(() => vi.advanceTimersByTimeAsync(7_000))
    expect(status()).toBe(plain(texts.voice.waking))
    expect(potState()).toBe('sommeil')
    expect(reveil.lis().phase).toBe('repos')
    expect(document.querySelector('[inert]')).toBeNull()
    expect(micButton()).toHaveFocus()
    await act(async () => wake())
    await waitFor(() => expect(status()).toBe(plain(texts.voice.answering)))
    observer.disconnect()
    expect(said.filter((text) => text === plain(texts.voice.waking))).toHaveLength(1)
  })
})
