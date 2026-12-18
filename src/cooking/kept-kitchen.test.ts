import 'fake-indexeddb/auto'
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { waitFor } from '@testing-library/react'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it } from 'vitest'
import { ErreurApi } from '../api/erreurs'
import { creeEmetteur } from '../api/evenements'
import { nouvelleCle } from '../api/idempotence'
import { rereadCooking } from '../api/ressources/cooking'
import type { Kitchen } from '../api/ressources/cooking-kitchen'
import { moiOptions } from '../api/ressources/moi'
import { routesProtegees } from '../api/routes-protegees'
import { card, keptKitchen, kitchen, LEA_COOK } from '../test/kitchen'
import { keptKitchenOptions, watchKeptKitchens } from './kept-kitchen'
import { forgetKitchens, KEPT_FOR_MS, keepKitchen, keptKitchenOf } from './kitchen-store'

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
})

const SAM = { household: 'f1', person: 'p1' }
const LEA = { household: 'f1', person: 'p2' }
const screenOf = (overrides: Partial<Kitchen> = {}): Kitchen => ({
  ...kitchen({ current: card('c1') }),
  undoable_dones: [],
  server_now: '2026-11-14T10:00:00Z',
  ...overrides,
})

/** Les sessions dont l'appareil garde encore une cuisine. */
async function sessionsKept(...sessions: string[]) {
  const found = await Promise.all(sessions.map((session) => keptKitchenOf(session)))
  return sessions.filter((_, rank) => found[rank] !== null)
}

/** Garder une cuisine telle qu'une version d'avant l'écrivait, sans passer par `keepKitchen`. */
function putAsBefore(kept: object) {
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('popote-cuisine', 1)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const transaction = request.result.transaction('cuisines', 'readwrite')
      transaction.objectStore('cuisines').put(kept)
      transaction.oncomplete = () => {
        request.result.close()
        resolve()
      }
      transaction.onerror = () => reject(transaction.error)
    }
  })
}

function watch() {
  const queryClient = new QueryClient()
  const emetteur = creeEmetteur()
  const stop = watchKeptKitchens({ queryClient, emetteur })
  return { queryClient, emetteur, stop }
}

