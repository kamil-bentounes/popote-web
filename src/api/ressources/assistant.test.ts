import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { ErreurReseau, TropDeDemandes } from '../erreurs'
import { sendTurn, TurnInterrupted, type TurnProgress, type TurnRequest } from './assistant'

// Un tour de Popote, en flux : les événements de l'API (`popote-api`, `ia/sse.py`), tels qu'elle les écrit.

const MESSAGES = 'http://localhost:3000/api/v1/threads/:id/messages'
const TURN: TurnRequest = { turn_id: '00000000-0000-4000-8000-000000000001', text: 'Reste quoi au congélateur ?', screen: '/', target: null }
const REPLY = { turn_id: TURN.turn_id, segments: [{ t: 'gras', v: '12 parts de chili' }, { t: 'txt', v: ', rien d’autre.' }], action: null, mode: 'normal', back_at: null, reduced_reason: null, remaining_today: null, served_by: null }

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const event = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`
/*
 * Le flux reste ouvert après ses événements : le tour doit finir sur `fin` ou `erreur` sans attendre la fermeture (et happy-dom lève
 * une erreur hors du test quand un corps qu'on a annulé se ferme ensuite). `closed` le ferme.
 */
const stream = (chunks: string[], { closed = false } = {}) =>
  new HttpResponse(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk))
        if (closed) controller.close()
      },
    }),
    { headers: { 'Content-Type': 'text/event-stream' } },
  )

async function play() {
  const progress: TurnProgress[] = []
  const reply = await sendTurn('f1', TURN, (step) => progress.push(step))
  return { reply, progress }
}

describe('sendTurn', () => {
  it('envoie le tour au fil, passe le texte dès qu’il est écrit, et rend la réponse de `fin`', async () => {
    let received: unknown
    serveur.use(
      http.post(MESSAGES, async ({ request, params }) => {
        received = { thread: params.id, body: await request.json() }
        return stream([event('fil', { turn_id: TURN.turn_id }), ': battement\n\n', event('etat', { etat: 'pense' }), event('texte', { segments: REPLY.segments }), event('fin', REPLY)])
      }),
    )
    const { reply, progress } = await play()
    expect(received).toEqual({ thread: 'f1', body: TURN })
    expect(progress).toEqual([{ kind: 'text', segments: REPLY.segments }])
    expect(reply).toEqual(REPLY)
  })

  it('rend la réponse gardée d’un tour déjà fini, en JSON', async () => {
    serveur.use(http.post(MESSAGES, () => HttpResponse.json(REPLY)))
    expect(await play()).toEqual({ reply: REPLY, progress: [] })
  })

  it('dit le repos de Popote, et sa réponse en mode `rest`', async () => {
    const resting = { ...REPLY, segments: [], mode: 'rest', back_at: '2026-11-14T05:00:00Z' }
    serveur.use(http.post(MESSAGES, () => stream([event('limite', { back_at: resting.back_at }), event('fin', resting)])))
    expect(await play()).toEqual({ reply: resting, progress: [{ kind: 'rest', backAt: resting.back_at }] })
  })

  it('garde, en mode réduit, la raison, le reste du jour et le modèle servi ; une valeur mal formée devient nulle', async () => {
    const reduced = { ...REPLY, mode: 'reduced', reduced_reason: 'day', remaining_today: 3, served_by: 'Mistral · mistral-small' }
    serveur.use(http.post(MESSAGES, () => HttpResponse.json(reduced)))
    expect((await play()).reply).toEqual(reduced)

    serveur.use(http.post(MESSAGES, () => HttpResponse.json({ ...reduced, reduced_reason: 'lune', remaining_today: -1, served_by: 42 })))
    expect((await play()).reply).toEqual({ ...reduced, reduced_reason: null, remaining_today: null, served_by: null })
  })

  it('écarte un segment mal formé et garde le texte tel quel, balises comprises', async () => {
    const segments = [{ t: 'gras', v: '<img src=x onerror=alert(1)>' }, { t: 'lien', v: 'https://ailleurs.example' }, { t: 'txt', v: 42 }, { t: 'txt', v: 'fin' }]
    serveur.use(http.post(MESSAGES, () => stream([event('fin', { ...REPLY, segments, action: { type: 'go', screen: '/frigo', title: 'Ouvrir', params: {} } })])))
    const { reply } = await play()
    expect(reply.segments).toEqual([{ t: 'gras', v: '<img src=x onerror=alert(1)>' }, { t: 'txt', v: 'fin' }])
    expect(reply.action).toBeNull()
  })

  it.each(['panne', 'delai', 'fil_perdu'])('lève TurnInterrupted quand le flux se clôt par `erreur` (%s)', async (issue) => {
    serveur.use(http.post(MESSAGES, () => stream([event('fil', { turn_id: TURN.turn_id }), event('erreur', { issue })])))
    await expect(play()).rejects.toEqual(new TurnInterrupted(issue))
  })

  it('lève une coupure quand le flux se clôt sans réponse', async () => {
    serveur.use(http.post(MESSAGES, () => stream([event('texte', { segments: REPLY.segments }), 'event: fin\ndata: {"tur'], { closed: true })))
    await expect(play()).rejects.toSatisfy((error) => error instanceof ErreurReseau && error.nature === 'coupure')
  })

  it('traduit un refus de l’API : `429 limite_assistant` est un TropDeDemandes avec son attente', async () => {
    serveur.use(
      http.post(MESSAGES, () =>
        HttpResponse.json(
          { type: 'https://notre-popote.fr/problemes/limite_assistant', title: 'Popote se repose', status: 429, code: 'limite_assistant' },
          { status: 429, headers: { 'Content-Type': 'application/problem+json', 'Retry-After': '3600' } },
        ),
      ),
    )
    await expect(play()).rejects.toSatisfy((error) => error instanceof TropDeDemandes && error.code === 'limite_assistant' && error.retryApresS === 3600)
  })
})
