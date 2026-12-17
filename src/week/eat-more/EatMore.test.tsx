import { onlineManager } from '@tanstack/react-query'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { DishDetail } from '../../api/ressources/dish'
import type { MealEntryNoted, NewMealEntry } from '../../api/ressources/today'
import type { Week } from '../../api/ressources/week'
import { estCleIdempotence } from '../../api/idempotence'
import { today as todayTexts } from '../../textes/today'
import { week as texts } from '../../textes/week'
import { verifieAxe } from '../../test/axe'
import { dish, dishDetail, dishPortion, fridgeView } from '../../test/fridge'
import { refusal, weekPatchOf } from '../../test/meals'
import { API, bubbleText, DESSERT_HABIT, FROMAGE_BLANC, ME, mountWeek, plain, sayApi } from '../../test/week-screen'
import { day, LEA, SAM, week } from '../../test/week'

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => serveur.use(http.get(`${API}/me`, () => HttpResponse.json(ME))))
afterEach(() => {
  serveur.resetHandlers()
  onlineManager.setOnline(true)
})
afterAll(() => serveur.close())

const GRATIN = '00000000-0000-4000-8000-0000000000d1'
const CURRY = '00000000-0000-4000-8000-0000000000d2'
const CHILI = '00000000-0000-4000-8000-0000000000d3'
const part = (index: number) => `00000000-0000-4000-8000-0000000000e${index}`
const TONIGHT_ROW = 'dimanche 15, soir\u202f: rien de prévu'

const planned = (offset: number, personId: string, meal: 'lunch' | 'dinner' = 'dinner') => ({ day: day(offset), meal, person_id: personId, slot_version: 1 })
const FORBIDDEN = { eat: false, freeze: 'no' as const, take_out: false, discard: true, correct: false, remove: true, ate_expired: false }
const FROZEN = { place: 'freezer' as const, state: 'freezer' as const, urgency: { code: 'freezer_until' as const, until: '2027-02-01' } }

/**
 * Au frigo, le gratin a une part libre, une part prévue pour Léa demain soir, la part prévue de ce soir pour moi (jamais proposée) et
 * une part à jeter ; au congélateur, le curry a une part. Le chili a une part au congélateur, prévue pour moi demain midi, et une au
 * frigo, prévue pour moi mardi soir : la sélection les rend dans cet ordre, l'étagère prend celle de son lieu.
 */
const DETAILS: readonly DishDetail[] = [
  dishDetail('gratin', {
    dish: { dish_id: GRATIN },
    portions: [
      dishPortion({ portion_id: part(1) }),
      dishPortion({ portion_id: part(2), version: 3, for_person_id: LEA, planned_on: planned(1, LEA) }),
      dishPortion({ portion_id: part(3), planned_on: planned(0, SAM) }),
      dishPortion({ portion_id: part(4), state: 'to_discard', urgency: { code: 'to_discard', since: day(-1) }, allowed: FORBIDDEN }),
    ],
  }),
  dishDetail('curry', { dish: { dish_id: CURRY }, portions: [dishPortion({ portion_id: part(5), kcal: 490, protein_g: 14, ...FROZEN })] }),
  dishDetail('chili', {
    dish: { dish_id: CHILI },
    portions: [dishPortion({ portion_id: part(6), planned_on: planned(1, SAM, 'lunch'), ...FROZEN }), dishPortion({ portion_id: part(7), planned_on: planned(2, SAM) })],
  }),
]

const FRIDGE = fridgeView({
  fridge: { dishes: [dish('gratin', { dish_id: GRATIN, portions: 3, to_discard: 1, urgency: { code: 'eat_today' } }), dish('chili', { dish_id: CHILI, portions: 1 })] },
  freezer: { dishes: [dish('curry', { dish_id: CURRY, portions: 1, urgency: FROZEN.urgency }), dish('chili', { dish_id: CHILI, portions: 1, urgency: FROZEN.urgency })] },
})