describe('keepKitchen : la liste blanche (§ 19)', () => {
  it('ne garde ni prénom, ni ce que les autres ont à faire, ni un champ que l’API ajouterait', async () => {
    const screen = {
      ...screenOf({
        others: [{ cook_id: LEA_COOK, person_id: null, display_name: 'Tom', name: 'Tom', current: { step_id: 'l1', label_code: null, text: 'Rince.' } }],
        others_todo: [{ step_id: 'l2', label_code: null, text: 'Lave.', cook_id: LEA_COOK }],
      }),
      goal_kcal: 2_000,
    }
    await keepKitchen({ ...keptKitchen('s1'), kitchen: screen })

    const found = await keptKitchenOf('s1')
    expect(found?.kitchen.others).toEqual([
      { cook_id: LEA_COOK, person_id: null, display_name: null, name: null, current: { step_id: 'l1', label_code: null, text: 'Rince.' } },
    ])
    expect(found?.kitchen.others_todo).toEqual([])
    expect(found?.kitchen).not.toHaveProperty('goal_kcal')
  })

  it('garde le dos de la carte, ligne par ligne, sans un champ que l’API ajouterait', async () => {
    const line = { recipe_id: 'r1', text: '3 oignons', name: 'oignons', quantity: 3, unit: null, food: { id: 'a1', name: 'Oignon, cru', everyday_name: 'oignon' } }
    const widened = { ...line, food: { ...line.food, kcal: 40 }, stock: 2 }
    const { given_at: _givenAt, ...ahead } = card('c2', { ingredients: [widened] })
    const screen = screenOf({ current: card('c1', { ingredients: [widened] }), ahead: [{ ...ahead, not_before: null, after_done_min: null }] })
    await keepKitchen({ ...keptKitchen('s1'), kitchen: screen })

    const found = await keptKitchenOf('s1')
    expect(found?.kitchen.current?.ingredients).toEqual([line])
    expect(found?.kitchen.ahead[0]?.ingredients).toEqual([line])
  })

  it('garde le jour de la session et ses recettes, sans un champ que l’API ajouterait', async () => {
    const recipe = { recipe_id: 'r1', title: 'Curry', image_id: null, servings: 3, recipe_servings: 4 }
    const widened = { day: null, created_on: '2026-11-13', recipes: [{ ...recipe, kcal: 600 }], target_servings: 10, version: 3 }
    await keepKitchen({ ...keptKitchen('s1'), labels: widened })

    expect((await keptKitchenOf('s1'))?.labels).toEqual({ day: null, created_on: '2026-11-13', recipes: [recipe] })
  })

  it('garde ce qu’une carte d’avance attend après le « Fait » de la carte en cours', async () => {
    const { given_at: _givenAt, ...ahead } = card('c2')
    await keepKitchen({ ...keptKitchen('s1'), kitchen: screenOf({ ahead: [{ ...ahead, not_before: null, after_done_min: 20 }] }) })

    expect((await keptKitchenOf('s1'))?.kitchen.ahead[0]?.after_done_min).toBe(20)
  })

  it('une carte d’avance gardée par une version d’avant se relit sans rien attendre après le « Fait »', async () => {
    const { given_at: _givenAt, ...ahead } = card('c2')
    await keepKitchen(keptKitchen('s1'))
    await putAsBefore({ ...keptKitchen('s1'), kitchen: { ...screenOf(), ahead: [{ ...ahead, not_before: null }] } })

    expect((await keptKitchenOf('s1'))?.kitchen.ahead[0]?.after_done_min).toBeNull()
  })

  it('garde les aliments dont la session fait sans', async () => {
    await keepKitchen({ ...keptKitchen('s1'), kitchen: screenOf({ without_food_ids: ['a1'] }) })

    expect((await keptKitchenOf('s1'))?.kitchen.without_food_ids).toEqual(['a1'])
  })

  it('une cuisine gardée par une version d’avant « On fait sans » se relit sans aucun aliment dont on fait sans', async () => {
    const { without_food_ids: _withoutFoodIds, ...before } = screenOf()
    await keepKitchen(keptKitchen('s1'))
    await putAsBefore({ ...keptKitchen('s1'), kitchen: before })

    expect((await keptKitchenOf('s1'))?.kitchen.without_food_ids).toEqual([])
  })

  it('une cuisine gardée par une version d’avant les « Fait » annulables se relit sans aucun, et se garde de nouveau', async () => {
    await keepKitchen(keptKitchen('s1'))
    const { undoable_dones: _undoableDones, ...before } = screenOf()
    await putAsBefore({ ...keptKitchen('s1'), kitchen: before })

    const found = await keptKitchenOf('s1')
    expect(found?.kitchen.undoable_dones).toEqual([])
    await keepKitchen(found!)
    expect((await keptKitchenOf('s1'))?.kitchen.undoable_dones).toEqual([])
  })

  it('garde les aliments dont la session fait sans ; une cuisine gardée par une version d’avant se relit sans aucun', async () => {
    await keepKitchen({ ...keptKitchen('s1'), kitchen: screenOf({ without_food_ids: ['a3'] }) })
    expect((await keptKitchenOf('s1'))?.kitchen.without_food_ids).toEqual(['a3'])

    const { without_food_ids: _withoutFoodIds, ...before } = screenOf()
    await putAsBefore({ ...keptKitchen('s1'), kitchen: before })
    expect((await keptKitchenOf('s1'))?.kitchen.without_food_ids).toEqual([])
  })

  it('une cuisine gardée par une version d’avant les noms de tous les jours dit ses aliments sans les précisions de la table', async () => {
    const line = { recipe_id: 'r1', text: '3 oignons', name: 'oignons', quantity: 3, unit: null, food: { id: 'a1', name: 'Oignon, cru', everyday_name: 'Oignon' } }
    const { everyday_name: _everydayName, ...food } = line.food
    const before = { ...line, food }
    const { given_at: _givenAt, ...ahead } = card('c2')
    const screen = screenOf({ current: card('c1'), ahead: [{ ...ahead, not_before: null, after_done_min: null }] })
    await keepKitchen(keptKitchen('s1'))
    await putAsBefore({
      ...keptKitchen('s1'),
      kitchen: { ...screen, current: { ...screen.current, ingredients: [before] }, ahead: [{ ...screen.ahead[0], ingredients: [before] }] },
    })

    const found = await keptKitchenOf('s1')
    expect(found?.kitchen.current?.ingredients).toEqual([line])
    expect(found?.kitchen.ahead[0]?.ingredients).toEqual([line])
  })

  it('une cuisine gardée par une version d’avant le nom des lignes se relit, chaque ligne nommée par son texte', async () => {
    const line = { recipe_id: 'r1', text: '1 cuil. à café Piment doux', name: '1 cuil. à café Piment doux', quantity: 4, unit: 'c. à café', food: null }
    const { name: _name, ...before } = line
    const { given_at: _givenAt, ...ahead } = card('c2')
    const screen = screenOf({ current: card('c1'), ahead: [{ ...ahead, not_before: null, after_done_min: null }] })
    await keepKitchen(keptKitchen('s1'))
    await putAsBefore({
      ...keptKitchen('s1'),
      kitchen: { ...screen, current: { ...screen.current, ingredients: [before] }, ahead: [{ ...screen.ahead[0], ingredients: [before] }] },
    })

    const found = await keptKitchenOf('s1')
    expect(found?.kitchen.current?.ingredients).toEqual([line])
    expect(found?.kitchen.ahead[0]?.ingredients).toEqual([line])
  })

  it('de deux comptes qui gardent la même session, rend la plus récente', async () => {
    await keepKitchen(keptKitchen('s1', SAM, 1_000))
    await keepKitchen(keptKitchen('s1', LEA, 2_000))
    expect(await keptKitchenOf('s1')).toMatchObject(LEA)
  })
})

