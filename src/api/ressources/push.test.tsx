import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { ReactNode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { ErreurApi } from '../erreurs'
import { nouvelleCle } from '../idempotence'
import { creeQueryClient } from '../query-client'
import {
  pushConfigOptions,
  pushSettingsOptions,
  pushSubscriptionsOptions,
  registerSubscription,
  useRegisterSubscription,
  useRemoveSubscription,
  useSendTestNotification,
  useSetPushSetting,
} from './push'

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const API = 'http://localhost:3000/api/v1'
const PROBLEME = { 'Content-Type': 'application/problem+json' }
const SUBSCRIPTION: PushSubscriptionJSON = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  expirationTime: null,
  keys: { p256dh: 'BNc', auth: 'tBH' },
}
const DEVICE = { id: '0b8f6a52-1c84-4a8e-9a43-3f7f8e0d2c11', browser: 'chrome', os: 'android', created_at: '2026-11-14T08:00:00Z', current: true }
const SETTINGS = { items: [{ world: 'budget' as const, enabled: true }, { world: 'fridge' as const, enabled: true }] }

function setup() {
  const queryClient = creeQueryClient()
  queryClient.setQueryData(pushConfigOptions.queryKey, { enabled: true, public_key: 'BA1H' })
  queryClient.setQueryData(pushSubscriptionsOptions.queryKey, { items: [], next_cursor: null })
  queryClient.setQueryData(pushSettingsOptions.queryKey, SETTINGS)
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  return { queryClient, wrapper }
}

const isStale = (queryClient: QueryClient, queryKey: readonly string[]) => queryClient.getQueryState(queryKey)?.isInvalidated === true

describe('les clés des ressources push', () => {
  it('sont précises, chacune la sienne', () => {
    expect([pushConfigOptions.queryKey, pushSubscriptionsOptions.queryKey, pushSettingsOptions.queryKey]).toEqual([
      ['push', 'config'],
      ['push', 'subscriptions'],
      ['push', 'settings'],
    ])
  })
})

describe('les lectures', () => {
  it('lisent la configuration, les appareils et les réglages', async () => {
    serveur.use(
      http.get(`${API}/push-config`, () => HttpResponse.json({ enabled: false, public_key: null })),
      http.get(`${API}/me/push-subscriptions`, () => HttpResponse.json({ items: [DEVICE], next_cursor: null })),
      http.get(`${API}/me/push-settings`, () => HttpResponse.json(SETTINGS)),
    )
    const queryClient = creeQueryClient()

    await expect(queryClient.fetchQuery(pushConfigOptions)).resolves.toEqual({ enabled: false, public_key: null })
    await expect(queryClient.fetchQuery(pushSubscriptionsOptions)).resolves.toEqual({ items: [DEVICE], next_cursor: null })
    await expect(queryClient.fetchQuery(pushSettingsOptions)).resolves.toEqual(SETTINGS)
  })
})

describe('registerSubscription', () => {
  it('n’envoie que l’adresse et les deux clés, avec la clé d’idempotence fournie', async () => {
    let received: { body: unknown; key: string | null } | undefined
    serveur.use(
      http.post(`${API}/me/push-subscriptions`, async ({ request }) => {
        received = { body: await request.json(), key: request.headers.get('Idempotency-Key') }
        return HttpResponse.json({ id: DEVICE.id }, { status: 201 })
      }),
    )
    const cle = nouvelleCle(() => 'cle-1')

    await expect(registerSubscription({ cle, subscription: SUBSCRIPTION })).resolves.toEqual({ id: DEVICE.id })
    expect(received).toEqual({ body: { endpoint: SUBSCRIPTION.endpoint, keys: { p256dh: 'BNc', auth: 'tBH' } }, key: '"cle-1"' })
  })

  it('refuse un abonnement incomplet sans appeler l’API', async () => {
    let calls = 0
    serveur.use(
      http.post(`${API}/me/push-subscriptions`, () => {
        calls += 1
        return HttpResponse.json({ id: DEVICE.id }, { status: 201 })
      }),
    )

    await expect(registerSubscription({ cle: nouvelleCle(), subscription: { endpoint: SUBSCRIPTION.endpoint } })).rejects.toThrow('abonnement incomplet')
    expect(calls).toBe(0)
  })

  it('rend le refus de l’API typé, lisible par son code', async () => {
    serveur.use(
      http.post(`${API}/me/push-subscriptions`, () =>
        HttpResponse.json(
          { type: 'https://popote.app/problemes/trop_d_abonnements_push', title: 'Trop d’appareils', status: 409, code: 'trop_d_abonnements_push', detail: '' },
          { status: 409, headers: PROBLEME },
        ),
      ),
    )

    const error = await registerSubscription({ cle: nouvelleCle(), subscription: SUBSCRIPTION }).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(ErreurApi)
    expect(error).toMatchObject({ status: 409, code: 'trop_d_abonnements_push' })
  })
})