/** Ce que le serveur rend d'une saisie notée ; l'écran ne lit que ses propositions de remplacement, puis relit la semaine. */
function noted(replacement_offers: MealEntryNoted['replacement_offers'] = []) {
  return HttpResponse.json({ entry: null, lines: [], lost_meals: [], patch: {}, release_offer: null, replacement_offers }, { status: 201 })
}

type Sent = { key: string | null; body: NewMealEntry }

/**
 * La semaine, le frigo, les fiches et leurs parts à manger (dans l'ordre des fiches, à jeter exclues), et les saisies : `fridge` à
 * chaque lecture du frigo (la dernière ensuite), `answer` à chaque saisie (par défaut : notée, sans proposition), `changed` à chaque
 * remplacement posé (par défaut : fait).
 */
function eatMoreApi(
  options: { before?: Week; fridge?: (() => Response)[]; dishes?: readonly DishDetail[]; answer?: () => Response; changed?: () => Response } = {},
) {
  const { before = week(), fridge = [() => HttpResponse.json(FRIDGE)], dishes = DETAILS } = options
  const details = new Map(dishes.map((detail) => [detail.dish.dish_id, detail]))
  const entries: Sent[] = []
  const changes: Record<string, unknown>[] = []
  const reads = { fridge: 0, week: 0, dishes: 0, selections: 0 }
  serveur.use(
    http.get(`${API}/me/week`, () => {
      reads.week += 1
      return HttpResponse.json(before)
    }),
    http.get(`${API}/me/fridge`, () => {
      reads.fridge += 1
      return fridge[Math.min(reads.fridge, fridge.length) - 1]!()
    }),
    http.get(`${API}/dishes/:id`, ({ params }) => {
      reads.dishes += 1
      return HttpResponse.json(details.get(String(params.id)))
    }),
    http.get(`${API}/dishes/:id/selections`, ({ params, request }) => {
      reads.selections += 1
      const url = new URL(request.url)
      expect(url.searchParams.get('gesture')).toBe('eat')
      const eatable = details.get(String(params.id))!.portions.filter((candidate) => candidate.allowed.eat)
      const portions = eatable.slice(0, Number(url.searchParams.get('count'))).map(({ portion_id, version }) => ({ portion_id, version }))
      return HttpResponse.json({ portions })
    }),
    http.post(`${API}/me/meal-entries`, async ({ request }) => {
      entries.push({ key: request.headers.get('Idempotency-Key'), body: (await request.json()) as NewMealEntry })
      return options.answer?.() ?? noted()
    }),
    http.post(`${API}/meal-changes`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      changes.push(body)
      if (options.changed !== undefined) return options.changed()
      return HttpResponse.json({ outcome: 'done', meals: [{ day: body.day, meal: body.meal }], consequences: [], week_patch: weekPatchOf(before) }, { status: 201 })
    }),
  )
  return { entries, changes, reads }
}

type User = ReturnType<typeof userEvent.setup>

async function opens(row = TONIGHT_ROW, title = 'Ce soir') {
  const user = userEvent.setup()
  mountWeek()
  await screen.findByRole('region', { name: 'mar. 17' })
  await user.click(screen.getByRole('button', { name: row }))
  const sheet = await screen.findByRole('dialog', { name: title })
  return { user, sheet }
}

/** Ouvre « Manger en plus » depuis la feuille de ce soir, et attend le frigo. */
async function eatsMore() {
  const { user, sheet } = await opens()
  await tap(user, sheet, texts.eatMore.open)
  await within(sheet).findByRole('list', { name: texts.eatMore.fridge })
  return { user, sheet }
}

