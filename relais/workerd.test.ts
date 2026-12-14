import { once } from 'node:events'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { unstable_readConfig, unstable_startWorker } from 'wrangler'

/**
 * Le relais tourne ici dans workerd, le moteur de Cloudflare, devant une fausse API locale. Son délai (`AbortSignal.timeout`) ne coupe pas
 * le corps d'une réponse qu'il rend sans la lire ; il le couperait si le Worker le lisait ou le faisait passer par un `TransformStream`.
 * Seul le vrai moteur le montre : un test à l'horloge simulée devrait supposer la réponse (#353).
 */

/** Un long tour de l'assistant : 60 s de flux, un événement toutes les 200 ms. */
const EVENT_COUNT = 300
const INTERVAL_MS = 200
const STREAM_DURATION_MS = EVENT_COUNT * INTERVAL_MS
/** Juste au-delà des 30 s que le relais accorde à `/api/v1/me`. */
const LATE_HEADERS_MS = 31_000

function stream(response: ServerResponse) {
  response.writeHead(200, { 'Content-Type': 'text/event-stream' })
  let sent = 0
  const timer = setInterval(() => {
    response.write(`data: ${sent++}\n\n`)
    if (sent === EVENT_COUNT) {
      clearInterval(timer)
      response.end()
    }
  }, INTERVAL_MS)
  response.on('close', () => clearInterval(timer))
}

function answerLate(response: ServerResponse) {
  const timer = setTimeout(() => response.end('{}'), LATE_HEADERS_MS)
  response.on('close', () => clearTimeout(timer))
}

const api = createServer((request, response) => {
  if (request.url === '/api/v1/threads/fil-1/messages') stream(response)
  else if (request.url === '/api/v1/me') answerLate(response)
  else response.writeHead(404).end()
})

let relay: Awaited<ReturnType<typeof unstable_startWorker>>
let address: URL

beforeAll(async () => {
  api.listen(0, '127.0.0.1')
  await once(api, 'listening')
  const { port } = api.address() as AddressInfo
  // La configuration déployée, sans les fichiers du front : le relais ne les sert pas sous /api, et `dist` n'existe qu'après le build.
  relay = await unstable_startWorker({
    config: { ...unstable_readConfig({ config: 'wrangler.jsonc' }), assets: undefined },
    bindings: {
      API_ORIGIN: { type: 'plain_text', value: `http://127.0.0.1:${port}` },
      RELAY_SECRET: { type: 'secret_text', value: 'secret-de-test-pas-un-vrai' },
    },
    sendMetrics: false,
    dev: { server: { hostname: '127.0.0.1', port: 0 }, inspector: false, watch: false, persist: false, logLevel: 'none' },
  })
  address = await relay.url
}, 60_000)

afterAll(async () => {
  await relay?.dispose()
  api.closeAllConnections()
  api.close()
})

// Chaque attente dure plus de 30 s : elles courent ensemble.
describe.concurrent('relais dans workerd — le délai ne borne que l’attente des en-têtes', () => {
  it('laisse passer en entier un tour de l’assistant diffusé pendant 60 s', async () => {
    const start = performance.now()

    const response = await fetch(new URL('/api/v1/threads/fil-1/messages', address), { method: 'POST' })
    const body = await response.text()

    expect(response.status).toBe(200)
    expect(body.match(/^data: /gm)).toHaveLength(EVENT_COUNT)
    expect(performance.now() - start).toBeGreaterThanOrEqual(STREAM_DURATION_MS)
  }, STREAM_DURATION_MS + 20_000)

  it('rend 502 quand les en-têtes de /api/v1/me tardent au-delà de 30 s', async () => {
    const start = performance.now()

    const response = await fetch(new URL('/api/v1/me', address))

    expect(response.status).toBe(502)
    expect(await response.json()).toMatchObject({ code: 'api_indisponible' })
    expect(performance.now() - start).toBeLessThan(LATE_HEADERS_MS)
  }, LATE_HEADERS_MS + 20_000)
})
