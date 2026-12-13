import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssistantLimit, Segment, Thread, TurnReply } from '../api/ressources/assistant'
import { today as texts } from '../textes/today'
import { verifieAxe } from '../test/axe'
import { foyerDe, LEA, LEA_ID, SAM as SAM_MEMBER, SAM_MOI } from '../test/foyer'
import { API, mountHome, plain } from '../test/home'
import { todayState } from '../test/today'

// La feuille de Popote (spec § 6, § 8 ; plan H5), sur le vrai accueil : seul le réseau est simulé, avec les routes de l'assistant
// (`popote-api`, P5 et P9) et son flux d'événements.

const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
// 20 h à Paris le 13 novembre : le jour de `todayState`.
const NOW = new Date('2026-11-13T19:00:00Z')
const THREAD_ID = '00000000-0000-4000-8000-0000000000a1'
const NEW_THREAD_ID = '00000000-0000-4000-8000-0000000000a2'
const LASAGNES_PORTION = todayState().meal_row.dish!.portion_id

const THREAD: Thread = {
  id: THREAD_ID,
  messages: [
    { role: 'person', at: '2026-11-13T18:30:00Z', segments: [{ t: 'txt', v: 'Reste quoi au congélateur ?' }], block_ref: null },
    { role: 'assistant', at: '2026-11-13T18:30:02Z', segments: [{ t: 'gras', v: '12 parts de chili' }, { t: 'txt', v: ', rien d’autre.' }], block_ref: null },
  ],
  pending_block: null,
  last_block: null,
  last_turn: null,
}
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
const reply = (turnId: string, segments: TurnReply['segments']): TurnReply => ({ turn_id: turnId, segments, action: null, mode: 'normal', back_at: null, reduced_reason: null, remaining_today: null, served_by: null })

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  server.use(
    http.get(`${API}/me`, () => HttpResponse.json(SAM)),
    http.get(`${API}/me/today`, () => HttpResponse.json(todayState())),
    http.get(`${API}/assistant/limite`, () => HttpResponse.json(NORMAL)),
  )
})
afterEach(() => {
  server.resetHandlers()
  vi.useRealTimers()
})
afterAll(() => server.close())

