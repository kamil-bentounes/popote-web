import 'fake-indexeddb/auto'
import { onlineManager } from '@tanstack/react-query'
import { act, screen, waitFor } from '@testing-library/react'
import { IDBFactory } from 'fake-indexeddb'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { creeEmetteur } from '../api/evenements'
import { nouvelleCle } from '../api/idempotence'
import { KITCHEN_POLL_MS, sendGesture, type OtherCook } from '../api/ressources/cooking-kitchen'
import { API, fakeCooking, mount, problem, SAM as ME, session, sessionId } from '../test/cooking'
import { LEA } from '../test/foyer'
import { card, CURRY, fakeKitchen, kitchen, LEA_COOK, SYNC_TOKEN, timer, TOM } from '../test/kitchen'
import { keptKitchenOf, keepKitchen, type KeptKitchen } from './kitchen-store'
import { watchKeptKitchens } from './kept-kitchen'
import { DESKTOP, setViewport } from '../test/viewport'

// La cuisine sans réseau (§ 19 ; K-C14) sur le VRAI arbre de routes : seule l'API est simulée, IndexedDB l'est en mémoire.
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  // IndexedDB (simulé) passe par `setImmediate` : une tâche simulée, perdue au retour des vraies horloges, bloquerait le test suivant.
  vi.useFakeTimers({
    shouldAdvanceTime: true,
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'],
  })
  onlineManager.setOnline(true)
  globalThis.indexedDB = new IDBFactory()
  server.use(http.get(`${API}/me`, () => HttpResponse.json(ME)))
})
afterEach(() => {
  vi.useRealTimers()
  server.resetHandlers()
})
afterAll(() => server.close())

const ID = sessionId(1)
const cooking = () =>
  session(1, { state: 'cooking', recipes: [{ recipe_id: CURRY, title: 'Curry', image_id: null, servings: 4, recipe_servings: 4 }] })

/** Mes cartes : `c1` en cours, puis celles que l'API donne d'avance. */
const c1 = card('c1')
const ahead = [
  { ...card('c2', { text: 'Rince le riz.' }), not_before: null, after_done_min: null },
  { ...card('c3', { text: 'Lance le riz.' }), not_before: null, after_done_min: null },
]
const lea = (text: string): OtherCook => ({
  cook_id: LEA_COOK,
  person_id: LEA.id,
  display_name: null,
  name: null,
  current: { step_id: 'l1', label_code: null, text },
})
const tom: OtherCook = { cook_id: TOM, person_id: null, display_name: 'Tom', name: 'Tom', current: null }

/** L'API fait avancer mes cartes à chaque « Fait » reçu, comme elle le ferait. */
function open(screen: Parameters<typeof kitchen>[0] = {}) {
  fakeCooking(server, [cooking()])
  const cards = [c1, ...ahead]
  const api = fakeKitchen(server, {
    screens: { me: kitchen({ current: c1, ahead, others: [lea('Rince la salade.')], ...screen }) },
    onGesture: (gesture, change) => {
      const rest = cards.slice(cards.findIndex((each) => each.step_id === gesture.target_id) + 1)
      change('me', { current: rest[0] ?? null, ahead: rest.slice(1).map((each) => ({ ...each, not_before: null, after_done_min: null })) })
    },
  })
  return { api, ...mount(`/cuisiner/session/${ID}/cuisine`) }
}

const heading = (name: string) => screen.findByRole('heading', { level: 2, name })
const done = () => screen.getByRole('button', { name: 'Fait' })
const skip = () => screen.getByRole('button', { name: 'Passer' })
const more = () => screen.getByRole('button', { name: 'Plus d’actions' })
const said = () => screen.getByRole('status', { name: 'Popote' }).textContent?.replace(/\s+/g, ' ').trim()
const offline = () => act(() => onlineManager.setOnline(false))
const online = () => act(() => onlineManager.setOnline(true))
const elapse = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
/** Ce que l'appareil garde de la session, quand il a fini de l'écrire. */
const keptOnDevice = async (pending: number) => {
  let kept: KeptKitchen | null = null
  await waitFor(async () => {
    kept = await keptKitchenOf(ID)
    expect(kept?.pending).toHaveLength(pending)
  })
  return kept as unknown as KeptKitchen
}

