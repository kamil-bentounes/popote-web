import { act, configure, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { AssistantLimit } from '../api/ressources/assistant'
import type { DishDetail, DishPortion } from '../api/ressources/dish'
import type { Foyer } from '../api/ressources/foyer'
import type { FridgeDish } from '../api/ressources/fridge'
import type { Chore, MealPatch, NewMealEntry, Today } from '../api/ressources/today'
import { verifieAxe } from '../test/axe'
import { dish as fridgeDish, fridgeView } from '../test/fridge'
import { API, bubble, bubbleText, mountHome, plain, row, rowText } from '../test/home'
import { todayState } from '../test/today'

// « Autre chose ? » (spec § 4.3 et § 5.5 ; plan H6b), sur le vrai accueil : la feuille « Qu'as-tu mangé ? » propose les autres plats
// du frigo, Popote récapitule celui qu'on choisit, « Noter » le note à la place du plat prévu. La part prévue n'est jamais réglée
// d'office : elle attend sa réponse, que la chose à faire demande ensuite (critère 65 du monde Semaine et frigo). Un plat dont toutes
// les parts sont prévues se propose aussi : le récapitulatif dit d'abord le repas qu'il videra (cas 58 du monde Semaine).

configure({ asyncUtilTimeout: 3000 })

const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const CHILI = '00000000-0000-4000-8000-00000000c001'
const CURRY = '00000000-0000-4000-8000-00000000c002'
const SOUPE = '00000000-0000-4000-8000-00000000c003'
const GRATIN = '00000000-0000-4000-8000-00000000c004'
const LASAGNES = '00000000-0000-4000-8000-00000000c005'
const BOLO = '00000000-0000-4000-8000-00000000c006'
const CHILI_RECIPE = '00000000-0000-4000-8000-00000000a001'
const CHILI_PART = '00000000-0000-4000-8000-00000000d101'

const LEA = 'p2'
const HOUSEHOLD: Foyer = {
  id: 'f1',
  name: 'Foyer de Sam et Léa',
  custom_name: null,
  name_version: 0,
  seats: 2,
  members: [
    { id: SAM.id, first_name: 'Sam', role: 'owner', is_me: true, color_slot: 1 },
    { id: LEA, first_name: 'Léa', role: 'member', is_me: false, color_slot: 2 },
  ],
}

/** Le frigo, le plus pressé d'abord, le plat prévu compris ; le congélateur n'est pas offert. */
const FRIDGE: FridgeDish[] = [
  fridgeDish('chili', { dish_id: CHILI, portions: 2 }),
  fridgeDish('lasagnes', { dish_id: LASAGNES, portions: 1 }),
  fridgeDish('curry', { dish_id: CURRY, portions: 2 }),
  fridgeDish('soupe', { dish_id: SOUPE, portions: 2 }),
  fridgeDish('gratin', { dish_id: GRATIN, portions: 2 }),
]
const FREEZER: FridgeDish[] = [fridgeDish('bolognaise', { dish_id: BOLO, portions: 3 })]

const portion = (overrides: Partial<DishPortion> = {}): DishPortion => ({
  portion_id: CHILI_PART,
  version: 3,
  place: 'fridge',
  state: 'fridge',
  for_person_id: null,
  cooked_on: '2026-11-12',
  planned_on: null,
  due_on: '2026-11-15',
  urgency: { code: 'days_left', days: 2 },
  kcal: 540.4,
  protein_g: 31.2,
  values_unknown: false,
  values_estimated: false,
  grams: 400,
  allowed: { eat: true, discard: true, take_out: false, freeze: 'yes', correct: true, remove: true, ate_expired: false },
  take_out_releases_meal: false,
  ...overrides,
})

const detail = (portions: DishPortion[] = [portion()]): DishDetail => ({
  dish: { dish_id: CHILI, label: 'Chili sin carne', short_name: 'chili', image_id: null, recipe_id: CHILI_RECIPE, bought: false, cooked_on: '2026-11-12' },
  portions,
})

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

const patchOf = (state: Today): MealPatch => ({
  meal_row: state.meal_row,
  journey: state.journey,
  streak: state.streak,
  chore: state.chore,
  worlds: { week: state.worlds.week, fridge: state.worlds.fridge },
  server_now: '2026-11-13T19:30:00Z',
})

const problem = (status: number, code: string, extra: object = {}) =>
  HttpResponse.json(
    { type: `https://notre-popote.fr/problemes/${code}`, title: 'Refusé', status, detail: '…', instance: 'req-1', code, ...extra },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  )

/** Le chili mangé : la ligne le montre, la journée monte de ses 540 kcal et 31 g. */
const chiliEaten = (state: Today, entryId: string): Today => ({
  ...state,
  meal_row: {
    state: 'eaten',
    dish: { name: 'Chili sin carne', short_name: 'chili', image_id: null, portion_id: CHILI_PART },
    label: null,
    last_entry: { id: entryId, version: 1, kind: 'meal', estimated: false, portions: 0 },
    other_ate_planned: null,
  },
  journey: { ...state.journey, energy: { ...state.journey.energy, value: state.journey.energy.value + 540 }, protein: { ...state.journey.protein, value: state.journey.protein.value + 31 } },
})

/** « Et ta part de lasagnes ? » : la part prévue d'un repas noté autrement attend sa réponse. */
const ASK_FATE: Chore = {
  kind: 'ask_fate',
  dish_id: LASAGNES,
  dish_short_name: 'lasagnes',
  portion_ids: [todayState().meal_row.dish!.portion_id!],
  meal: { day: '2026-11-13', meal: 'dinner' },
  person_id: 'p1',
  portion_version: 2,
  noted: 'eaten_other',
  freeze: 'yes',
  freeze_refusal: null,
}

/**
 * La fausse API : P1, le fil, le frigo, la fiche d'un plat, ses parts à manger dans l'ordre du serveur (celui de la fiche ici), le
 * foyer, et la note d'un plat du stock (`noted` : P1 après la note).
 */
function kitchen(
  start: Today,
  { fridge = FRIDGE, dish = (() => HttpResponse.json(detail())) as (dishId: string) => Response, limit = NORMAL, noted = chiliEaten } = {},
) {
  const api = {
    state: start,
    fridgeReads: 0,
    selections: [] as string[],
    /** Tant qu'elle n'est pas tenue, la note attend sa réponse. */
    gate: null as Promise<void> | null,
    entryAnswer: null as ((entry: NewMealEntry) => Response) | null,
    posts: [] as { key: string | null; body: NewMealEntry }[],
  }
  server.use(
    http.get(`${API}/me/today`, () => HttpResponse.json(api.state)),
    http.get(`${API}/threads`, () => HttpResponse.json({ items: [], next_cursor: null })),
    http.get(`${API}/assistant/limite`, () => HttpResponse.json(limit)),
    http.get(`${API}/me/fridge`, () => {
      api.fridgeReads += 1
      return HttpResponse.json(fridgeView({ fridge: { dishes: fridge }, freezer: { dishes: FREEZER } }))
    }),
    http.get(`${API}/dishes/:id`, ({ params }) => dish(String(params.id))),
    http.get(`${API}/dishes/:id/selections`, async ({ params, request }) => {
      api.selections.push(new URL(request.url).search)
      const read = (await dish(String(params.id)).json()) as DishDetail
      const portions = read.portions.filter((candidate) => candidate.allowed.eat).map(({ portion_id, version }) => ({ portion_id, version }))
      return HttpResponse.json({ portions })
    }),
    http.get(`${API}/household`, () => HttpResponse.json(HOUSEHOLD)),
    http.post(`${API}/me/meal-entries`, async ({ request }) => {
      const body = (await request.json()) as NewMealEntry
      api.posts.push({ key: request.headers.get('Idempotency-Key'), body })
      await api.gate
      if (api.entryAnswer) return api.entryAnswer(body)
      api.state = noted(api.state, body.id)
      return HttpResponse.json(
        { entry: { id: body.id, version: 1, kind: 'meal', day: body.day, meal: body.meal }, lines: [], patch: { ...patchOf(api.state), outcome: 'done' } },
        { status: 201 },
      )
    }),
  )
  return api
}

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => server.use(http.get(`${API}/me`, () => HttpResponse.json(SAM))))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

