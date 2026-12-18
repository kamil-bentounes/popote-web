import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssistantLimit, Block, MealRecap, MealRecapBlock, MealRecapLine, Segment, Thread, TurnReply } from '../api/ressources/assistant'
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
    http.get(`${API}/me/preferences`, () => HttpResponse.json({ person: { speak_replies: true }, device: { hands_free: false } })),
  )
})
afterEach(() => {
  stopWake()
  server.resetHandlers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
afterAll(() => server.close())

interface Transcription {
  type: string | null
  key: string | null
  bytes: number
}

/**
 * La dictée et l'assistant de l'API, en mémoire : `transcribe` répond à la n-ième dictée, `answer` au n-ième tour (gardé dans le fil).
 * Avec `block`, la réponse de chaque tour porte ce récapitulatif ; `validate` répond à sa validation, et l'accueil relu ensuite a la
 * journée qu'elle a notée. Les dictées, les tours et les validations reçus sont rendus.
 */
function assistant({
  transcribe = () => HttpResponse.json({ text: 'Des lasagnes et un yaourt', usage: { audio_seconds: 2 } }),
  answer = (turnId) => HttpResponse.json(reply(turnId, [{ t: 'txt', v: 'Lasagnes, yaourt. Je valide\u202f?' }])),
  block,
  validate = () => HttpResponse.json({ block: { ...block!, state: 'validated' }, meal_entry: null }),
}: {
  transcribe?: (index: number) => Response | Promise<Response>
  answer?: (turnId: string) => Response | Promise<Response>
  block?: Block
  validate?: () => Response
} = {}) {
  const thread: Thread = { id: THREAD_ID, messages: [], pending_block: null, last_block: null, last_turn: null }
  const transcriptions: Transcription[] = []
  const turns: { turn_id: string; text: string }[] = []
  const validations: unknown[] = []
  server.use(
    http.get(`${API}/threads`, () =>
      HttpResponse.json({ items: [{ id: THREAD_ID, last_activity_at: NOW.toISOString(), expires_at: '2026-11-14T23:00:00Z', has_pending_block: false }], next_cursor: null }),
    ),
    http.get(`${API}/threads/:id`, () => HttpResponse.json(thread)),
    http.get(`${API}/me/today`, () => HttpResponse.json(validations.length === 0 ? todayState() : todayState({ journey: NOTED_DAY }))),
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
          { role: 'person', at: NOW.toISOString(), segments: [{ t: 'txt', v: turn.text }], block_ref: null, action: null, turn_id: null },
          { role: 'assistant', at: NOW.toISOString(), segments, block_ref: block ? { id: block.id, version: block.version } : null, action: null, turn_id: turn.turn_id },
        )
        if (block) Object.assign(thread, { pending_block: block, last_block: block })
      }
      return response
    }),
    http.post(`${API}/threads/:id/blocks/:block/validations`, async ({ request }) => {
      validations.push(await request.json())
      const response = validate()
      if (response.ok) {
        const { block: validated } = (await response.clone().json()) as { block: Block }
        Object.assign(thread, { pending_block: null, last_block: validated })
      }
      return response
    }),
  )
  return { transcriptions, turns, validations }
}
const reply = (turnId: string, segments: Segment[]): TurnReply => ({ turn_id: turnId, segments, action: null, mode: 'normal', back_at: null, reduced_reason: null, remaining_today: null, served_by: null })

