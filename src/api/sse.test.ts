import { afterEach, describe, expect, it, vi } from 'vitest'
import { ErreurReseau } from './erreurs'
import { readServerSentEvents, type ServerSentEvent } from './sse'

const encoder = new TextEncoder()

/** Un corps qui livre ces morceaux un à un, tels quels : une coupure peut tomber n'importe où, au milieu d'une ligne ou d'un caractère. */
function body(...chunks: (string | Uint8Array)[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk)
      controller.close()
    },
  })
}

async function all(stream: ReadableStream<Uint8Array>, idleMs = 1_000): Promise<ServerSentEvent[]> {
  const events: ServerSentEvent[] = []
  for await (const event of readServerSentEvents(stream, { idleMs })) events.push(event)
  return events
}

afterEach(() => vi.useRealTimers())

describe('readServerSentEvents', () => {
  it('rend chaque événement à sa ligne vide, avec son nom et ses données', async () => {
    expect(await all(body('event: fil\ndata: {"turn_id":"t1"}\n\nevent: fin\ndata: {}\n\n'))).toEqual([
      { event: 'fil', data: '{"turn_id":"t1"}' },
      { event: 'fin', data: '{}' },
    ])
  })

  it('recolle un événement coupé en morceaux, jusqu’au milieu d’un caractère accentué', async () => {
    const bytes = encoder.encode('event: texte\ndata: {"v":"Ça mijote"}\n\n')
    const cut = bytes.indexOf(0xc3) + 1
    expect(await all(body('ev', bytes.slice(2, cut), bytes.slice(cut)))).toEqual([{ event: 'texte', data: '{"v":"Ça mijote"}' }])
  })

  it('ignore le battement (un commentaire), les champs inconnus et un bloc sans données', async () => {
    expect(await all(body(': battement\n\nid: 4\nretry: 10\n\nevent: rien\n\nevent: fin\ndata: 1\n\n'))).toEqual([{ event: 'fin', data: '1' }])
  })

  it('joint plusieurs lignes de données par un saut de ligne, et accepte CRLF, CR et un champ sans espace', async () => {
    expect(await all(body('event:a\r\ndata:un\r\ndata: deux\r\n\r\nevent: b\rdata: trois\r\r'))).toEqual([
      { event: 'a', data: 'un\ndeux' },
      { event: 'b', data: 'trois' },
    ])
  })

  it('ne compte qu’une fin de ligne pour un CRLF coupé entre deux morceaux', async () => {
    expect(await all(body('event: a\r', '\ndata: 1\r', '\n\r', '\n'))).toEqual([{ event: 'a', data: '1' }])
  })

  it('nomme `message` un événement sans nom', async () => {
    expect(await all(body('data: x\n\n'))).toEqual([{ event: 'message', data: 'x' }])
  })

  it('ne rend pas un dernier événement inachevé : le flux s’est arrêté avant sa ligne vide', async () => {
    expect(await all(body('event: fin\ndata: {"tronque"'))).toEqual([])
  })

  it('lève `ErreurReseau` coupure quand le corps se rompt en route', async () => {
    let pulls = 0
    const broken = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1
        if (pulls === 1) controller.enqueue(encoder.encode('event: fil\ndata: 1\n\n'))
        else controller.error(new TypeError('network error'))
      },
    })
    const events: ServerSentEvent[] = []
    const reading = (async () => {
      for await (const event of readServerSentEvents(broken, { idleMs: 1_000 })) events.push(event)
    })()
    await expect(reading).rejects.toSatisfy((error) => error instanceof ErreurReseau && error.nature === 'coupure')
    expect(events).toEqual([{ event: 'fil', data: '1' }])
  })

  it('lève `ErreurReseau` délai et coupe le corps quand plus rien n’arrive pendant `idleMs`, battement compris', async () => {
    vi.useFakeTimers()
    let cancelled = false
    let push: (text: string) => void = () => {}
    const silent = new ReadableStream<Uint8Array>({
      start(controller) {
        push = (text) => controller.enqueue(encoder.encode(text))
      },
      cancel() {
        cancelled = true
      },
    })
    const reading = all(silent, 40_000)
    const outcome = reading.catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(30_000)
    push(': battement\n\n')
    await vi.advanceTimersByTimeAsync(39_000)
    expect(cancelled).toBe(false)
    await vi.advanceTimersByTimeAsync(1_000)
    const error = await outcome
    expect(error).toBeInstanceOf(ErreurReseau)
    expect((error as ErreurReseau).nature).toBe('delai')
    expect(cancelled).toBe(true)
  })

  it('laisse passer telle quelle une annulation demandée par l’appelant', async () => {
    const controller = new AbortController()
    const endless = new ReadableStream<Uint8Array>({
      start(stream) {
        controller.signal.addEventListener('abort', () => stream.error(controller.signal.reason))
      },
    })
    const reading = all(endless)
    controller.abort()
    await expect(reading).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('relâche le corps quand l’appelant s’arrête avant la fin', async () => {
    let cancelled = false
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('event: a\ndata: 1\n\nevent: b\ndata: 2\n\n'))
      },
      cancel() {
        cancelled = true
      },
    })
    for await (const event of readServerSentEvents(stream, { idleMs: 1_000 })) {
      expect(event.event).toBe('a')
      break
    }
    expect(cancelled).toBe(true)
  })
})