async function opens(state: Today, options?: Parameters<typeof kitchen>[1]) {
  const api = kitchen(state, options)
  const rendu = mountHome({ reduced: true })
  await waitFor(() => expect(rowText()).not.toBe(''))
  return { api, user: userEvent.setup(), ...rendu }
}

const sheetName = 'Qu’as-tu mangé\u202f?'

async function openOther(user: ReturnType<typeof userEvent.setup>) {
  await user.click(within(row()).getByRole('button', { name: 'Autre chose\u202f?' }))
  return screen.findByRole('dialog', { name: sheetName })
}

const shortcuts = (sheet: HTMLElement) =>
  within(sheet)
    .queryAllByRole('button', { name: /^(?!Fermer$|Parler$)/ })
    .filter((button) => !button.closest('[role="log"]'))
    .map((button) => plain(button.textContent))
const bubbles = () => [...screen.getByRole('log').querySelectorAll<HTMLElement>('[data-from]')].map((bubble) => `${bubble.dataset.from} : ${plain(bubble.textContent)}`)

async function chooseChili(user: ReturnType<typeof userEvent.setup>, sheet: HTMLElement) {
  await waitFor(() => expect(shortcuts(sheet)).not.toEqual([]))
  await user.click(within(sheet).getByRole('button', { name: 'Chili' }))
  return within(sheet).findByRole('button', { name: 'Noter' })
}