const tap = (user: User, sheet: HTMLElement, name: string) => user.click(within(sheet).getByRole('button', { name }))
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
const title = (sheet: HTMLElement) => within(sheet).getByRole('heading', { level: 3, name: texts.eatMore.title })
const shelf = (sheet: HTMLElement, name: string) => within(sheet).getByRole('list', { name })
const counter = (sheet: HTMLElement, shelfName: string, dishName: string) => within(within(shelf(sheet, shelfName)).getByRole('group', { name: dishName }))
const more = (sheet: HTMLElement, shelfName: string, dishName: string) => counter(sheet, shelfName, dishName).getByRole('button', { name: texts.eatMore.more(dishName) })
const count = (sheet: HTMLElement, shelfName: string, dishName: string) => counter(sheet, shelfName, dishName).getByRole('status').textContent

/** Ajoute `times` parts du plat de l'étagère, chaque appui attendant que le « + » se rallume (les parts se lisent au premier). */
async function add(user: User, sheet: HTMLElement, shelfName: string, dishName: string, times = 1) {
  for (let index = 0; index < times; index += 1) {
    await waitFor(() => expect(more(sheet, shelfName, dishName)).not.toHaveAttribute('aria-disabled'))
    await user.click(more(sheet, shelfName, dishName))
  }
}

/** « C'est tout », une fois les parts lues : le récapitulatif lu d'un trait. */
async function recap(user: User, sheet: HTMLElement) {
  await waitFor(() => expect(within(sheet).getByRole('button', { name: texts.eatMore.done })).toBeEnabled())
  await waitFor(() => expect(within(sheet).getByRole('button', { name: texts.eatMore.done })).not.toHaveAttribute('aria-busy'))
  await tap(user, sheet, texts.eatMore.done)
  return plain((await within(sheet).findByText(plain(texts.eatMore.recap([], null).strong))).parentElement!.textContent)
}