describe('les écritures', () => {
  it('l’enregistrement périme la liste des appareils, et elle seule', async () => {
    serveur.use(http.post(`${API}/me/push-subscriptions`, () => HttpResponse.json({ id: DEVICE.id }, { status: 201 })))
    const { queryClient, wrapper } = setup()
    const { result } = renderHook(() => useRegisterSubscription(), { wrapper })

    await act(() => result.current.mutateAsync({ cle: nouvelleCle(), subscription: SUBSCRIPTION }))

    expect(isStale(queryClient, ['push', 'subscriptions'])).toBe(true)
    expect(isStale(queryClient, ['push', 'config'])).toBe(false)
    expect(isStale(queryClient, ['push', 'settings'])).toBe(false)
  })

  it('le retrait d’un appareil le supprime par son identifiant et périme la liste', async () => {
    let removed: string | undefined
    serveur.use(
      http.delete(`${API}/me/push-subscriptions/:id`, ({ params }) => {
        removed = String(params['id'])
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const { queryClient, wrapper } = setup()
    const { result } = renderHook(() => useRemoveSubscription(), { wrapper })

    await act(() => result.current.mutateAsync(DEVICE.id))

    expect(removed).toBe(DEVICE.id)
    expect(isStale(queryClient, ['push', 'subscriptions'])).toBe(true)
    expect(isStale(queryClient, ['push', 'settings'])).toBe(false)
  })

  it('un réglage posé remplace son monde dans le cache, sans relire les autres', async () => {
    let received: { world: string; body: unknown } | undefined
    serveur.use(
      http.put(`${API}/me/push-settings/:world`, async ({ params, request }) => {
        received = { world: String(params['world']), body: await request.json() }
        return HttpResponse.json({ world: 'fridge', enabled: false })
      }),
    )
    const { queryClient, wrapper } = setup()
    const { result } = renderHook(() => useSetPushSetting(), { wrapper })

    await act(() => result.current.mutateAsync({ world: 'fridge', enabled: false }))

    expect(received).toEqual({ world: 'fridge', body: { enabled: false } })
    expect(queryClient.getQueryData(pushSettingsOptions.queryKey)).toEqual({
      items: [{ world: 'budget', enabled: true }, { world: 'fridge', enabled: false }],
    })
    expect(isStale(queryClient, ['push', 'settings'])).toBe(false)
  })

  it('l’essai part vers l’appareil choisi avec sa clé d’idempotence, sans rien périmer', async () => {
    let received: { id: string; key: string | null } | undefined
    serveur.use(
      http.post(`${API}/me/push-subscriptions/:id/test-notifications`, ({ params, request }) => {
        received = { id: String(params['id']), key: request.headers.get('Idempotency-Key') }
        return HttpResponse.json({ state: 'queued' }, { status: 202 })
      }),
    )
    const { queryClient, wrapper } = setup()
    const { result } = renderHook(() => useSendTestNotification(), { wrapper })

    await act(() => result.current.mutateAsync({ cle: nouvelleCle(() => 'essai-1'), id: DEVICE.id }))

    expect(received).toEqual({ id: DEVICE.id, key: '"essai-1"' })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(queryClient.getQueryCache().findAll({ predicate: (query) => query.state.isInvalidated })).toEqual([])
  })
})