describe('« Autre chose ? »', () => {
  it('ouvre « Qu’as-tu mangé ? » avec trois autres plats du frigo au plus, sans le plat prévu ni le congélateur, puis le champ', async () => {
    const { api, user } = await opens(todayState())
    const sheet = await openOther(user)
    expect(within(sheet).getByText('Un plat du frigo, ou dis-le-moi.')).toBeTruthy()
    await waitFor(() => expect(shortcuts(sheet)).toEqual(['Chili', 'Curry', 'Soupe']))
    expect(api.fridgeReads).toBe(1)
    // Les raccourcis arrivés ne prennent pas le focus du champ.
    expect(within(sheet).getByRole('textbox', { name: 'Ta demande' })).toHaveFocus()
    await verifieAxe(sheet)
  })

  it('ne se propose que sur un plat prévu : ni sur un repas noté, ni pendant l’envoi de « Mangé »', async () => {
    const { api, user } = await opens(todayState())
    let release: () => void = () => undefined
    api.gate = new Promise<void>((resolve) => (release = resolve))
    await user.click(within(row()).getByRole('button', { name: 'Mangé' }))
    await waitFor(() => expect(within(row()).queryByRole('button', { name: 'Autre chose\u202f?' })).toBeNull())
    act(release)
    await waitFor(() => expect(rowText()).toContain('Chili sin carne'))
    expect(within(row()).queryByRole('button', { name: 'Autre chose\u202f?' })).toBeNull()
  })

  it('un plat choisi : Popote le récapitule, « Noter » le note à la place du plat prévu, sans rien décider de sa part', async () => {
    const { api, user } = await opens(todayState())
    const sheet = await openOther(user)
    const note = await chooseChili(user, sheet)
    expect(bubbles()).toEqual(['person : Chili', 'popote : Chili : 540 kcal et 31 g de protéines. Je le note pour ce soir ?NoterCorriger'])
    expect(shortcuts(sheet)).toEqual([])
    // Le raccourci touché parti, le focus va à « Noter ».
    expect(note).toHaveFocus()
    await user.click(note)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // « Autre chose ? » s'en va avec la note : le focus va au bouton de la ligne.
    await waitFor(() => expect(within(row()).getByRole('button', { name: '+ Dessert' })).toHaveFocus())
    expect(api.posts).toHaveLength(1)
    const { key, body } = api.posts[0]!
    expect(key).toBeTruthy()
    expect(body).toEqual({
      id: expect.any(String),
      day: '2026-11-13',
      meal: 'dinner',
      items: [{ type: 'stock_dish', dish: { recipe_id: CHILI_RECIPE, label: 'Chili sin carne', location: 'frigo', state: 'au_frais' } }],
    })
    await waitFor(() => expect(bubbleText()).toBe('C’est noté.'))
    expect(rowText()).toContain('Chili sin carne')
  })

  it('une part aux valeurs estimées se récapitule « environ », avec la pastille « estimé » (§ 5.4)', async () => {
    const { user } = await opens(todayState(), { dish: () => HttpResponse.json(detail([portion({ values_estimated: true })])) })
    await chooseChili(user, await openOther(user))
    expect(bubbles().at(-1)).toBe('popote : Chili : estimé environ 540 kcal et 31 g de protéines. Je le note pour ce soir ?NoterCorriger')
    expect(within(screen.getByRole('log')).getByText('estimé')).toHaveClass('pastille')
  })

  it('une part aux valeurs inconnues ne se récapitule pas à 0 kcal : Popote dit qu’elle ne les connaît pas', async () => {
    const unknown = portion({ kcal: 0, protein_g: 0, values_unknown: true })
    const { user } = await opens(todayState(), { dish: () => HttpResponse.json(detail([unknown])) })
    await chooseChili(user, await openOther(user))
    expect(bubbles().at(-1)).toBe('popote : Chili : je ne connais pas ses valeurs. Je le note pour ce soir ?NoterCorriger')
  })

  it('Popote ne choisit jamais le sort de la part prévue : après la note, elle demande « Et ta part de lasagnes ? » sans dire où l’on a mangé', async () => {
    const { api, user } = await opens(todayState(), { noted: (state, entryId) => ({ ...chiliEaten(state, entryId), chore: ASK_FATE }) })
    await user.click(await chooseChili(user, await openOther(user)))
    await waitFor(() => expect(bubbleText()).toBe('C’est noté.'))
    await waitFor(() => expect(bubbleText()).toBe('Et ta part de lasagnes ? Tu as mangé autre chose.'), { timeout: 4000 })
    expect(api.posts[0]!.body).not.toHaveProperty('part_fate')
  })

  it('au-delà de l’objectif d’énergie, la bulle le dit', async () => {
    const { user } = await opens(todayState({ journey: { goals_set: true, energy: { value: 1650, goal: 2000 }, protein: { value: 68, goal: 120 } } }))
    await user.click(await chooseChili(user, await openOther(user)))
    await waitFor(() => expect(bubbleText()).toBe('C’est noté. 190 kcal de trop, rien de grave.'))
  })

  it('une part sortie du congélateur se désigne décongelée, au frigo', async () => {
    const { api, user } = await opens(todayState(), { dish: () => HttpResponse.json(detail([portion({ state: 'taken_out', urgency: { code: 'taken_out_today' } })])) })
    await user.click(await chooseChili(user, await openOther(user)))
    await waitFor(() => expect(api.posts).toHaveLength(1))
    expect(api.posts[0]!.body.items).toEqual([{ type: 'stock_dish', dish: { recipe_id: CHILI_RECIPE, label: 'Chili sin carne', location: 'frigo', state: 'decongelee' } }])
  })

  describe('un plat dont toutes les parts sont placées sur la semaine (cas 58 du monde Semaine)', () => {
    const SUNDAY_PART = '00000000-0000-4000-8000-00000000d201'
    const TOMORROW_PART = '00000000-0000-4000-8000-00000000d202'
    // Le serveur rend d'abord la part du repas le plus lointain : c'est elle que la note prend.
    const planned = (person_id: string) =>
      detail([
        portion({ portion_id: SUNDAY_PART, planned_on: { day: '2026-11-15', meal: 'dinner', person_id, slot_version: 1 } }),
        portion({ portion_id: TOMORROW_PART, planned_on: { day: '2026-11-14', meal: 'lunch', person_id: SAM.id, slot_version: 1 } }),
      ])

    it('se propose, et le récapitulatif dit avant la note le repas de Léa qu’il videra', async () => {
      const { api, user } = await opens(todayState(), { dish: () => HttpResponse.json(planned(LEA)) })
      const sheet = await openOther(user)
      const note = await chooseChili(user, sheet)
      expect(bubbles().at(-1)).toBe(
        'popote : Chili : 540 kcal et 31 g de protéines. Il en manquera une à Léa dimanche soir. Je le note pour ce soir ?NoterCorriger',
      )
      expect(api.selections).toEqual(['?gesture=eat&count=2'])
      await user.click(note)
      await waitFor(() => expect(api.posts).toHaveLength(1))
      expect(api.posts[0]!.body.items).toEqual([{ type: 'stock_dish', dish: { recipe_id: CHILI_RECIPE, label: 'Chili sin carne', location: 'frigo', state: 'au_frais' } }])
    })

    it('le mien : « Il t’en manquera une »', async () => {
      const { user } = await opens(todayState(), { dish: () => HttpResponse.json(planned(SAM.id)) })
      await chooseChili(user, await openOther(user))
      expect(bubbles().at(-1)).toBe('popote : Chili : 540 kcal et 31 g de protéines. Il t’en manquera une dimanche soir. Je le note pour ce soir ?NoterCorriger')
    })

    it('la part prévue sur ce repas même se prend d’abord, comme une libre : aucun autre repas ne se vide', async () => {
      const thisMeal = todayState().meal_row.dish!.portion_id!
      // « Manger » la range après les autres, en repas le plus proche ; la note la prend pourtant d'abord.
      const read = detail([
        ...planned(LEA).portions,
        portion({ portion_id: thisMeal, planned_on: { day: '2026-11-13', meal: 'dinner', person_id: SAM.id, slot_version: 1 } }),
      ])
      const { user } = await opens(todayState(), { dish: () => HttpResponse.json(read) })
      await chooseChili(user, await openOther(user))
      expect(bubbles().at(-1)).toBe('popote : Chili : 540 kcal et 31 g de protéines. Je le note pour ce soir ?NoterCorriger')
    })

    it('une part libre passe d’abord : rien ne se vide, rien ne se dit', async () => {
      const read = detail([portion(), ...planned(LEA).portions])
      const { user } = await opens(todayState(), { dish: () => HttpResponse.json(read) })
      await chooseChili(user, await openOther(user))
      expect(bubbles().at(-1)).toBe('popote : Chili : 540 kcal et 31 g de protéines. Je le note pour ce soir ?NoterCorriger')
    })
  })

  it('« Corriger » revient aux plats sans rien noter', async () => {
    const { api, user } = await opens(todayState())
    const sheet = await openOther(user)
    await chooseChili(user, sheet)
    await user.click(within(sheet).getByRole('button', { name: 'Corriger' }))
    expect(within(sheet).queryByRole('button', { name: 'Noter' })).toBeNull()
    expect(shortcuts(sheet)).toEqual(['Chili', 'Curry', 'Soupe'])
    expect(within(sheet).getByRole('button', { name: 'Chili' })).toHaveFocus()
    expect(api.posts).toEqual([])
  })

  it('« Noter » tapé deux fois ne note le plat qu’une fois', async () => {
    const { api, user } = await opens(todayState())
    const note = await chooseChili(user, await openOther(user))
    await user.dblClick(note)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.posts).toHaveLength(1)
  })

  it.each([
    ['la fiche du plat ne se lit pas', () => HttpResponse.json({}, { status: 500 })],
    ['le plat n’a plus de part au frigo', () => HttpResponse.json(detail([portion({ place: 'freezer', state: 'freezer' })]))],
    ['sa seule part est à jeter', () => HttpResponse.json(detail([portion({ state: 'to_discard', allowed: { ...portion().allowed, eat: false } })]))],
  ])('%s : Popote le dit, les plats reviennent avec le focus, rien n’est noté', async (_case, dish) => {
    const { api, user } = await opens(todayState(), { dish })
    const sheet = await openOther(user)
    await waitFor(() => expect(shortcuts(sheet)).not.toEqual([]))
    await user.click(within(sheet).getByRole('button', { name: 'Chili' }))
    await waitFor(() => expect(bubbles()).toEqual(['person : Chili', 'popote : Oups, ça n’a pas marché. Réessaie.']))
    expect(shortcuts(sheet)).toEqual(['Chili', 'Curry', 'Soupe'])
    expect(within(sheet).getByRole('button', { name: 'Chili' })).toHaveFocus()
    await waitFor(() => expect(api.fridgeReads).toBe(2))
    expect(api.posts).toEqual([])
  })

  it('à midi : Popote propose de le noter pour ce midi', async () => {
    const { api, user } = await opens(todayState({ meal: 'lunch', greeting: 'daytime' }))
    const sheet = await openOther(user)
    await chooseChili(user, sheet)
    expect(bubbles().at(-1)).toBe('popote : Chili : 540 kcal et 31 g de protéines. Je le note pour ce midi ?NoterCorriger')
    await user.click(within(sheet).getByRole('button', { name: 'Noter' }))
    await waitFor(() => expect(api.posts).toHaveLength(1))
    expect(api.posts[0]!.body.meal).toBe('lunch')
  })

  it('Popote au repos : la feuille s’endort (§ 8), mais les plats du frigo restent là et le plat se note sans elle', async () => {
    const resting: AssistantLimit = { ...NORMAL, available: false, mode: 'rest', cause: 'day', back_at: '2026-11-14T05:30:00Z' }
    const { api, user } = await opens(todayState(), { limit: resting })
    await user.click(within(row()).getByRole('button', { name: 'Autre chose\u202f?' }))
    const sheet = await screen.findByRole('dialog', { name: 'Je me repose' })
    await user.click(await chooseChili(user, sheet))
    await waitFor(() => expect(api.posts).toHaveLength(1))
    await waitFor(() => expect(bubbleText()).toBe('C’est noté.'))
  })

  it('Popote au repos sans habitude : la ligne notée n’offre plus de bouton, le focus va à la bulle qui le dit (§ 12)', async () => {
    const resting: AssistantLimit = { ...NORMAL, available: false, mode: 'rest', cause: 'day', back_at: '2026-11-14T05:30:00Z' }
    server.use(http.get(`${API}/me/habits`, () => HttpResponse.json({ items: [], next_cursor: null })))
    const { user } = await opens(todayState(), { limit: resting })
    await user.click(within(row()).getByRole('button', { name: 'Autre chose\u202f?' }))
    const sheet = await screen.findByRole('dialog', { name: 'Je me repose' })
    await user.click(await chooseChili(user, sheet))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(bubbleText()).toBe('C’est noté.'))
    expect(within(row()).queryByRole('button', { name: '+ Dessert' })).toBeNull()
    await waitFor(() => expect(bubble()).toHaveFocus())
  })

  it('le plat pris entre-temps : la bulle dit que le repas a changé, jamais qui a pris la part prévue', async () => {
    const { api, user } = await opens(todayState())
    api.entryAnswer = () => {
      api.state = todayState({ meal_row: { ...todayState().meal_row, other_ate_planned: { first_name: 'Léa' } } })
      return problem(409, 'part_plus_disponible', { today: patchOf(api.state) })
    }
    await user.click(await chooseChili(user, await openOther(user)))
    await waitFor(() => expect(bubbleText()).toBe('Le repas a changé. Regarde, et réessaie.'))
  })
})

describe('« Noter » sur un repas sans rien de prévu', () => {
  const nothing = () => todayState({ meal_row: { state: 'nothing_planned', dish: null, label: null, last_entry: null, other_ate_planned: null } })

  it('ouvre « Qu’as-tu mangé ? » avec tous les plats du frigo, et note le plat choisi', async () => {
    const { api, user } = await opens(nothing())
    await user.click(within(row()).getByRole('button', { name: 'Noter' }))
    const sheet = await screen.findByRole('dialog', { name: sheetName })
    await waitFor(() => expect(shortcuts(sheet)).toEqual(['Chili', 'Lasagnes', 'Curry']))
    await user.click(await chooseChili(user, sheet))
    await waitFor(() => expect(api.posts).toHaveLength(1))
    expect(api.posts[0]!.body).not.toHaveProperty('part_fate')
    await waitFor(() => expect(bubbleText()).toBe('C’est noté.'))
  })
})
