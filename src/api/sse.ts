import { ErreurReseau } from './erreurs'

/** Un événement d'un flux `text/event-stream` : son nom (`message` sans `event:`) et ses données, lignes jointes par `\n`. */
export interface ServerSentEvent {
  event: string
  data: string
}

const LINE_END = /\r\n|\r|\n/

/**
 * Lit un flux `text/event-stream` (WHATWG, « Server-sent events », § 9.2.6) événement par événement : les commentaires (le battement
 * de l'API), `id` et `retry` sont ignorés, un bloc sans `data` n'est pas un événement, et un dernier bloc sans sa ligne vide est
 * perdu (le flux a été coupé avant). `EventSource` ne convient pas : il ne fait que des `GET`, sans corps ni en-têtes.
 *
 * Rien pendant `idleMs`, battement compris : le corps est coupé et la lecture lève `ErreurReseau` délai. Un corps rompu lève
 * `ErreurReseau` coupure ; une annulation de l'appelant (`AbortError`) passe telle quelle.
 */
export async function* readServerSentEvents(body: ReadableStream<Uint8Array>, { idleMs }: { idleMs: number }): AsyncGenerator<ServerSentEvent> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let pending = ''
  let event = ''
  let data: string[] = []
  try {
    for (;;) {
      const { done, value } = await readWithin(reader, idleMs)
      let text = pending + decoder.decode(value, { stream: !done })
      // Un `\r` en fin de morceau attend peut-être son `\n` : coupé là, `\r\n` compterait deux fins de ligne.
      const heldBack = !done && text.endsWith('\r') ? '\r' : ''
      if (heldBack) text = text.slice(0, -1)
      const lines = text.split(LINE_END)
      // La dernière ligne n'est peut-être pas finie : elle attend le morceau suivant.
      pending = (lines.pop() ?? '') + heldBack
      for (const line of lines) {
        if (line === '') {
          if (data.length > 0) yield { event: event || 'message', data: data.join('\n') }
          event = ''
          data = []
          continue
        }
        if (line.startsWith(':')) continue
        const colon = line.indexOf(':')
        const field = colon === -1 ? line : line.slice(0, colon)
        const raw = colon === -1 ? '' : line.slice(colon + 1)
        const content = raw.startsWith(' ') ? raw.slice(1) : raw
        if (field === 'event') event = content
        else if (field === 'data') data.push(content)
      }
      if (done) return
    }
  } finally {
    // Arrêt avant la fin (l'appelant sort de sa boucle, ou une erreur) : le corps est relâché, la connexion fermée.
    reader.cancel().catch(() => {})
  }
}

async function readWithin(reader: ReadableStreamDefaultReader<Uint8Array>, idleMs: number): Promise<ReadableStreamReadResult<Uint8Array>> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const silence = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new ErreurReseau('delai', { cause: new DOMException('Flux muet', 'TimeoutError') })), idleMs)
  })
  try {
    return await Promise.race([reader.read(), silence])
  } catch (error) {
    if (error instanceof ErreurReseau || isAbort(error)) throw error
    throw new ErreurReseau('coupure', { cause: error })
  } finally {
    clearTimeout(timer)
  }
}

const isAbort = (error: unknown) => typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