const NOTED_DAY = { goals_set: true, energy: { value: 1980, goal: 2000 }, protein: { value: 111, goal: 120 } }
const recapLine = (id: string, label: string, more: Partial<MealRecapLine> = {}): MealRecapLine => ({
  id: `00000000-0000-4000-8000-0000000000${id}`,
  mark: 'compris',
  label,
  quantity: null,
  kcal: 100,
  protein_g: 10,
  source: 'dit',
  food_id: null,
  question: null,
  already_noted: false,
  packaged: true,
  ...more,
})
const recap = (more: Partial<MealRecap> = {}): MealRecapBlock => ({
  id: '00000000-0000-4000-8000-0000000000b1',
  version: 1,
  kind: 'recapitulatif',
  day: '2026-11-13',
  expires_at: '2026-11-13T23:00:00Z',
  state: 'pending',
  can_validate: true,
  recompose_reason: null,
  content: {
    target: { day: '2026-11-13', meal: 'dinner', portion_id: null },
    lines: [recapLine('c1', 'Lasagnes aux légumes'), recapLine('c2', 'Yaourt')],
    total: { kcal: 200, protein_g: 20, estimated: false },
    missing: 0,
    can_validate: true,
    question: null,
    ...more,
  },
})
/** La première dictée dit le repas, les suivantes `then`. */
const dictated = (...then: string[]) => (index: number) =>
  HttpResponse.json({ text: index === 0 ? 'Des lasagnes et un yaourt' : (then[index - 1] ?? 'Rien'), usage: { audio_seconds: 1 } })

/** La voix de l'appareil, simulée : elle garde ce qu'on lui fait dire ; `finish` finit la phrase en cours, `cancel` l'interrompt. */
function deviceVoice() {
  const said: string[] = []
  let speaking: { onend: (() => void) | null; onerror: (() => void) | null } | null = null
  const stop = (how: 'onend' | 'onerror') => {
    const utterance = speaking
    speaking = null
    utterance?.[how]?.()
  }
  vi.stubGlobal(
    'SpeechSynthesisUtterance',
    class {
      lang = ''
      voice: unknown = null
      onend: (() => void) | null = null
      onerror: (() => void) | null = null
      readonly text: string
      constructor(text: string) {
        this.text = text
      }
    },
  )
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => [],
    cancel: () => stop('onerror'),
    speak: (utterance: { text: string; onend: (() => void) | null; onerror: (() => void) | null }) => {
      said.push(utterance.text)
      speaking = utterance
    },
  })
  return { said, speaking: () => speaking !== null, finish: () => act(async () => stop('onend')) }
}

async function openVoice() {
  const user = userEvent.setup()
  const rendu = mountHome({ reduced: true })
  const opener = await screen.findByRole('button', { name: texts.talkBar.microphone })
  await waitFor(() => expect(opener).toBeEnabled())
  await user.click(opener)
  const dialog = await screen.findByRole('dialog', { name: texts.voice.name })
  return { user, dialog, opener, ...rendu }
}

const status = () => plain(within(screen.getByRole('dialog')).getByRole('status').textContent)
const micButton = () => within(screen.getByRole('dialog')).getByRole('button', { name: texts.voice.microphone })
const potState = () => screen.getByRole('dialog').querySelector('.marmite')?.getAttribute('data-etat')
const stored = () =>
  [localStorage, sessionStorage].flatMap((storage) => Array.from({ length: storage.length }, (_, index) => storage.getItem(storage.key(index) ?? '') ?? '')).join('\n')
