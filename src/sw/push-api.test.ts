// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerSubscription } from './push-api'

const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/secret-de-l-abonnement'
const KEYS = { p256dh: 'BPublique', auth: 'Secret16' }

/** Un abonnement du navigateur : son `toJSON()` porte aussi `expirationTime`, que le contrat refuse (`extra="forbid"`). */
const subscription = (json: PushSubscriptionJSON = { endpoint: ENDPOINT, expirationTime: null, keys: KEYS }) =>
  ({ toJSON: () => json }) as unknown as PushSubscription

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue(new Response(JSON.stringify({ id: 'a1' }), { status: 201 }))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const sent = (call = 0) => {
  const [url, init] = fetchMock.mock.calls[call] ?? []
  return { url, init: init ?? {}, headers: new Headers(init?.headers) }
}

describe('registerSubscription', () => {
  it('poste l’abonnement à l’API, avec la session et les en-têtes que l’API exige', async () => {
    await registerSubscription(subscription())
    const { url, init, headers } = sent()
    expect(url).toBe('/api/v1/me/push-subscriptions')
    expect(init).toMatchObject({ method: 'POST', credentials: 'same-origin', cache: 'no-store' })
    expect(headers.get('Content-Type')).toBe('application/json')
    expect(headers.get('X-Popote-Client')).toBe('web')
    expect(headers.get('Idempotency-Key')).toMatch(/^"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"$/)
  })

  it('n’envoie que l’adresse et les deux clés (le contrat refuse tout autre champ)', async () => {
    await registerSubscription(subscription({ endpoint: ENDPOINT, expirationTime: 1_800_000_000_000, keys: { ...KEYS, autre: 'x' } }))
    expect(JSON.parse(String(sent().init.body))).toEqual({ endpoint: ENDPOINT, keys: KEYS })
  })

  it('tire une clé d’idempotence neuve à chaque enregistrement', async () => {
    await registerSubscription(subscription())
    await registerSubscription(subscription())
    expect(sent(0).headers.get('Idempotency-Key')).not.toBe(sent(1).headers.get('Idempotency-Key'))
  })

  it.each([
    ['sans adresse', { keys: KEYS }],
    ['sans clés', { endpoint: ENDPOINT }],
    ['sans secret', { endpoint: ENDPOINT, keys: { p256dh: KEYS.p256dh } }],
  ])('refuse un abonnement %s, sans rien envoyer', async (_name, json) => {
    await expect(registerSubscription(subscription(json))).rejects.toThrow('abonnement incomplet')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([401, 422, 503])('lève sur un refus %i, sans jamais citer l’adresse de l’abonnement', async (status) => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ detail: ENDPOINT }), { status }))
    const error: unknown = await registerSubscription(subscription()).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(Error)
    expect(String(error)).toContain(String(status))
    expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain('secret-de-l-abonnement')
  })
})