describe('Manger autre chose en plus (§ 6.1)', () => {
  it('s’offre dans la feuille de mon repas de ce soir, pas pour un autre jour ni pour la ligne de Léa seule', async () => {
    eatMoreApi({ before: week({ meals: { 0: { dinner: [{ people: [LEA], state: 'away' }] } } }) })
    const { user, sheet } = await opens('dimanche 15, soir\u202f: pas là, pour Léa')
    expect(within(sheet).queryByRole('button', { name: texts.eatMore.open })).toBeNull()
    // Échap, que jsdom ne joue pas : le dialogue reçoit son `cancel`.
    fireEvent(sheet, new Event('cancel', { cancelable: true }))
    await closed()

    await user.click(screen.getByRole('button', { name: 'lundi 16, soir\u202f: rien de prévu' }))
    const tomorrow = await screen.findByRole('dialog', { name: 'Demain soir' })
    expect(within(tomorrow).queryByRole('button', { name: texts.eatMore.open })).toBeNull()
  })

  it('montre le frigo avec ses mots d’urgence, le congélateur « à décongeler », et « Autre chose »', async () => {
    eatMoreApi()
    const { sheet } = await eatsMore()

    const dishes = (name: string) => within(shelf(sheet, name)).getAllByRole('group').map((group) => plain(group.textContent))
    expect(dishes(texts.eatMore.fridge)).toEqual(['gratin à manger aujourd’hui, 3 parts − 0 +', 'chili encore 4 jours, 1 part − 0 +'])
    expect(dishes(texts.eatMore.freezer)).toEqual(['curry à décongeler, 1 part − 0 +', 'chili à décongeler, 1 part − 0 +'])
    expect(within(sheet).getByRole('heading', { level: 4, name: texts.eatMore.otherThing })).toBeVisible()
    expect(within(sheet).getByRole('button', { name: texts.eatMore.sayIt })).toBeVisible()
    expect(title(sheet)).toHaveFocus()
    expect(within(sheet).getByRole('button', { name: texts.eatMore.done })).toBeDisabled()
    expect(await verifieAxe(sheet)).toEqual([])
  })

  it('« Autre chose » ouvre la saisie d’« Aujourd’hui » visée sur ce repas : sans Popote, mes habitudes (les plats sont sur les étagères), puis c’est noté', async () => {
    sayApi(serveur)
    const api = eatMoreApi()
    const { user, sheet } = await eatsMore()

    await tap(user, sheet, texts.eatMore.sayIt)
    const saying = await screen.findByRole('dialog', { name: todayTexts.popote.resting.title })
    const habit = await within(saying).findByRole('button', { name: 'Mon dessert habituel' })
    expect(within(saying).queryByRole('button', { name: 'Chili' })).toBeNull()
    expect(within(saying).queryByRole('button', { name: 'Gratin' })).toBeNull()
    await user.click(habit)
    await waitFor(() => expect(saying).toHaveTextContent('Mon dessert habituel : 160 kcal et 16 g de protéines. Je le note pour ce soir ?'))
    await user.click(within(saying).getByRole('button', { name: texts.say.note }))

    await closed()
    await waitFor(() => expect(bubbleText()).toBe('C’est noté.'))
    expect(api.entries).toEqual([
      {
        key: expect.any(String),
        body: { id: expect.any(String), day: day(0), meal: 'dinner', habit_id: DESSERT_HABIT, items: [{ type: 'food', food_id: FROMAGE_BLANC, quantity: { amount: 2, unit: 'pot' } }] },
      },
    ])
  })

  it('Popote au repos et aucune habitude : « Je le dis » ne mènerait à rien, « Autre chose » dit que Popote se repose', async () => {
    sayApi(serveur)
    serveur.use(http.get(`${API}/me/habits`, () => HttpResponse.json({ items: [], next_cursor: null })))
    eatMoreApi()
    const { sheet } = await eatsMore()

    expect(await within(sheet).findByText(plain(texts.eatMore.resting.strong))).toBeVisible()
    expect(within(sheet).getByRole('heading', { level: 4, name: texts.eatMore.otherThing })).toBeVisible()
    expect(within(sheet).queryByRole('button', { name: texts.eatMore.sayIt })).toBeNull()
  })

  it('Popote réveillée, « Je le dis » s’offre même sans habitude : Popote écoute', async () => {
    eatMoreApi()
    const { sheet } = await eatsMore()

    expect(within(sheet).getByRole('button', { name: texts.eatMore.sayIt })).toBeVisible()
    expect(within(sheet).queryByText(plain(texts.eatMore.resting.strong))).toBeNull()
  })

  it('le frigo et le congélateur vides le disent', async () => {
    eatMoreApi({ fridge: [() => HttpResponse.json(fridgeView({ fridge: { dishes: [] }, freezer: { dishes: [] } }))] })
    const { user, sheet } = await opens()

    await tap(user, sheet, texts.eatMore.open)

    expect(await within(sheet).findByText(texts.eatMore.empty)).toBeVisible()
    expect(within(sheet).queryByRole('list')).toBeNull()
  })

  it('plusieurs parts et un plat du congélateur : le récapitulatif, rien d’écrit avant « Noter », puis la saisie sous une clé', async () => {
    const api = eatMoreApi()
    const { user, sheet } = await eatsMore()

    await add(user, sheet, texts.eatMore.fridge, 'gratin', 2)
    await add(user, sheet, texts.eatMore.freezer, 'curry')

    expect(await recap(user, sheet)).toBe('Si j’ai bien compris : 2 parts de gratin et 1 part de curry (à décongeler), ≈ 1 450 kcal, 70 g de protéines.')
    expect(within(sheet).getByText('Il en manquera une à Léa demain soir.')).toBeVisible()
    expect(title(sheet)).toHaveFocus()
    expect(api.entries).toEqual([])
    const read = { ...api.reads }

    await tap(user, sheet, texts.eatMore.note)

    await closed()
    await waitFor(() => expect(bubbleText()).toBe('C’est noté.'))
    // Notées, les parts prises ne se relisent pas : un plat mangé jusqu'au bout n'existe plus.
    await waitFor(() => expect(api.reads.week).toBe(2))
    expect(api.reads.selections).toBe(read.selections)
    expect(api.reads.dishes).toBe(read.dishes)
    expect(document.activeElement?.closest('.bulle')).not.toBeNull()
    const [{ key, body }] = api.entries as [Sent]
    expect(estCleIdempotence(key)).toBe(true)
    expect(body).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      day: day(0),
      meal: 'dinner',
      items: [
        { type: 'chosen_portion', portion_id: part(1), portion_version: 1, expired_ok: false },
        { type: 'chosen_portion', portion_id: part(2), portion_version: 3, expired_ok: false },
        { type: 'chosen_portion', portion_id: part(5), portion_version: 1, expired_ok: false },
      ],
    })
    await waitFor(() => expect(api.reads.week).toBe(2))
  })

  it('le compteur s’arrête aux parts que je peux prendre : ni la part prévue de ce repas, ni une part à jeter', async () => {
    eatMoreApi()
    const { user, sheet } = await eatsMore()

    await add(user, sheet, texts.eatMore.fridge, 'gratin', 2)

    await waitFor(() => expect(more(sheet, texts.eatMore.fridge, 'gratin')).toHaveAttribute('aria-disabled', 'true'))
    await user.click(more(sheet, texts.eatMore.fridge, 'gratin'))
    expect(count(sheet, texts.eatMore.fridge, 'gratin')).toBe('2')
    await user.click(counter(sheet, texts.eatMore.fridge, 'gratin').getByRole('button', { name: texts.eatMore.less('gratin') }))
    expect(count(sheet, texts.eatMore.fridge, 'gratin')).toBe('1')
  })

  it('« Modifier » revient aux compteurs, qui gardent leurs parts', async () => {
    eatMoreApi()
    const { user, sheet } = await eatsMore()
    await add(user, sheet, texts.eatMore.fridge, 'gratin', 2)
    await recap(user, sheet)

    await tap(user, sheet, texts.eatMore.edit)

    expect(title(sheet)).toHaveFocus()
    expect(count(sheet, texts.eatMore.fridge, 'gratin')).toBe('2')
    expect(await recap(user, sheet)).toBe('Si j’ai bien compris : 2 parts de gratin, ≈ 960 kcal, 56 g de protéines.')
  })

  it('un plat aux valeurs inconnues le dit dans le récapitulatif, qui ne compte que les valeurs connues ; seul, sans « ≈ »', async () => {
    const POELEE = '00000000-0000-4000-8000-0000000000d4'
    const poelee = dishDetail('Poêlée express', { dish: { dish_id: POELEE }, portions: [0, 8].map((index) => dishPortion({ portion_id: part(index), kcal: 0, protein_g: 0, values_unknown: true })) })
    const fridge = fridgeView({ fridge: { dishes: [dish('gratin', { dish_id: GRATIN, portions: 3 }), dish('Poêlée express', { dish_id: POELEE, portions: 2 })] }, freezer: { dishes: [dish('curry', { dish_id: CURRY, portions: 1 })] } })
    eatMoreApi({ fridge: [() => HttpResponse.json(fridge)], dishes: [...DETAILS, poelee] })
    const { user, sheet } = await eatsMore()

    await add(user, sheet, texts.eatMore.fridge, 'Poêlée express', 2)
    expect(await recap(user, sheet)).toBe('Si j’ai bien compris : 2 parts de poêlée express (valeurs inconnues).')

    await tap(user, sheet, texts.eatMore.edit)
    await add(user, sheet, texts.eatMore.fridge, 'gratin')
    await add(user, sheet, texts.eatMore.freezer, 'curry')
    expect(await recap(user, sheet)).toBe(
      'Si j’ai bien compris : 1 part de gratin, 2 parts de poêlée express (valeurs inconnues) et 1 part de curry (à décongeler), ≈ 970 kcal, 42 g de protéines pour le reste.',
    )
  })

  it('le nom du plat perd sa majuscule au milieu de la phrase : le compteur et le récapitulatif', async () => {
    eatMoreApi({ fridge: [() => HttpResponse.json(fridgeView({ fridge: { dishes: [dish('Gratin de courgettes', { dish_id: GRATIN, portions: 1 })] } }))] })
    const { user, sheet } = await eatsMore()

    await user.click(within(sheet).getByRole('button', { name: 'Une part de gratin de courgettes en plus' }))

    expect(await recap(user, sheet)).toMatch(/^Si j’ai bien compris : 1 part de gratin de courgettes, ≈ /)
  })

  it('chaque étagère prend la part de son lieu ; une part prévue pour un de mes repas à venir : « Il t’en manquera une … »', async () => {
    const api = eatMoreApi()
    const { user, sheet } = await eatsMore()
    await add(user, sheet, texts.eatMore.fridge, 'chili')
    await add(user, sheet, texts.eatMore.freezer, 'chili')

    expect(await recap(user, sheet)).toBe('Si j’ai bien compris : 1 part de chili et 1 part de chili (à décongeler), ≈ 960 kcal, 56 g de protéines.')
    expect(within(sheet).getByText('Il t’en manquera une mardi soir.')).toBeVisible()
    expect(within(sheet).getByText('Il t’en manquera une demain midi.')).toBeVisible()

    await tap(user, sheet, texts.eatMore.note)
    await closed()
    expect(api.entries[0]!.body.items.map((item) => 'portion_id' in item && item.portion_id)).toEqual([part(7), part(6)])
  })

  it('Popote propose un remplacement pour mon repas : « Oui » l’y pose ; celui de Léa ne se propose pas ici', async () => {
    const api = eatMoreApi({
      answer: () =>
        noted([
          { day: day(1), meal: 'lunch', person_id: SAM, portion_id: part(7), slot_version: 2, dish_id: CHILI, short_name: 'chili' },
          { day: day(1), meal: 'dinner', person_id: LEA, portion_id: part(3), slot_version: 4, dish_id: GRATIN, short_name: 'gratin' },
        ]),
    })
    const { user, sheet } = await eatsMore()
    await add(user, sheet, texts.eatMore.freezer, 'chili')
    await add(user, sheet, texts.eatMore.fridge, 'gratin')
    await recap(user, sheet)
    await tap(user, sheet, texts.eatMore.note)

    const question = await within(sheet).findByRole('heading', { level: 3, name: 'Je te mets une part de chili demain midi\u202f?' })
    await waitFor(() => expect(question).toHaveFocus())
    await tap(user, sheet, texts.eatMore.yes)

    await closed()
    await waitFor(() => expect(bubbleText()).toBe('Chili demain midi.'))
    expect(api.changes).toEqual([
      {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        day: day(1),
        meal: 'lunch',
        persons: [{ person_id: SAM, slot_version: 2, plan: { kind: 'portion', dish_id: CHILI, portion_id: part(7) } }],
      },
    ])
  })

  it('un remplacement d’un plat que la feuille n’a pas lu se propose sous son nom court', async () => {
    const LASAGNES = '00000000-0000-4000-8000-0000000000d4'
    const offer = { day: day(1), meal: 'lunch' as const, person_id: SAM, portion_id: part(9), slot_version: 2, dish_id: LASAGNES, short_name: 'lasagnes' }
    const api = eatMoreApi({ answer: () => noted([offer]) })
    const { user, sheet } = await eatsMore()
    await add(user, sheet, texts.eatMore.fridge, 'gratin')
    await recap(user, sheet)
    await tap(user, sheet, texts.eatMore.note)

    await within(sheet).findByRole('heading', { level: 3, name: 'Je te mets une part de lasagnes demain midi\u202f?' })
    await tap(user, sheet, texts.eatMore.yes)

    await closed()
    await waitFor(() => expect(bubbleText()).toBe('Lasagnes demain midi.'))
    expect(api.changes[0]!.persons).toEqual([{ person_id: SAM, slot_version: 2, plan: { kind: 'portion', dish_id: LASAGNES, portion_id: part(9) } }])
  })

  it('un remplacement pris au congélateur : Popote dit aussi quand le sortir', async () => {
    const LASAGNES = '00000000-0000-4000-8000-0000000000d4'
    const offer = { day: day(1), meal: 'dinner' as const, person_id: SAM, portion_id: part(9), slot_version: 2, dish_id: LASAGNES, short_name: 'lasagnes' }
    const api = eatMoreApi({
      answer: () => noted([offer]),
      changed: () =>
        HttpResponse.json(
          {
            outcome: 'done',
            meals: [{ day: day(1), meal: 'dinner' }],
            consequences: [{ code: 'take_out_needed', dish_id: LASAGNES, day: day(1), meal: 'dinner', take_out_on: day(0) }],
            week_patch: weekPatchOf(week()),
          },
          { status: 201 },
        ),
    })
    const { user, sheet } = await eatsMore()
    await add(user, sheet, texts.eatMore.fridge, 'gratin')
    await recap(user, sheet)
    await tap(user, sheet, texts.eatMore.note)
    await within(sheet).findByRole('heading', { level: 3, name: 'Je te mets une part de lasagnes demain soir\u202f?' })

    await tap(user, sheet, texts.eatMore.yes)

    await closed()
    await waitFor(() => expect(bubbleText()).toBe('Lasagnes demain soir. À sortir ce soir, du coup.'))
    expect(api.changes).toHaveLength(1)
  })

  it('un remplacement refusé : Popote dit pourquoi, et propose le suivant', async () => {
    const api = eatMoreApi({
      answer: () =>
        noted([
          { day: day(1), meal: 'lunch', person_id: SAM, portion_id: part(7), slot_version: 2, dish_id: CHILI, short_name: 'chili' },
          { day: day(2), meal: 'dinner', person_id: SAM, portion_id: part(1), slot_version: 1, dish_id: GRATIN, short_name: 'gratin' },
        ]),
      changed: () => refusal(422, 'cible_impossible'),
    })
    const { user, sheet } = await eatsMore()
    await add(user, sheet, texts.eatMore.freezer, 'chili')
    await add(user, sheet, texts.eatMore.fridge, 'gratin')
    await recap(user, sheet)
    await tap(user, sheet, texts.eatMore.note)
    await within(sheet).findByRole('heading', { level: 3, name: 'Je te mets une part de chili demain midi\u202f?' })
    await tap(user, sheet, texts.eatMore.yes)

    expect(await within(sheet).findByRole('heading', { level: 3, name: /^Je te mets une part de gratin .* soir\s\?$/ })).toBeVisible()
    expect(within(sheet).getByText('Pas possible pour ce repas.')).toBeVisible()
    expect(api.changes).toHaveLength(1)
    await tap(user, sheet, texts.eatMore.later)

    await closed()
    expect(api.changes).toHaveLength(1)
  })

  it('« Je verrai » : rien n’est posé, c’est noté', async () => {
    const api = eatMoreApi({ answer: () => noted([{ day: day(1), meal: 'lunch', person_id: SAM, portion_id: part(7), slot_version: 2, dish_id: CHILI, short_name: 'chili' }]) })
    const { user, sheet } = await eatsMore()
    await add(user, sheet, texts.eatMore.freezer, 'chili')
    await recap(user, sheet)
    await tap(user, sheet, texts.eatMore.note)

    await user.click(await within(sheet).findByRole('button', { name: texts.eatMore.later }))

    await closed()
    await waitFor(() => expect(bubbleText()).toBe('C’est noté.'))
    expect(api.changes).toEqual([])
  })

  it('les parts ont changé depuis la lecture : retour aux compteurs, Popote le dit, le frigo se relit', async () => {
    const api = eatMoreApi({ answer: () => refusal(409, 'parts_changees', { today: {} }) })
    const { user, sheet } = await eatsMore()
    await add(user, sheet, texts.eatMore.fridge, 'gratin')
    await recap(user, sheet)

    await tap(user, sheet, texts.eatMore.note)

    expect(plain((await within(sheet).findByText(texts.eatMore.changed.strong)).parentElement!.textContent)).toBe('Les parts ont changé. Regarde, et réessaie.')
    expect(title(sheet)).toHaveFocus()
    await waitFor(() => expect(api.reads.fridge).toBe(2))
    await waitFor(() => expect(api.reads.selections).toBe(2))
    expect(screen.getByRole('dialog', { name: 'Ce soir' })).toBe(sheet)
  })

  it('l’issue inconnue : « Réessayer » renvoie la même saisie sous la même clé', async () => {
    let answers = 0
    const api = eatMoreApi({ answer: () => (++answers === 1 ? refusal(409, 'requete_en_cours') : noted()) })
    const { user, sheet } = await eatsMore()
    await add(user, sheet, texts.eatMore.fridge, 'gratin')
    await recap(user, sheet)
    await tap(user, sheet, texts.eatMore.note)

    expect(await within(sheet).findByText(texts.write.uncertain)).toBeVisible()
    await tap(user, sheet, texts.write.retry)

    await closed()
    expect(api.entries).toHaveLength(2)
    expect(api.entries[1]).toEqual(api.entries[0])
  })

  it('refusée sans raison à dire : « Pas noté. », et « Noter » repart sous une autre clé', async () => {
    let answers = 0
    const api = eatMoreApi({ answer: () => (++answers === 1 ? refusal(422, 'requete_invalide') : noted()) })
    const { user, sheet } = await eatsMore()
    await add(user, sheet, texts.eatMore.fridge, 'gratin')
    await recap(user, sheet)
    await tap(user, sheet, texts.eatMore.note)

    expect(await within(sheet).findByText(texts.write.refused)).toBeVisible()
    await tap(user, sheet, texts.eatMore.note)

    await closed()
    expect(api.entries[1]!.key).not.toBe(api.entries[0]!.key)
    expect(api.entries[1]!.body.id).not.toBe(api.entries[0]!.body.id)
  })

  it('hors ligne : « En attente. », puis la saisie part au retour du réseau', async () => {
    const api = eatMoreApi()
    const { user, sheet } = await eatsMore()
    await add(user, sheet, texts.eatMore.fridge, 'gratin')
    await recap(user, sheet)
    onlineManager.setOnline(false)

    await tap(user, sheet, texts.eatMore.note)

    expect(await within(sheet).findByText(texts.write.pending)).toBeVisible()
    expect(api.entries).toEqual([])
    onlineManager.setOnline(true)
    await closed()
    expect(api.entries).toHaveLength(1)
  })

  it('un double appui sur « Noter » n’envoie qu’une saisie', async () => {
    const api = eatMoreApi()
    const { user, sheet } = await eatsMore()
    await add(user, sheet, texts.eatMore.fridge, 'gratin')
    await recap(user, sheet)

    await user.dblClick(within(sheet).getByRole('button', { name: texts.eatMore.note }))

    await closed()
    expect(api.entries).toHaveLength(1)
  })

  it('le frigo ne se lit pas : la feuille le dit, et « Réessayer » le relit', async () => {
    eatMoreApi({ fridge: [() => HttpResponse.json({}, { status: 500 }), () => HttpResponse.json(FRIDGE)] })
    const { user, sheet } = await opens()
    await tap(user, sheet, texts.eatMore.open)

    expect(await within(sheet).findByText(texts.eatMore.unread)).toBeVisible()
    await tap(user, sheet, texts.write.retry)

    expect(await within(sheet).findByRole('list', { name: texts.eatMore.fridge })).toBeVisible()
  })

  it('« Retour » ramène aux choix du repas', async () => {
    eatMoreApi()
    const { user, sheet } = await eatsMore()

    await tap(user, sheet, texts.meal.back)

    expect(within(sheet).getByRole('button', { name: texts.eatMore.open })).toBeVisible()
  })
})