describe('« Fait » sans réseau (§ 19)', () => {
  it('montre la carte donnée d’avance, dit « En attente. », et la file part dans l’ordre au retour, à l’heure de chaque appui', async () => {
    const { api, user } = open()
    await heading('Émince 3 oignons.')
    offline()
    await user.click(done())
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Rince le riz.' })).toHaveFocus())
    expect(screen.getByText('En attente.')).toBeInTheDocument()
    await elapse(1_000)
    await user.click(done())
    await heading('Lance le riz.')
    await elapse(1_000)
    await user.click(done())
    expect((await screen.findByText('Pas d’autre carte sans réseau.', { selector: 'strong' })).closest('p')).toHaveTextContent(
      'Pas d’autre carte sans réseau. Garde l’écran allumé.',
    )
    expect(api.gestures).toEqual([])

    online()
    await waitFor(() => expect(api.gestures).toHaveLength(3))
    expect(api.gestures.map((gesture) => gesture.target_id)).toEqual(['c1', 'c2', 'c3'])
    expect(api.gestures.every((gesture) => gesture.sync_token === SYNC_TOKEN)).toBe(true)
    const [first, second, third] = api.gestures.map((gesture) => gesture.elapsed_ms ?? -1)
    expect(first).toBeGreaterThanOrEqual(0)
    expect(second).toBeGreaterThanOrEqual((first ?? 0) + 1_000)
    expect(third).toBeGreaterThanOrEqual((second ?? 0) + 1_000)
    expect(new Set(api.gestures.map((gesture) => gesture.key)).size).toBe(3)
    await waitFor(() => expect(screen.queryByText('En attente.')).not.toBeInTheDocument())
  })

  it('la carte d’avance qui attend une cuisson dit son heure : sortir le gâteau, pas avant la fin de la cuisson', async () => {
    const { user } = open({ ahead: [{ ...card('c2', { text: 'Sors le gâteau.' }), not_before: '2026-11-14T20:45:00Z', after_done_min: null }] })
    await heading('Émince 3 oignons.')
    offline()
    await user.click(done())

    await heading('Sors le gâteau.')
    expect(screen.getByText('Pas avant 21 h 45')).toBeInTheDocument()
  })

  it('la carte d’avance qui attend ce qui mijote seul après mon « Fait » dit son heure, comptée depuis l’appui', async () => {
    vi.setSystemTime(new Date('2026-11-14T19:00:00Z'))
    const { user } = open({
      ahead: [
        { ...card('c2', { text: 'Coupe le feu.' }), not_before: '2026-11-14T19:10:00Z', after_done_min: 20 },
        { ...card('c3', { text: 'Sors le gratin.' }), not_before: '2026-11-14T19:40:00Z', after_done_min: 25 },
      ],
    })
    await heading('Émince 3 oignons.')
    offline()
    await elapse(2 * 60_000)
    await user.click(done())

    await heading('Coupe le feu.')
    expect(screen.getByText('Pas avant 20 h 22'), 'le chili mijote 20 minutes à partir du « Fait » de 20 h 02').toBeInTheDocument()
    await elapse(1_000)
    await user.click(done())
    await heading('Sors le gratin.')
    expect(screen.getByText('Pas avant 20 h 40'), 'la fin du gratin, plus tardive, l’emporte').toBeInTheDocument()
  })

  it('l’anneau compte chaque « Fait » sans réseau, sans attendre l’API', async () => {
    const { user } = open()
    await heading('Émince 3 oignons.')
    offline()
    await user.click(done())
    await heading('Rince le riz.')

    expect(screen.getByText('8 / 31')).toBeInTheDocument()
    expect(screen.getByText('8 étapes faites sur 31')).toBeInTheDocument()
  })

  it('un « Fait » sans réseau que le plan refait refuse au retour le dit : il ne compte pas', async () => {
    fakeCooking(server, [cooking()])
    const api = fakeKitchen(server, {
      screens: { me: kitchen({ current: c1, ahead }) },
      onGesture: (_, change) => {
        change('me', { current: card('c9', { text: 'Lave la salade.' }), ahead: [] })
        return problem(409, 'plan_perime')
      },
    })
    const { user } = mount(`/cuisiner/session/${ID}/cuisine`)
    await heading('Émince 3 oignons.')
    offline()
    await user.click(done())
    await heading('Rince le riz.')

    online()
    expect(await heading('Lave la salade.')).toBeInTheDocument()
    await waitFor(() => expect(said()).toBe('Le plan a changé : ton « Fait » sans réseau ne compte pas. Regarde ta nouvelle carte.'))
    expect(api.gestures).toHaveLength(1)
    expect(screen.getByText('7 / 31')).toBeInTheDocument()
  })

  it('l’heure de l’appareil qui saute de 10 minutes ne change pas le temps écoulé que dit le geste', async () => {
    const { api, user } = open()
    await heading('Émince 3 oignons.')
    offline()
    vi.setSystemTime(Date.now() + 10 * 60_000)
    await user.click(done())
    await heading('Rince le riz.')

    online()
    await waitFor(() => expect(api.gestures).toHaveLength(1))
    expect(api.gestures[0]?.elapsed_ms).toBeLessThan(60_000)
  })

  it('un double appui ne fait qu’une carte : la suivante n’est pas faite d’un même geste', async () => {
    const { api, user } = open()
    await heading('Émince 3 oignons.')
    offline()
    await user.dblClick(done())

    expect(await heading('Rince le riz.')).toBeInTheDocument()
    online()
    await waitFor(() => expect(api.gestures).toHaveLength(1))
    expect(api.gestures[0]?.target_id).toBe('c1')
  })

  it('« Passer » sans réseau : la carte d’avance vient, et le geste part au retour avec le jeton de la dernière lecture', async () => {
    const { api, user } = open()
    await heading('Émince 3 oignons.')
    offline()
    await user.click(skip())
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Rince le riz.' })).toHaveFocus())
    expect(screen.getByText('En attente.')).toBeInTheDocument()
    expect(api.gestures).toEqual([])

    online()
    await waitFor(() => expect(api.gestures).toEqual([expect.objectContaining({ kind: 'skip', target_id: 'c1', sync_token: SYNC_TOKEN })]))
    await waitFor(() => expect(screen.queryByText('En attente.')).not.toBeInTheDocument())
  })

  it('sans réseau, une carte qu’une autre étape attend ne se passe pas : rien en file, la carte reste', async () => {
    const { api, user } = open({ current: card('c1', { passable: false }) })
    await heading('Émince 3 oignons.')
    offline()
    await user.click(skip())

    expect(said()).toBe('On ne peut pas la passer : une autre étape en a besoin.')
    expect(screen.getByRole('heading', { level: 2, name: 'Émince 3 oignons.' })).toBeInTheDocument()
    expect(screen.queryByText('En attente.')).not.toBeInTheDocument()
    online()
    await elapse(KITCHEN_POLL_MS)
    expect(api.gestures).toEqual([])
  })

  it('le bandeau de l’écran dit que l’écran continue, et qu’écran verrouillé rien ne sonne', async () => {
    open()
    await heading('Émince 3 oignons.')
    offline()
    expect(await screen.findByText('Écran verrouillé, aucune alarme ne sonne sans réseau.')).toBeInTheDocument()
    expect(screen.getAllByRole('status')[0]).toHaveTextContent(
      'Pas de réseau. Je continue ici ; garde l’écran allumé. Écran verrouillé, aucune alarme ne sonne sans réseau.',
    )
  })

  it('un envoi qui échoue faute de réseau garde le geste en file : un nouvel appui le renvoie, sous la même clé de geste', async () => {
    const { api, user } = open()
    const failed: string[] = []
    let down = true
    server.use(
      http.post(`${API}/cooking-sessions/:id/gestures`, async ({ request }) => {
        if (!down) return
        failed.push(((await request.clone().json()) as { key: string }).key)
        return HttpResponse.error()
      }),
    )
    await heading('Émince 3 oignons.')
    await user.click(done())
    await elapse(30_000)
    await waitFor(() => expect(done()).not.toHaveAttribute('aria-disabled'))
    expect(failed.length).toBeGreaterThan(1)
    expect(screen.getByText('En attente.')).toBeInTheDocument()
    expect(api.gestures).toEqual([])

    down = false
    await user.click(done())
    expect(await heading('Rince le riz.')).toBeInTheDocument()
    expect(api.gestures.map((gesture) => gesture.key)).toEqual([failed[0]])
    expect(screen.queryByText('En attente.')).not.toBeInTheDocument()
  })
})