const button = (name: string) => within(screen.getByRole('dialog')).getByRole('button', { name })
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

  it('la feuille de la barre a son micro, à côté du champ (§ 6) : « Écrire » rend le champ, la croix rend le focus à ce micro', async () => {
    assistant()
    microphone.refused = true
    const user = userEvent.setup()
    mountHome({ reduced: true })
    await user.click(await screen.findByRole('button', { name: texts.talkBar.prompt }))
    const sheet = await screen.findByRole('dialog', { name: texts.popote.title })
    const sheetMicrophone = within(sheet).getByRole('button', { name: texts.talkBar.microphone })
    const sheetField = within(sheet).getByRole('textbox', { name: texts.popote.request })
    expect(sheetMicrophone.closest('form')).toBe(sheetField.closest('form'))

    await user.click(sheetMicrophone)
    const voice = await screen.findByRole('dialog', { name: texts.voice.name })
    await user.click(await within(voice).findByRole('button', { name: texts.voice.write }))
    expect(screen.queryByRole('dialog', { name: texts.voice.name })).toBeNull()
    expect(sheet).toBeInTheDocument()
    expect(sheetField).toHaveFocus()

    await user.click(sheetMicrophone)
    await user.click(within(await screen.findByRole('dialog', { name: texts.voice.name })).getByRole('button', { name: texts.voice.close }))
    expect(screen.queryByRole('dialog', { name: texts.voice.name })).toBeNull()
    expect(sheetMicrophone).toHaveFocus()
  })

  it('une phrase dite part à la dictée, en WAV avec sa clé ; le texte compris s’écrit et part comme un tour ; rien n’est noté', async () => {
    const { transcriptions, turns, validations } = assistant()
    await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    const opened = microphone.opened
    await sentence()
    await waitFor(() => expect(bubbles()).toEqual(['person : Des lasagnes et un yaourt', 'popote : Lasagnes, yaourt. Je valide ?']))
    // Popote a répondu (sans voix sur cet appareil) : l'écoute reprend.
    await waitFor(() => expect(status()).toBe(plain(texts.voice.listening)))
    expect(microphone.opened).toBe(opened + 1)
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

  it.each(['dictee_indisponible', 'pas_encore_possible', 'assistant_indisponible'])('dictée refusée (503 %s) : « Écris-moi, je ne t’entends pas pour le moment. » et « Écrire »', async (code) => {
    assistant({ transcribe: () => HttpResponse.json(problem(503, code), { status: 503, headers: PROBLEM }) })
    const { dialog } = await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    await waitFor(() => expect(dialog).toHaveTextContent(plain(texts.voice.unheard.strong)))
    expect(within(dialog).getByRole('button', { name: texts.voice.write })).toBeTruthy()
    expect(potState()).toBe('inquiet')
  })

  it('Popote au repos : « Je me repose », la limite relue, le micro ne se rouvre pas', async () => {
    // Popote se met au repos pendant la dictée : la limite le dit dès que la dictée a reçu son 409.
    let resting = false
    let readsAfterRest = 0
    server.use(
      http.get(`${API}/assistant/limite`, () => {
        if (!resting) return HttpResponse.json(NORMAL)
        readsAfterRest += 1
        return HttpResponse.json({ ...NORMAL, available: false, mode: 'rest', cause: 'month' })
      }),
    )
    assistant({
      transcribe: () => {
        resting = true
        return HttpResponse.json(problem(409, 'popote_au_repos'), { status: 409, headers: PROBLEM })
      },
    })
    const { user, dialog } = await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    await waitFor(() => expect(status()).toContain(plain(texts.popote.resting.title)))
    expect(dialog).toHaveTextContent(plain(texts.popote.resting.later.strong))
    expect(potState()).toBe('sommeil')
    expect(readsAfterRest).toBeGreaterThan(0)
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
    // Le bouton touché s'en va : le focus revient au micro, comme à l'ouverture, pas à la page derrière.
    expect(micButton()).toHaveFocus()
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
    expect(micButton()).toHaveFocus()
    await waitFor(() => expect(bubbles().at(-1)).toBe('popote : Noté pour le yaourt.'))
    expect(turns).toHaveLength(2)
    expect(turns[1]!.turn_id).toBe(turns[0]!.turn_id)
  })

  it('« Ce n’est pas ça » sous la réponse : le micro se coupe, et le retour part avec le tour', async () => {
    const words = texts.popote.notThat
    const sent: unknown[] = []
    server.use(
      http.post(`${API}/assistant/retours`, async ({ request }) => {
        sent.push(await request.json())
        return HttpResponse.json({ cause: 'pas_ce_que_j_ai_dit', keep_phrase: true, phrase_kept: true })
      }),
    )
    const { turns } = assistant()
    const { user, dialog } = await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    await waitFor(() => expect(status()).toBe(plain(texts.voice.listening)))
    await user.click(within(dialog).getByRole('button', { name: words.open }))
    expect(microphone.feed).toBeNull()
    const sheet = await screen.findByRole('dialog', { name: words.title })
    await user.click(within(sheet).getByRole('radio', { name: words.causes.pas_ce_que_j_ai_dit }))
    await user.click(within(sheet).getByRole('radio', { name: words.yes }))
    await user.click(within(sheet).getByRole('button', { name: words.send }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: words.title })).toBeNull())
    expect(sent).toEqual([{ thread_id: THREAD_ID, turn_id: turns[0]!.turn_id, cause: 'pas_ce_que_j_ai_dit', keep_phrase: true }])
    expect(status()).toBe(plain(texts.voice.paused))
    expect(dialog).toHaveTextContent(words.thanks)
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
    await waitFor(() => expect(bubbles()).toContain('popote : Lasagnes, yaourt. Je valide ?'))
    observer.disconnect()
    expect(said.filter((text) => text === plain(texts.voice.waking))).toHaveLength(1)
  })
})