describe('watchKeptKitchens : la purge (§ 19)', () => {
  it('sur un appareil qui n’a jamais rien gardé, ni la purge ni la lecture ne créent la base ; la première cuisine gardée, si', async () => {
    const { stop } = watch()
    await forgetKitchens(() => true)
    expect(await keptKitchenOf('s1')).toBeNull()
    expect(await indexedDB.databases()).toEqual([])

    await keepKitchen(keptKitchen('s1'))
    expect(await sessionsKept('s1')).toEqual(['s1'])
    stop()
  })

  it('au démarrage, oublie ce qui a plus de 24 heures, d’un côté ou de l’autre de l’horloge', async () => {
    const now = Date.now()
    await keepKitchen(keptKitchen('ancienne', SAM, now - KEPT_FOR_MS - 1_000))
    await keepKitchen(keptKitchen('future', SAM, now + KEPT_FOR_MS + 1_000))
    await keepKitchen(keptKitchen('recente', SAM, now - 60_000))
    const { stop } = watch()

    expect(await sessionsKept('ancienne', 'future', 'recente')).toEqual(['recente'])
    stop()
  })

  it('à la réponse 401 d’une route protégée, oublie tout ; un 401 attendu (se connecter) ne touche à rien', async () => {
    await keepKitchen(keptKitchen('s1'))
    const { emetteur, stop } = watch()
    emetteur.emet('non-authentifie', { methode: 'POST', chemin: '/api/v1/auth/login', code: null })
    expect(await sessionsKept('s1')).toEqual(['s1'])

    const [methode, chemin] = routesProtegees[0].split(' ') as [string, string]
    emetteur.emet('non-authentifie', { methode, chemin, code: null })
    expect(await sessionsKept('s1')).toEqual([])
    stop()
  })

  it('quand le foyer prend fin, oublie tout', async () => {
    await keepKitchen(keptKitchen('s1'))
    const { emetteur, stop } = watch()
    emetteur.emet('aucun-foyer', { methode: 'GET', chemin: '/api/v1/cooking-sessions/{id}/kitchen' })
    expect(await sessionsKept('s1')).toEqual([])
    stop()
  })

  it('au changement de compte, oublie ce qu’un autre compte avait gardé', async () => {
    await keepKitchen(keptKitchen('s1', SAM))
    await keepKitchen(keptKitchen('s2', LEA))
    const { queryClient, stop } = watch()
    queryClient.setQueryData(moiOptions.queryKey, { id: LEA.person, household: { id: LEA.household } } as never)
    expect(await sessionsKept('s1', 's2')).toEqual(['s2'])
    stop()
  })

  it('une autre lecture rangée sous « moi » (les objectifs) n’est pas un changement de compte', async () => {
    await keepKitchen(keptKitchen('s1', SAM))
    const { queryClient, stop } = watch()
    expect(() => queryClient.setQueryData(['moi', 'objectifs'], { current: null })).not.toThrow()
    expect(await sessionsKept('s1')).toEqual(['s1'])
    stop()
  })

  it('quand la session quitte la cuisine, ou ne se lit plus, oublie ce qui était gardé d’elle', async () => {
    await Promise.all(['s1', 's2', 's3'].map((session) => keepKitchen(keptKitchen(session))))
    const { queryClient, stop } = watch()
    queryClient.setQueryData(keptKitchenOptions('s1').queryKey, keptKitchen('s1'))
    const read = (session: string) => ['cuisiner', 'session', session, 'cuisine', null] as const

    queryClient.setQueryData(read('s1'), { kitchen: screenOf({ session_state: 'paused' }), etag: null, readAt: 0 })
    expect(await sessionsKept('s1', 's2', 's3')).toEqual(['s1', 's2', 's3'])

    queryClient.setQueryData(read('s1'), { kitchen: screenOf({ session_state: 'to_store' }), etag: null, readAt: 0 })
    await queryClient
      .fetchQuery({
        queryKey: read('s2'),
        queryFn: () => Promise.reject(new ErreurApi({ status: 404, title: 'Introuvable', code: 'session_introuvable' })),
        retry: false,
      })
      .catch(() => undefined)
    expect(await sessionsKept('s1', 's2', 's3')).toEqual(['s3'])
    expect(queryClient.getQueryData(keptKitchenOptions('s1').queryKey)).toBeUndefined()
    stop()
  })
})

it('relire la session ne relit pas la file gardée : la page la tient à jour, l’appareil peut avoir une écriture de retard', async () => {
  const sent = { gesture: { key: 'g1', kind: 'out' as const, target_id: 't1' }, idempotencyKey: nouvelleCle() }
  await keepKitchen({ ...keptKitchen('s1'), pending: [sent] })
  const queryClient = new QueryClient()
  const page = new QueryObserver(queryClient, keptKitchenOptions('s1'))
  const stop = page.subscribe(() => undefined)
  await waitFor(() => expect(page.getCurrentResult().data?.pending).toEqual([sent]))
  queryClient.setQueryData(keptKitchenOptions('s1').queryKey, keptKitchen('s1'))

  await rereadCooking(queryClient, 's1')

  expect(queryClient.getQueryData(keptKitchenOptions('s1').queryKey)?.pending).toEqual([])
  stop()
})

it('forgetKitchens passe après une écriture demandée avant elle', async () => {
  const writing = keepKitchen(keptKitchen('s1'))
  const forgetting = forgetKitchens(() => true)
  await Promise.all([writing, forgetting])
  expect(await keptKitchenOf('s1')).toBeNull()
})