describe('la cuisine gardée sur l’appareil (§ 19 ; K-C14)', () => {
  it('rechargée sans réseau, l’écran garde la carte et la file, sans prénom ni qui écoute ; la file part au retour, sous le même compte', async () => {
    const first = open({ others: [lea('Rince la salade.'), tom], hands_free: { person_id: LEA.id, mine: false } })
    await heading('Émince 3 oignons.')
    offline()
    await first.user.click(done())
    await heading('Rince le riz.')
    const kept = await keptOnDevice(1)
    first.unmount()

    // Le relevé brut de l'appareil : ni prénom, ni ce que les autres ont à faire.
    expect(kept.kitchen.others.map((cook) => cook.display_name)).toEqual([null, null])
    expect(JSON.stringify(kept)).not.toMatch(/Tom|Sam|Léa/)
    expect(kept.kitchen.hands_free).toBeNull()

    const { api } = open({ others: [lea('Rince la salade.'), tom] })
    expect(await heading('Rince le riz.')).toBeInTheDocument()
    expect(screen.getByText('En attente.')).toBeInTheDocument()
    expect(screen.getByText('L’autre cuisinier : Rince la salade.')).toBeInTheDocument()
    expect(api.gestures).toEqual([])

    online()
    await waitFor(() => expect(api.gestures).toHaveLength(1))
    expect(api.gestures[0]).toMatchObject({ kind: 'done', target_id: 'c1', sync_token: SYNC_TOKEN })
    expect(api.gestures[0]?.key).toBe(kept.pending[0]?.gesture.key)
  })

  it('rechargée sans réseau sur le PC, l’écran garde le nom de la session et les titres des recettes ; l’autre cuisinier se dit sans majuscule au milieu d’une phrase', async () => {
    setViewport(DESKTOP)
    const timersIn = [timer('t1', 10 * 60_000, { recipe_ids: [CURRY] })]
    const first = open({ others: [lea('Rince la salade.')], timersIn })
    await heading('Émince 3 oignons.')
    expect(screen.getByRole('heading', { level: 1, name: /^Session du 13/ })).toBeInTheDocument()
    await waitFor(async () => expect((await keptKitchenOf(ID))?.labels?.recipes.map(({ title }) => title)).toEqual(['Curry']))
    offline()
    first.unmount()

    open({ others: [lea('Rince la salade.')], timersIn })
    expect(await heading('Émince 3 oignons.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: /^Session du 13/ })).toBeInTheDocument()
    expect(screen.queryByText(/Sans titre/)).not.toBeInTheDocument()
    expect(screen.getByText(/Four · Curry/)).toBeInTheDocument()
    expect(screen.getByText('À l’autre cuisinier')).toBeInTheDocument()
  })

  it('rechargée après un « Fait », « … » propose encore de l’annuler, sous la clé de ce « Fait » ; annulé, il ne revient plus', async () => {
    const first = open()
    await heading('Émince 3 oignons.')
    await first.user.click(done())
    await heading('Rince le riz.')
    await waitFor(async () => expect((await keptKitchenOf(ID))?.lastDone?.gestureKey).toBe(first.api.gestures[0]?.key))
    first.unmount()

    const reloaded = mount(`/cuisiner/session/${ID}/cuisine`)
    await heading('Rince le riz.')
    await reloaded.user.click(more())
    await reloaded.user.click(await screen.findByRole('button', { name: 'Annuler le dernier Fait' }))

    await waitFor(() => expect(said()).toBe('Ton « Fait » est annulé.'))
    expect(first.api.cancellations).toEqual([first.api.gestures[0]?.key])
    await waitFor(async () => expect((await keptKitchenOf(ID))?.lastDone ?? null).toBeNull())
    reloaded.unmount()

    const again = mount(`/cuisiner/session/${ID}/cuisine`)
    await heading('Rince le riz.')
    await again.user.click(more())
    expect(await screen.findByRole('dialog', { name: 'En cuisine' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Annuler le dernier Fait' })).not.toBeInTheDocument()
  })

  it('un geste en attente ne se rejoue pas sous un autre compte : il est oublié', async () => {
    await keepKitchen({
      household: ME.household.id,
      person: 'une-autre-personne',
      session: ID,
      kitchen: { ...kitchen({ current: c1, ahead }), undoable_dones: [], server_now: new Date().toISOString() },
      readOn: Date.now(),
      pending: [{ gesture: { key: crypto.randomUUID(), kind: 'done', target_id: 'c1', cook_id: null }, idempotencyKey: nouvelleCle() }],
      savedOn: Date.now(),
    })
    onlineManager.setOnline(false)
    const { api } = open()
    expect(await heading('Rince le riz.')).toBeInTheDocument()
    expect(screen.getByText('En attente.')).toBeInTheDocument()

    online()
    expect(await heading('Émince 3 oignons.')).toBeInTheDocument()
    await waitFor(async () => expect(await keptKitchenOf(ID)).toBeNull())
    await elapse(KITCHEN_POLL_MS)
    expect(api.gestures).toEqual([])
    expect(screen.queryByText('En attente.')).not.toBeInTheDocument()
  })

  it('rien ne reste sur l’appareil quand la session quitte la cuisine', async () => {
    const { api, queryClient } = open()
    const stop = watchKeptKitchens({ queryClient, emetteur: creeEmetteur() })
    await heading('Émince 3 oignons.')
    await keptOnDevice(0)

    api.change('me', { session_state: 'to_store' })
    await elapse(KITCHEN_POLL_MS)
    await waitFor(async () => expect(await keptKitchenOf(ID)).toBeNull())
    stop()
  })
})

describe('sendGesture : l’heure d’un geste fait sans réseau', () => {
  const timed = () => ({
    gesture: { key: crypto.randomUUID(), kind: 'done' as const, target_id: 'c1', cook_id: null, sync_token: SYNC_TOKEN, elapsed_ms: 5_000 },
    idempotencyKey: nouvelleCle(),
  })

  it('une heure hors des bornes de l’API : le geste repart sans elle, même clé de geste, nouvelle clé d’envoi', async () => {
    const sent: { body: Record<string, unknown>; key: string | null }[] = []
    server.use(
      http.post(`${API}/cooking-sessions/:id/gestures`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        sent.push({ body, key: request.headers.get('Idempotency-Key') })
        return 'sync_token' in body
          ? problem(422, 'geste_hors_bornes')
          : HttpResponse.json({ step_id: 'c1', done_at: new Date().toISOString() })
      }),
    )
    const pending = timed()

    expect(await sendGesture(ID, pending)).toBe('written')
    expect(sent).toHaveLength(2)
    expect(sent[1]?.body).toEqual({ key: pending.gesture.key, kind: 'done', target_id: 'c1', cook_id: null })
    expect(sent[1]?.key).not.toBe(pending.idempotencyKey)
  })

  it('un jeton d’un autre compte est un refus : le geste ne repart pas', async () => {
    let posts = 0
    server.use(
      http.post(`${API}/cooking-sessions/:id/gestures`, () => {
        posts += 1
        return problem(422, 'jeton_de_synchro_invalide')
      }),
    )

    await expect(sendGesture(ID, timed())).rejects.toMatchObject({ status: 422, code: 'jeton_de_synchro_invalide' })
    expect(posts).toBe(1)
  })
})