describe('valider à la voix (spec § 7)', () => {
  it('Popote dit sa réponse micro coupé, le rouvre quand elle a fini ; « oui » dans les 10 s valide : « C’est noté ! », puis la journée', async () => {
    const voice = deviceVoice()
    const { turns, validations } = assistant({ block: recap(), transcribe: dictated('Oui.') })
    const { dialog } = await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    await waitFor(() => expect(voice.said.map(plain)).toEqual(['Lasagnes, yaourt. Je valide ?']))
    expect(microphone.feed).toBeNull()
    expect(status()).toBe(plain(texts.voice.answering))
    expect(potState()).toBe('parole')
    expect(button(texts.voice.validate)).toBeTruthy()
    expect(button(texts.voice.correct)).toBeTruthy()

    await voice.finish()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    expect(status()).toBe(plain(texts.voice.listening))
    await sentence()
    await waitFor(() => expect(status()).toBe(plain(texts.voice.noted)))
    expect(validations).toEqual([{ action: 'valider', version: 1 }])
    expect(turns).toHaveLength(1)
    expect(potState()).toBe('joie')
    expect(microphone.feed).toBeNull()
    expect(micButton()).toHaveAttribute('aria-pressed', 'false')
    const day = plain(texts.voice.day(1980, 111).map((segment) => segment.v).join(''))
    await waitFor(() => expect(plain(voice.said.at(-1) ?? '')).toBe(day))
    // Tout ce qui est dit est écrit : la phrase, la réponse, le « oui », la journée.
    expect(bubbles()).toEqual([
      'person : Des lasagnes et un yaourt',
      'popote : Lasagnes, yaourt. Je valide ?',
      expect.stringMatching(/^popote : .*Lasagnes aux légumes.*Yaourt/),
      'person : Oui.',
      `popote : ${day}`,
    ])
    expect(button(texts.voice.validate)).toBeDisabled()
    expect(await verifieAxe(dialog)).toEqual([])
  })

  it('un « oui » pendant que Popote parle ne valide rien : le micro rouge la coupe, et la phrase part comme un message', async () => {
    const voice = deviceVoice()
    const { turns, validations } = assistant({ block: recap(), transcribe: dictated('Oui') })
    const { user } = await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    await waitFor(() => expect(voice.speaking()).toBe(true))
    await user.click(micButton())
    expect(voice.speaking()).toBe(false)
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    await waitFor(() => expect(turns).toHaveLength(2))
    expect(turns[1]).toEqual(expect.objectContaining({ text: 'Oui' }))
    expect(validations).toEqual([])
  })

  it('l’appli en arrière-plan fait taire Popote : au retour, l’écran est en pause, micro coupé', async () => {
    const voice = deviceVoice()
    assistant({ block: recap() })
    await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    await waitFor(() => expect(voice.speaking()).toBe(true))
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    visibility.mockRestore()
    expect(voice.speaking()).toBe(false)
    await waitFor(() => expect(status()).toBe(plain(texts.voice.paused)))
    expect(microphone.feed).toBeNull()
  })

  it('un « oui » après les 10 s ne valide rien ; « Popote parle » coupé, elle ne dit rien et le micro se rouvre aussitôt', async () => {
    const voice = deviceVoice()
    server.use(http.get(`${API}/me/preferences`, () => HttpResponse.json({ person: { speak_replies: false }, device: { hands_free: false } })))
    const { turns, validations } = assistant({ block: recap(), transcribe: dictated('Oui') })
    await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    await waitFor(() => expect(turns).toHaveLength(1))
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    expect(voice.said).toEqual([])
    vi.setSystemTime(Date.now() + 10_000 + END_OF_SENTENCE_MS + 1)
    await sentence()
    await waitFor(() => expect(turns).toHaveLength(2))
    expect(validations).toEqual([])
  })

  it('« non » rouvre l’écoute pour corriger : la phrase suivante part comme un message', async () => {
    const { turns, validations } = assistant({ block: recap(), transcribe: dictated('Non', 'Pas de yaourt') })
    await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    await waitFor(() => expect(turns).toHaveLength(1))
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    await waitFor(() => expect(bubbles()).toContain('person : Non'))
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    expect(status()).toBe(plain(texts.voice.listening))
    expect(turns).toHaveLength(1)
    await sentence()
    await waitFor(() => expect(turns).toHaveLength(2))
    expect(turns[1]).toEqual(expect.objectContaining({ text: 'Pas de yaourt' }))
    expect(validations).toEqual([])
  })

  it('un récapitulatif à préciser ne se valide pas : le « oui » répond à la question de Popote', async () => {
    const question = {
      text: 'C’était le déjeuner ou le dîner ?',
      answers: [
        { label: 'Le déjeuner', meal: 'lunch', quantity: null },
        { label: 'Le dîner', meal: 'dinner', quantity: null },
      ],
    } satisfies MealRecap['question']
    const { turns, validations } = assistant({ block: recap({ question, can_validate: false }), transcribe: dictated('Oui') })
    await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    await waitFor(() => expect(turns).toHaveLength(1))
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    await waitFor(() => expect(turns).toHaveLength(2))
    expect(validations).toEqual([])
  })

  it('un montant d’argent est affiché, jamais dit : « Je te l’affiche. »', async () => {
    const voice = deviceVoice()
    assistant({ answer: (turnId) => HttpResponse.json(reply(turnId, [{ t: 'txt', v: 'Les courses de la semaine font ' }, { t: 'gras', v: '42,50 €' }, { t: 'txt', v: '.' }])) })
    await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    await waitFor(() => expect(voice.said).toEqual([texts.voice.shown]))
    expect(bubbles()).toContain('popote : Les courses de la semaine font 42,50 €.')
  })

  it('« Valider » au toucher valide toujours, même pendant l’écoute', async () => {
    const { validations } = assistant({ block: recap() })
    const { user, dialog } = await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    await user.click(await within(dialog).findByRole('button', { name: texts.voice.validate }))
    await waitFor(() => expect(status()).toBe(plain(texts.voice.noted)))
    expect(validations).toHaveLength(1)
    expect(microphone.feed).toBeNull()
  })

  it('une validation à la voix refusée est dite par le récapitulatif, et l’écoute se met en pause', async () => {
    const { validations } = assistant({
      block: recap(),
      transcribe: dictated('Valide'),
      validate: () => HttpResponse.json(problem(409, 'bloc_deja_traite'), { status: 409, headers: PROBLEM }),
    })
    const { dialog } = await openVoice()
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    await waitFor(() => expect(bubbles()).toHaveLength(3))
    await waitFor(() => expect(microphone.feed).not.toBeNull())
    await sentence()
    await waitFor(() => expect(status()).toBe(plain(texts.voice.paused)))
    expect(validations).toHaveLength(1)
    expect(dialog).toHaveTextContent(plain(texts.popote.recap.refused.done.strong))
  })
})