const problem = (status: number, code: string) => ({ type: `https://notre-popote.fr/problemes/${code}`, title: code, status, code })
const event = (name: string, data: unknown) => new TextEncoder().encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`)

/**
 * Un tour en flux : ses premiers événements, puis ceux que le test pousse. Il reste ouvert après `fin` : le client n'attend pas sa
 * fermeture (et happy-dom lève hors du test quand un corps annulé se ferme ensuite).
 */
function turnStream(...events: [string, unknown][]) {
  let push: (name: string, data: unknown) => void = () => undefined
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const [name, data] of events) controller.enqueue(event(name, data))
      push = (name, data) => controller.enqueue(event(name, data))
    },
  })
  return { response: () => new HttpResponse(body, { headers: { 'Content-Type': 'text/event-stream' } }), push: (name: string, data: unknown) => act(() => push(name, data)) }
}

type SentTurn = { thread: string; body: { turn_id: string; text: string; screen: string; target: unknown } }
/** Garde un tour fini dans le fil, comme l'API : le message de la personne et la réponse. */
type Keep = (segments: Segment[]) => void
type Answer = (turn: SentTurn, index: number, keep: Keep) => Response

/**
 * L'assistant de l'API, en mémoire : le fil `thread` (dernière activité `lastActivity`), les fils créés, les tours reçus. `answer`
 * répond au n-ième tour ; il appelle `keep` quand le tour est fini, pour que la relecture du fil le montre.
 */
function assistant({ thread = THREAD, lastActivity = '2026-11-13T18:30:02Z', answer = replies([]) }: { thread?: Thread | null; lastActivity?: string; answer?: Answer } = {}) {
  const threads = new Map<string, Thread>(thread === null ? [] : [[thread.id, structuredClone(thread)]])
  let latest = thread === null ? null : { id: thread.id, last_activity_at: lastActivity, expires_at: '2026-11-14T23:00:00Z', has_pending_block: false }
  const created: (string | null)[] = []
  const turns: SentTurn[] = []
  server.use(
    http.get(`${API}/threads`, ({ request }) => {
      expect(new URL(request.url).searchParams.get('limit')).toBe('1')
      return HttpResponse.json({ items: latest === null ? [] : [latest], next_cursor: null })
    }),
    http.get(`${API}/threads/:id`, ({ params }) => {
      const known = threads.get(String(params.id))
      return known === undefined ? HttpResponse.json(problem(404, 'fil_introuvable'), { status: 404 }) : HttpResponse.json(known)
    }),
    http.post(`${API}/threads`, ({ request }) => {
      created.push(request.headers.get('Idempotency-Key'))
      threads.set(NEW_THREAD_ID, { id: NEW_THREAD_ID, messages: [], pending_block: null, last_block: null, last_turn: null })
      latest = { id: NEW_THREAD_ID, last_activity_at: NOW.toISOString(), expires_at: '2026-11-14T23:00:00Z', has_pending_block: false }
      return HttpResponse.json({ id: NEW_THREAD_ID }, { status: 201 })
    }),
    http.post(`${API}/threads/:id/messages`, async ({ request, params }) => {
      const turn = { thread: String(params.id), body: (await request.json()) as SentTurn['body'] }
      turns.push(turn)
      return answer(turn, turns.length - 1, (segments) => {
        const at = NOW.toISOString()
        threads.get(turn.thread)?.messages.push(
          { role: 'person', at, segments: [{ t: 'txt', v: turn.body.text }], block_ref: null },
          ...(segments.length === 0 ? [] : [{ role: 'assistant' as const, at, segments, block_ref: null }]),
        )
      })
    }),
  )
  return { created, turns }
}

/** Répond tout de suite, en JSON (la réponse d'un tour déjà fini), et garde le tour. */
const replies =
  (segments: Segment[]): Answer =>
  (turn, _index, keep) => {
    keep(segments)
    return HttpResponse.json(reply(turn.body.turn_id, segments))
  }

async function openPopote() {
  const user = userEvent.setup()
  const rendu = mountHome({ reduced: true })
  await user.click(await screen.findByRole('button', { name: texts.talkBar.prompt }))
  const sheet = await screen.findByRole('dialog', { name: texts.popote.title })
  return { user, sheet, ...rendu }
}

const log = () => screen.getByRole('log')
const bubbles = () => [...log().querySelectorAll<HTMLElement>('[data-from]')].map((bubble) => `${bubble.dataset.from} : ${plain(bubble.textContent)}`)
const potState = () => screen.getByRole('dialog').querySelector('.marmite')?.getAttribute('data-etat')
const field = () => screen.getByRole('textbox', { name: texts.popote.request })

describe('la feuille de Popote', () => {
  it('s’ouvre par la barre : la marmite, « Dis-moi », sa ligne, le fil du jour relu, les raccourcis, le champ prêt', async () => {
    assistant()
    const { sheet } = await openPopote()
    expect(within(sheet).getByRole('heading', { level: 2, name: texts.popote.title })).toBeTruthy()
    expect(sheet).toHaveTextContent(texts.popote.line)
    await waitFor(() => expect(bubbles()).toEqual(['person : Reste quoi au congélateur ?', 'popote : 12 parts de chili, rien d’autre.']))
    expect(within(log()).getByText('12 parts de chili').tagName).toBe('STRONG')
    expect(texts.popote.shortcuts.map((shortcut) => within(sheet).getByRole('button', { name: shortcut }))).toHaveLength(4)
    expect(field()).toHaveFocus()
    expect(field()).toHaveAttribute('placeholder', texts.popote.placeholder)
    expect(potState()).toBe('repos')
  })

  it('ne montre pas le fil d’hier : le premier envoi commence un fil, avec sa clé d’idempotence', async () => {
    const { created, turns } = assistant({ lastActivity: '2026-11-12T22:59:00Z', answer: replies([{ t: 'txt', v: 'Bonsoir !' }]) })
    const { user } = await openPopote()
    await waitFor(() => expect(log()).not.toHaveAttribute('aria-busy', 'true'))
    expect(bubbles()).toEqual([])
    await user.type(field(), 'Bonsoir{Enter}')
    await waitFor(() => expect(bubbles()).toEqual(['person : Bonsoir', 'popote : Bonsoir !']))
    expect(created).toHaveLength(1)
    expect(created[0]).toMatch(/^"[0-9a-f-]{36}"$/)
    expect(turns.map(({ thread }) => thread)).toEqual([NEW_THREAD_ID])
  })

  it('envoie le repas que montre l’accueil et l’écran, attend en trois points, puis écrit la réponse au fil de l’eau', async () => {
    const stream = turnStream()
    let keep: Keep = () => undefined
    const { turns } = assistant({
      answer: (_turn, _index, keepTurn) => {
        keep = keepTurn
        return stream.response()
      },
    })
    const { user, sheet } = await openPopote()
    await waitFor(() => expect(bubbles()).toHaveLength(2))
    await user.click(within(sheet).getByRole('button', { name: texts.popote.shortcuts[0] }))
    await waitFor(() => expect(turns).toHaveLength(1))
    expect(turns[0]).toEqual({
      thread: THREAD_ID,
      body: { turn_id: expect.stringMatching(/^[0-9a-f-]{36}$/), text: texts.popote.shortcuts[0], screen: '/', target: { day: '2026-11-13', meal: 'dinner', portion_id: LASAGNES_PORTION } },
    })
    expect(bubbles().at(-1)).toBe(`person : ${plain(texts.popote.shortcuts[0])}`)
    expect(log().querySelector('[data-waiting]')).toHaveAttribute('aria-hidden', 'true')
    expect(potState()).toBe('reflexion')
    // Un second envoi pendant le tour ne part pas.
    await user.click(within(sheet).getByRole('button', { name: texts.popote.shortcuts[1] }))
    await user.type(field(), 'Et demain ?{Enter}')

    const segments: Segment[] = [{ t: 'txt', v: 'Ce soir, c’est ' }, { t: 'gras', v: 'lasagnes' }, { t: 'txt', v: '.' }]
    await stream.push('texte', { segments })
    await waitFor(() => expect(bubbles().at(-1)).toBe('popote : Ce soir, c’est lasagnes.'))
    expect(log().querySelector('[data-waiting]')).toBeNull()
    expect(potState()).toBe('parole')
    keep(segments)
    await stream.push('fin', reply(turns[0]!.body.turn_id, segments))
    await waitFor(() => expect(potState()).toBe('repos'))
    expect(bubbles()).toEqual([
      'person : Reste quoi au congélateur ?',
      'popote : 12 parts de chili, rien d’autre.',
      `person : ${plain(texts.popote.shortcuts[0])}`,
      'popote : Ce soir, c’est lasagnes.',
    ])
    expect(turns).toHaveLength(1)
  })

  it('n’envoie aucune cible hors de l’accueil, et nomme l’écran ouvert', async () => {
    const { turns } = assistant({ answer: replies([{ t: 'txt', v: 'D’accord.' }]) })
    const none = () => HttpResponse.json({ items: [], next_cursor: null })
    server.use(http.get(`${API}/me/sessions`, none), http.get(`${API}/me/passkeys`, none))
    const user = userEvent.setup()
    mountHome({ address: '/compte', reduced: true })
    await user.click(await screen.findByRole('button', { name: texts.talkBar.prompt }))
    await screen.findByRole('dialog', { name: texts.popote.title })
    await user.type(field(), 'Où sont mes objectifs ?{Enter}')
    await waitFor(() => expect(turns).toHaveLength(1))
    expect(turns[0]!.body).toMatchObject({ screen: '/compte', target: null })
  })

  it('en panne, garde le message et dit « Je n’ai pas réussi à répondre. » ; « Réessayer » rejoue le même tour', async () => {
    const answer = replies([{ t: 'txt', v: 'Trois parts.' }])
    const { turns } = assistant({
      answer: (turn, index, keep) => (index === 0 ? HttpResponse.json(problem(503, 'assistant_indisponible'), { status: 503 }) : answer(turn, index, keep)),
    })
    const { user } = await openPopote()
    await user.type(field(), 'Combien de chili ?{Enter}')
    await waitFor(() => expect(bubbles().slice(-2)).toEqual(['person : Combien de chili ?', 'popote : Je n’ai pas réussi à répondre. Réessaie.Réessayer']))
    expect(within(log()).getByText(texts.popote.failed.strong).tagName).toBe('STRONG')
    expect(potState()).toBe('inquiet')
    await user.click(within(log()).getByRole('button', { name: texts.popote.retry }))
    await waitFor(() => expect(bubbles().slice(-2)).toEqual(['person : Combien de chili ?', 'popote : Trois parts.']))
    expect(turns).toHaveLength(2)
    expect(turns[1]).toEqual(turns[0])
  })

  it('un tour interrompu par le flux est une panne ; un fil perdu en commence un autre, avec un tour neuf', async () => {
    const answer = replies([{ t: 'txt', v: 'Me revoilà.' }])
    const { created, turns } = assistant({
      answer: (turn, index, keep) => (index === 0 ? turnStream(['erreur', { issue: 'fil_perdu' }]).response() : answer(turn, index, keep)),
    })
    const { user } = await openPopote()
    await user.type(field(), 'Tu es là ?{Enter}')
    await user.click(await within(log()).findByRole('button', { name: texts.popote.retry }))
    await waitFor(() => expect(bubbles().at(-1)).toBe('popote : Me revoilà.'))
    expect(created).toHaveLength(1)
    expect(turns.map(({ thread }) => thread)).toEqual([THREAD_ID, NEW_THREAD_ID])
    expect(turns[1]!.body.turn_id).not.toBe(turns[0]!.body.turn_id)
    expect(turns[1]!.body.text).toBe('Tu es là ?')
  })

  it('écrit le texte de Popote comme du texte : ni HTML, ni lien, ni image', async () => {
    assistant({ answer: replies([{ t: 'gras', v: '<img src=x onerror="alert(1)">' }, { t: 'txt', v: ' <a href="https://ailleurs.example">ici</a>' }]) })
    const { user, sheet } = await openPopote()
    await user.type(field(), 'Montre-moi{Enter}')
    await waitFor(() => expect(bubbles().at(-1)).toBe('popote : <img src=x onerror="alert(1)"> <a href="https://ailleurs.example">ici</a>'))
    expect(sheet.querySelector('img, a')).toBeNull()
  })

  it('fermer la feuille ne coupe pas le tour : rouverte, elle montre la réponse', async () => {
    const stream = turnStream()
    let keep: Keep = () => undefined
    const { turns } = assistant({
      answer: (_turn, _index, keepTurn) => {
        keep = keepTurn
        return stream.response()
      },
    })
    const { user } = await openPopote()
    await user.type(field(), 'Et le budget ?{Enter}')
    await waitFor(() => expect(turns).toHaveLength(1))
    await user.click(screen.getByRole('button', { name: texts.popote.close }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const segments: Segment[] = [{ t: 'txt', v: '1 150 € pour finir novembre.' }]
    keep(segments)
    await stream.push('fin', reply(turns[0]!.body.turn_id, segments))
    await user.click(screen.getByRole('button', { name: texts.talkBar.prompt }))
    await screen.findByRole('dialog', { name: texts.popote.title })
    await waitFor(() => expect(bubbles().slice(-2)).toEqual(['person : Et le budget ?', 'popote : 1 150 € pour finir novembre.']))
  })

  describe('le repos de Popote (§ 8)', () => {
    const resting = (backAt: string | null, cause: AssistantLimit['cause'] = 'day'): AssistantLimit => ({ ...NORMAL, available: false, mode: 'rest', cause, back_at: backAt })
    const limitIs = (limit: AssistantLimit) => server.use(http.get(`${API}/assistant/limite`, () => HttpResponse.json(limit)))

    it('s’ouvre endormie : « Je me repose », l’heure de retour, le message, sans champ ni raccourcis, et sa propre annonce', async () => {
      assistant()
      limitIs(resting('2026-11-14T05:00:00Z'))
      const user = userEvent.setup()
      mountHome({ reduced: true })
      await user.click(await screen.findByRole('button', { name: texts.talkBar.prompt }))
      const sheet = await screen.findByRole('dialog', { name: texts.popote.resting.title })
      expect(sheet).toHaveTextContent('De retour demain à 6 h.')
      await waitFor(() => expect(bubbles().at(-1)).toBe('popote : J’ai beaucoup parlé aujourd’hui : je ne réponds plus jusqu’à demain matin. Tout le reste de l’appli marche.'))
      expect(within(log()).getByText(texts.popote.resting.tomorrow.strong).tagName).toBe('STRONG')
      expect(field()).toBeDisabled()
      for (const shortcut of texts.popote.shortcuts) expect(within(sheet).queryByRole('button', { name: shortcut })).toBeNull()
      expect(potState()).toBe('sommeil')
      await waitFor(() => expect(within(sheet).getByRole('status')).toHaveTextContent(texts.popote.resting.announce))
      expect(await verifieAxe(document.body)).toEqual([])
    })

    it('un retour plus lointain que demain ne promet pas demain', async () => {
      assistant()
      limitIs(resting('2026-12-01T05:30:00Z', 'month'))
      const user = userEvent.setup()
      mountHome({ reduced: true })
      await user.click(await screen.findByRole('button', { name: texts.talkBar.prompt }))
      const sheet = await screen.findByRole('dialog', { name: texts.popote.resting.title })
      await waitFor(() => expect(bubbles().at(-1)).toBe('popote : Tout le reste de l’appli marche.'))
      // Ni la ligne, ni le message, ni l'annonce de la marmite.
      expect(sheet).not.toHaveTextContent(/demain/)
    })

    it('le refus `429 limite_assistant` pendant un envoi l’endort, et le message ne reste pas en suspens', async () => {
      assistant({
        answer: () => HttpResponse.json(problem(429, 'limite_assistant'), { status: 429, headers: { 'Content-Type': 'application/problem+json', 'Retry-After': String(10 * 3600) } }),
      })
      const { user } = await openPopote()
      limitIs(resting('2026-11-14T05:00:00Z'))
      await user.type(field(), 'Encore une question{Enter}')
      await screen.findByRole('heading', { name: texts.popote.resting.title })
      await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent('De retour demain à 6 h.'))
      expect(bubbles()).not.toContain('person : Encore une question')
      expect(field()).toBeDisabled()
    })

    it('l’événement `limite` du flux l’endort aussi', async () => {
      const segments: Segment[] = [{ t: 'txt', v: 'Je file me reposer.' }]
      assistant({
        answer: (turn, _index, keep) => {
          keep(segments)
          return turnStream(['limite', { back_at: '2026-11-14T05:30:00Z' }], ['fin', { ...reply(turn.body.turn_id, segments), mode: 'rest', back_at: '2026-11-14T05:30:00Z' }]).response()
        },
      })
      const { user } = await openPopote()
      limitIs(resting('2026-11-14T05:30:00Z'))
      await user.type(field(), 'Dernière question{Enter}')
      await screen.findByRole('heading', { name: texts.popote.resting.title })
      await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent('De retour demain à 6 h 30.'))
      expect(bubbles()).toContain('popote : Je file me reposer.')
    })
  })

  describe('les actions d’une réponse', () => {
    const go = (screen: string, title: string, params: Record<string, string> = {}) => ({ type: 'go' as const, screen, title, params })

    it('une question porte ses choix connus ; un bouton emmène vers l’écran et ferme la feuille', async () => {
      // L'écran visé garde sa propre règle : seul le responsable y entre, pour l'autre personne du foyer.
      server.use(
        http.get(`${API}/me`, () => HttpResponse.json(SAM_MOI)),
        http.get(`${API}/household`, () => HttpResponse.json(foyerDe(SAM_MEMBER, LEA))),
      )
      const actions = [
        { type: 'ask' as const, question: 'Tes objectifs, ou ceux du foyer ?', choices: [go('/reglages/objectifs', 'Mes objectifs'), go('/adieu', 'Partir')] },
        go('/foyer/retirer/$id', 'M’y emmener', { id: LEA_ID }),
      ]
      assistant({
        answer: (turn, index, keep) => {
          keep([{ t: 'txt', v: 'Voilà.' }])
          return HttpResponse.json({ ...reply(turn.body.turn_id, [{ t: 'txt', v: 'Voilà.' }]), action: actions[index] })
        },
      })
      const { user, routeur } = await openPopote()
      await user.type(field(), 'Mes objectifs ?{Enter}')
      await waitFor(() => expect(plain(log().textContent)).toContain('Tes objectifs, ou ceux du foyer ?'))
      expect(within(log()).getByRole('button', { name: 'Mes objectifs' })).toBeTruthy()
      expect(within(log()).queryByRole('button', { name: 'Partir' })).toBeNull()
      await user.type(field(), 'Retirer Léa ?{Enter}')
      await waitFor(() => expect(within(log()).queryByRole('button', { name: 'Mes objectifs' })).toBeNull())
      await user.click(await within(log()).findByRole('button', { name: 'M’y emmener' }))
      await waitFor(() => expect(routeur.state.location.pathname).toBe(`/foyer/retirer/${LEA_ID}`))
      await waitFor(() => expect(screen.queryByRole('dialog', { name: texts.popote.title })).toBeNull())
    })

    it('une destination inconnue n’a pas de bouton', async () => {
      assistant({
        answer: (turn, _index, keep) => {
          keep([{ t: 'txt', v: 'Par là.' }])
          return HttpResponse.json({ ...reply(turn.body.turn_id, [{ t: 'txt', v: 'Par là.' }]), action: go('/adieu', 'Partir') })
        },
      })
      const { user } = await openPopote()
      await user.type(field(), 'Je veux partir{Enter}')
      await waitFor(() => expect(bubbles().at(-1)).toBe('popote : Par là.'))
      expect(within(log()).queryByRole('button', { name: 'Partir' })).toBeNull()
    })
  })

  it('est un dialogue nommé dont le fil est un `log`, sans violation axe', async () => {
    assistant()
    await openPopote()
    await waitFor(() => expect(bubbles()).toHaveLength(2))
    expect(log()).toBeInTheDocument()
    expect(await verifieAxe(document.body)).toEqual([])
  })
})
