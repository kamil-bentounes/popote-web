import { focusManager } from '@tanstack/react-query'
import { act, configure, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { AssistantLimit } from '../api/ressources/assistant'
import type { EditableFood } from '../api/ressources/foods'
import type { Habit, HabitDosage } from '../api/ressources/habits'
import type { Chore, MealEntryCancelled, MealPatch, NewMealEntry, Today } from '../api/ressources/today'
import { verifieAxe } from '../test/axe'
import { API, bubble, bubbleText, mountHome, plain, row, rowText } from '../test/home'
import { todayState } from '../test/today'

// « + Dessert » (spec § 5.3 ; plan H6a), sur le vrai accueil : la bulle dit ce qui reste, la feuille « Quoi d'autre ? » propose les
// habitudes, le bloc de dosage se recalcule à chaque pas, « Ajouter au dîner » note le dessert avec le repas. Les chiffres sont ceux
// de l'exemple de la spec et du plan de l'API : 2 fromages blancs à 80 kcal et 8 g le pot, du granola à 400 kcal et 10 g pour 100 g.

configure({ asyncUtilTimeout: 3000 })

const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const MEAL = '00000000-0000-4000-8000-0000000000e1'
const FROMAGE_BLANC = '00000000-0000-4000-8000-0000000000f1'
const GRANOLA = '00000000-0000-4000-8000-0000000000f2'
const SKYR = '00000000-0000-4000-8000-0000000000f3'
const USUAL = '00000000-0000-4000-8000-0000000000b1'

const food = (id: string, name: string, kcal: number, protein: number, unit: string, unitG: number): EditableFood => ({
  id,
  name,
  per_100g: { kcal, protein_g: protein },
  unit,
  unit_g: unitG,
  source: 'manual',
  version: 1,
  eligible_as_supplement: true,
})
const FOODS = [food(FROMAGE_BLANC, 'Fromage blanc', 80, 8, 'pot', 100), food(GRANOLA, 'Granola', 400, 10, 'g', 1), food(SKYR, 'Skyr', 60, 10, 'pot', 150)]

const habit = (id: string, name: string, items: Habit['items']): Habit => ({ id, name, items, last_used_at: null, version: 1 })
const line = (foodId: string | null, name: string, unit: string, usual: number, available = true): Habit['items'][number] => ({
  food_id: foodId,
  name,
  unit,
  step: unit === 'g' ? 5 : 1,
  usual_quantity: usual,
  available,
})
const DESSERT_HABIT = habit(USUAL, 'Mon dessert habituel', [line(FROMAGE_BLANC, 'Fromage blanc', 'pot', 2), line(GRANOLA, 'Granola', 'g', 40)])

/** Le dosage de l'exemple : il reste 280 kcal, le granola descend de 40 à 30 g. */
const ADJUSTED: HabitDosage = {
  day: '2026-11-13',
  mode: 'adjusted',
  fits: true,
  items: [
    { food_id: FROMAGE_BLANC, name: 'Fromage blanc', unit: 'pot', step: 1, usual_quantity: 2, quantity: 2, kcal: 160, protein_g: 16 },
    { food_id: GRANOLA, name: 'Granola', unit: 'g', step: 5, usual_quantity: 40, quantity: 30, kcal: 120, protein_g: 3 },
  ],
  totals: { kcal: 280, protein_g: 19 },
  day_after: { energy: { value: 2000, goal: 2000 }, protein: { value: 118, goal: 120 } },
  remaining_before: { energy: 280, protein: 21 },
}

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

/** Sam a mangé ses lasagnes : 1 720 kcal sur 2 000, 99 g de protéines sur 120. */
const afterMeal = (overrides: Partial<Today> = {}): Today =>
  todayState({
    meal_row: { ...todayState().meal_row, state: 'eaten', last_entry: { id: MEAL, version: 1, kind: 'meal', estimated: false, portions: 0 } },
    journey: { goals_set: true, energy: { value: 1720, goal: 2000 }, protein: { value: 99, goal: 120 } },
    ...overrides,
  })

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

type DosageAnswer = HabitDosage | ((habitId: string) => Response)

/**
 * La fausse API : P1, les habitudes, leur dosage, les produits du foyer, et la note d'un dessert, qui fait monter la journée de ses
 * kcal et protéines (calculées comme le serveur) et montre le dessert sur la ligne ; son annulation rétablit l'état d'avant.
 */
function kitchen(start: Today, { habits = [DESSERT_HABIT], dosage = ADJUSTED as DosageAnswer } = {}) {
  const api = {
    state: start,
    habits,
    habitReads: 0,
    dosage,
    entryAnswer: null as ((entry: NewMealEntry) => Response) | null,
    posts: [] as { key: string | null; body: NewMealEntry }[],
    cancels: [] as string[],
    before: new Map<string, Today>(),
  }
  server.use(
    http.get(`${API}/me/today`, () => HttpResponse.json(api.state)),
    http.get(`${API}/me/habits`, () => {
      api.habitReads += 1
      return HttpResponse.json({ items: api.habits, next_cursor: null })
    }),
    http.get(`${API}/me/habits/:id/dosage`, ({ params }) => (typeof api.dosage === 'function' ? api.dosage(String(params.id)) : HttpResponse.json(api.dosage))),
    http.get(`${API}/foods`, () => HttpResponse.json({ items: FOODS, next_cursor: null })),
    http.get(`${API}/threads`, () => HttpResponse.json({ items: [], next_cursor: null })),
    http.get(`${API}/assistant/limite`, () => HttpResponse.json(NORMAL)),
    http.post(`${API}/me/meal-entries`, async ({ request }) => {
      const body = (await request.json()) as NewMealEntry
      api.posts.push({ key: request.headers.get('Idempotency-Key'), body })
      if (api.entryAnswer) return api.entryAnswer(body)
      const { kcal, protein } = valuesOf(body)
      api.before.set(body.id, api.state)
      const { energy, protein: proteins } = api.state.journey
      api.state = {
        ...api.state,
        meal_row: { ...api.state.meal_row, last_entry: { id: body.id, version: 1, kind: 'addition', estimated: false, portions: 0 } },
        journey: { ...api.state.journey, energy: { ...energy, value: energy.value + kcal }, protein: { ...proteins, value: Math.round(proteins.value + protein) } },
      }
      return HttpResponse.json(
        { entry: { id: body.id, version: 1, kind: 'addition', day: body.day, meal: body.meal }, lines: [], patch: { ...patchOf(api.state), outcome: 'done' } },
        { status: 201 },
      )
    }),
    http.post(`${API}/me/meal-entries/:id/cancellations`, ({ params }) => {
      const id = String(params.id)
      api.cancels.push(id)
      api.state = api.before.get(id) ?? api.state
      return HttpResponse.json({ entry: { id, version: 2, kind: 'addition', day: api.state.day, meal: api.state.meal, cancelled: true }, restored_planned: false, lost_meals: [], patch: patchOf(api.state) } satisfies MealEntryCancelled)
    }),
  )
  return api
}

/** Les valeurs d'une saisie d'aliments, comme le serveur les arrondit : à l'unité par ligne pour l'énergie, au dixième pour les protéines. */
function valuesOf(entry: NewMealEntry) {
  return entry.items.reduce(
    (sum, item) => {
      if (item.type !== 'food') return sum
      const known = FOODS.find((candidate) => candidate.id === item.food_id)!
      const grams = item.quantity.unit === 'g' ? item.quantity.amount : item.quantity.amount * known.unit_g
      return { kcal: sum.kcal + Math.round((known.per_100g.kcal * grams) / 100), protein: sum.protein + Math.round((known.per_100g.protein_g * grams) / 10) / 10 }
    },
    { kcal: 0, protein: 0 },
  )
}

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => server.use(http.get(`${API}/me`, () => HttpResponse.json(SAM))))
afterEach(() => {
  server.resetHandlers()
  focusManager.setFocused(undefined)
})
afterAll(() => server.close())

async function opens(state: Today, options?: Parameters<typeof kitchen>[1]) {
  const api = kitchen(state, options)
  const rendu = mountHome({ reduced: true })
  await waitFor(() => expect(rowText()).not.toBe(''))
  return { api, user: userEvent.setup(), ...rendu }
}

async function openDessert(user: ReturnType<typeof userEvent.setup>) {
  await user.click(within(row()).getByRole('button', { name: '+ Dessert' }))
  return screen.findByRole('dialog', { name: 'Quoi d’autre\u202f?' })
}

const shortcuts = (sheet: HTMLElement) => within(sheet).queryAllByRole('button', { name: /^(?!Fermer$|Parler$)/ }).map((button) => plain(button.textContent))
const bubbles = () => [...screen.getByRole('log').querySelectorAll<HTMLElement>('[data-from]')].map((bubble) => `${bubble.dataset.from} : ${plain(bubble.textContent)}`)
const dosageLines = () => [...document.querySelectorAll<HTMLElement>('[data-dosage-line]')].map((element) => plain(element.textContent))
const totals = () =>
  [...screen.getByRole('status', { name: 'Totaux du dessert' }).children].map((paragraph) => plain(paragraph.textContent)).join(' ')
const dayTotal = () => screen.getByText(/^Ta journée/)

async function chooses(user: ReturnType<typeof userEvent.setup>, sheet: HTMLElement, name = 'Mon dessert habituel') {
  await user.click(within(sheet).getByRole('button', { name }))
  await waitFor(() => expect(dosageLines()).not.toEqual([]))
}

describe('« + Dessert »', () => {
  it.each([
    ['il reste de l’énergie et des protéines', afterMeal(), 'Un dessert ? Il te reste 280 kcal et 21 g de protéines.'],
    [
      'les protéines sont atteintes',
      afterMeal({ journey: { goals_set: true, energy: { value: 1720, goal: 2000 }, protein: { value: 120, goal: 120 } } }),
      'Un dessert ? Il te reste 280 kcal.',
    ],
    [
      'l’énergie est dépassée',
      afterMeal({ journey: { goals_set: true, energy: { value: 2040, goal: 2000 }, protein: { value: 99, goal: 120 } } }),
      'Un dessert ? Tu es déjà à ton objectif d’énergie.',
    ],
    ['sans objectifs', afterMeal({ journey: { goals_set: false, energy: { value: 1720, goal: null }, protein: { value: 99, goal: null } } }), 'Un dessert ?'],
  ])('la bulle dit ce qui reste quand %s', async (_case, state, said) => {
    const { user } = await opens(state)
    await openDessert(user)
    expect(bubbleText()).toBe(said)
  })

  it('« Et ta part ? » attend sa réponse : l’offre du dessert ne garde pas ses boutons, et la feuille fermée lui rend la bulle', async () => {
    const askFate: Chore = {
      kind: 'ask_fate',
      dish_id: '00000000-0000-4000-8000-00000000c005',
      dish_short_name: 'lasagnes',
      portion_ids: [todayState().meal_row.dish!.portion_id!],
      meal: { day: '2026-11-13', meal: 'dinner' },
      person_id: 'p1',
      portion_version: 2,
      noted: 'eaten_other',
      freeze: 'yes',
      freeze_refusal: null,
    }
    const bubbleButtons = () => [...bubble().closest('.bulle')!.querySelectorAll('button')].map((button) => plain(button.textContent))
    const { user } = await opens(afterMeal({ chore: askFate }))
    await waitFor(() => expect(bubbleButtons()).toEqual(['Au frigo', 'Au congélateur', 'À la poubelle']))
    const question = bubbleText()

    const sheet = await openDessert(user)
    expect(bubbleText()).toBe('Un dessert ? Il te reste 280 kcal et 21 g de protéines.')
    expect(bubbleButtons()).toEqual([])

    await user.click(within(sheet).getByRole('button', { name: 'Fermer' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(bubbleText()).toBe(question)
    expect(bubbleButtons()).toEqual(['Au frigo', 'Au congélateur', 'À la poubelle'])
  })

  it('ouvre « Quoi d’autre ? » avec les trois habitudes utilisables les plus récentes, puis le champ', async () => {
    const habits = [
      habit('00000000-0000-4000-8000-0000000000b2', 'Ancien skyr', [line(null, 'Skyr nature', 'pot', 1, false)]),
      DESSERT_HABIT,
      habit('00000000-0000-4000-8000-0000000000b3', 'Skyr', [line(SKYR, 'Skyr', 'pot', 1)]),
      habit('00000000-0000-4000-8000-0000000000b4', 'Fromage blanc', [line(FROMAGE_BLANC, 'Fromage blanc', 'pot', 1)]),
      habit('00000000-0000-4000-8000-0000000000b5', 'Granola seul', [line(GRANOLA, 'Granola', 'g', 30)]),
    ]
    const { user } = await opens(afterMeal(), { habits })
    const sheet = await openDessert(user)
    expect(within(sheet).getByText('Une habitude, ou dis-le-moi.')).toBeTruthy()
    await waitFor(() => expect(shortcuts(sheet)).toEqual(['Mon dessert habituel', 'Skyr', 'Fromage blanc']))
    // Les habitudes arrivées ne prennent pas le focus du champ.
    expect(within(sheet).getByRole('textbox', { name: 'Ta demande' })).toHaveFocus()
  })

  it('dose l’habitude comme l’exemple : la phrase, les lignes, « Ce dessert » et « Ta journée », sans rouge', async () => {
    const { user } = await opens(afterMeal())
    const sheet = await openDessert(user)
    await chooses(user, sheet)
    expect(bubbles()).toEqual([
      'person : Mon dessert habituel',
      'popote : 2 pots de fromage blanc comme d’habitude, et 30 g de granola au lieu de 40 : tu tombes juste.',
      expect.stringMatching(/^popote : Fromage blanc/),
    ])
    const proposal = within(sheet).getByText(/comme d’habitude/).closest<HTMLElement>('[data-from]')!
    expect(within(proposal).getByText('2 pots').tagName).toBe('STRONG')
    expect(dosageLines()).toEqual(['Fromage blanc8 g prot. par pot−2 pots+', 'Granola10 g prot. aux 100 g−30 g+'])
    expect(totals()).toBe('Ce dessert : + 280 kcal, + 19 g prot. Ta journée : 2 000 / 2 000 kcal')
    expect(dayTotal()).not.toHaveClass('text-tomate-fonce')
    // Les habitudes s'effacent devant le bloc, qui prend le focus à son premier bouton ; « Autre dessert » les rend, avec le focus.
    expect(within(sheet).queryByRole('button', { name: 'Mon dessert habituel' })).toBeNull()
    expect(within(sheet).getByRole('button', { name: 'Moins de fromage blanc' })).toHaveFocus()
    await user.click(within(sheet).getByRole('button', { name: 'Autre dessert' }))
    expect(dosageLines()).toEqual([])
    expect(within(sheet).getByRole('button', { name: 'Mon dessert habituel' })).toHaveFocus()
  })

  it('change d’un pas à chaque appui, recalcule tout, et passe « Ta journée » en rouge au-delà de l’objectif', async () => {
    const { user } = await opens(afterMeal())
    const sheet = await openDessert(user)
    await chooses(user, sheet)
    await user.click(within(sheet).getByRole('button', { name: 'Plus de granola' }))
    expect(dosageLines()[1]).toBe('Granola10 g prot. aux 100 g−35 g+')
    expect(totals()).toBe('Ce dessert : + 300 kcal, + 19,5 g prot. Ta journée : 2 020 / 2 000 kcal')
    expect(dayTotal()).toHaveClass('text-tomate-fonce')

    await user.click(within(sheet).getByRole('button', { name: 'Moins de fromage blanc' }))
    expect(dosageLines()[0]).toBe('Fromage blanc8 g prot. par pot−1 pot+')
    expect(totals()).toBe('Ce dessert : + 220 kcal, + 11,5 g prot. Ta journée : 1 940 / 2 000 kcal')
    // Pas en dessous d'un pas : retirer la ligne n'est pas doser.
    const less = within(sheet).getByRole('button', { name: 'Moins de fromage blanc' })
    expect(less).toHaveAttribute('aria-disabled', 'true')
    await user.click(less)
    expect(dosageLines()[0]).toBe('Fromage blanc8 g prot. par pot−1 pot+')
  })

  it('relit le dosage à chaque choix, mais jamais en cours de dosage : le retour sur l’onglet garde les pas', async () => {
    let calls = 0
    const { user } = await opens(afterMeal(), {
      dosage: () => {
        calls += 1
        return HttpResponse.json(ADJUSTED)
      },
    })
    const sheet = await openDessert(user)
    await chooses(user, sheet)
    await user.click(within(sheet).getByRole('button', { name: 'Plus de granola' }))
    act(() => {
      focusManager.setFocused(false)
      focusManager.setFocused(true)
    })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(dosageLines()[1]).toBe('Granola10 g prot. aux 100 g−35 g+')
    expect(calls).toBe(1)

    await user.click(within(sheet).getByRole('button', { name: 'Autre dessert' }))
    await chooses(user, sheet)
    expect(calls).toBe(2)
    expect(dosageLines()[1]).toBe('Granola10 g prot. aux 100 g−30 g+')
  })

  it('« Ajouter au dîner » note le dessert avec le repas, ferme la feuille, et la bulle tombe pile sur l’objectif', async () => {
    const { api, user } = await opens(afterMeal())
    const sheet = await openDessert(user)
    await chooses(user, sheet)
    await user.click(within(sheet).getByRole('button', { name: 'Ajouter au dîner' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(bubbleText()).toBe('Pile 2 000 ! Dessert noté avec ton dîner.'))
    expect(api.posts).toHaveLength(1)
    expect(api.posts[0]!.key).toMatch(/^".{1,255}"$/)
    expect(api.posts[0]!.body).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      day: '2026-11-13',
      meal: 'dinner',
      items: [
        { type: 'food', food_id: FROMAGE_BLANC, quantity: { amount: 2, unit: 'pot' } },
        { type: 'food', food_id: GRANOLA, quantity: { amount: 30, unit: 'g' } },
      ],
      habit_id: USUAL,
    })
    expect(rowText()).toBe('LMangé !Ajouté. AnnulerLasagnes aux légumes+ Dessert')
    expect(screen.getAllByRole('progressbar').map((gauge) => plain(gauge.getAttribute('aria-label')))).toEqual(['Énergie : 2 000 sur 2 000 kcal', 'Protéines : 118 sur 120 g'])
  })

  it('après un pas de plus, la bulle dit seulement « Noté. » ; « Annuler le dessert » ne retire que lui', async () => {
    const { api, user } = await opens(afterMeal())
    const sheet = await openDessert(user)
    await chooses(user, sheet)
    await user.click(within(sheet).getByRole('button', { name: 'Plus de granola' }))
    await user.click(within(sheet).getByRole('button', { name: 'Ajouter au dîner' }))
    await waitFor(() => expect(bubbleText()).toBe('Noté.'))
    await user.click(within(row()).getByRole('button', { name: 'Annuler le dessert' }))
    await waitFor(() => expect(bubbleText()).toBe('C’est annulé.'))
    expect(api.cancels).toEqual([api.posts[0]!.body.id])
    expect(rowText()).toBe('LMangé !Mangé. AnnulerLasagnes aux légumes+ Dessert')
  })

  it('le midi, « Ajouter au déjeuner » et « avec ton déjeuner »', async () => {
    const { api, user } = await opens(afterMeal({ meal: 'lunch', greeting: 'daytime' }))
    const sheet = await openDessert(user)
    await chooses(user, sheet)
    await user.click(within(sheet).getByRole('button', { name: 'Ajouter au déjeuner' }))
    await waitFor(() => expect(bubbleText()).toBe('Pile 2 000 ! Dessert noté avec ton déjeuner.'))
    expect(api.posts[0]!.body.meal).toBe('lunch')
  })

  it('Popote au repos avec une habitude utilisable : « + Dessert » reste offert et la propose (« Aujourd’hui » § 8)', async () => {
    kitchen(afterMeal())
    server.use(http.get(`${API}/assistant/limite`, () => HttpResponse.json({ ...NORMAL, available: false, mode: 'rest', cause: 'day', back_at: '2026-11-14T05:00:00Z' })))
    mountHome({ reduced: true })
    const user = userEvent.setup()
    await waitFor(() => expect(rowText()).not.toBe(''))

    await user.click(within(row()).getByRole('button', { name: '+ Dessert' }))

    const sheet = await screen.findByRole('dialog', { name: 'Je me repose' })
    expect(await within(sheet).findByRole('button', { name: 'Mon dessert habituel' })).toBeVisible()
  })

  it('Popote au repos : l’habitude reste notable, aux quantités habituelles et sans phrase', async () => {
    const { api, user } = await opens(afterMeal(), { dosage: () => problem(409, 'popote_au_repos', { back_at: '2026-11-14T05:00:00Z' }) })
    const sheet = await openDessert(user)
    await chooses(user, sheet)
    expect(bubbles()).toEqual(['person : Mon dessert habituel', expect.stringMatching(/^popote : Fromage blanc/)])
    expect(dosageLines()).toEqual(['Fromage blanc8 g prot. par pot−2 pots+', 'Granola10 g prot. aux 100 g−40 g+'])
    expect(totals()).toBe('Ce dessert : + 320 kcal, + 20 g prot. Ta journée : 2 040 / 2 000 kcal')
    await user.click(within(sheet).getByRole('button', { name: 'Ajouter au dîner' }))
    await waitFor(() => expect(bubbleText()).toBe('Noté.'))
    expect(api.posts[0]!.body.items).toEqual([
      { type: 'food', food_id: FROMAGE_BLANC, quantity: { amount: 2, unit: 'pot' } },
      { type: 'food', food_id: GRANOLA, quantity: { amount: 40, unit: 'g' } },
    ])
  })

  it('sans objectifs, les quantités habituelles et sans « Ta journée »', async () => {
    const noGoals = afterMeal({ journey: { goals_set: false, energy: { value: 1720, goal: null }, protein: { value: 99, goal: null } } })
    const usual: HabitDosage = {
      ...ADJUSTED,
      mode: 'usual',
      items: ADJUSTED.items.map((item) => ({ ...item, quantity: item.usual_quantity })),
      remaining_before: null,
    }
    const { user } = await opens(noGoals, { dosage: usual })
    const sheet = await openDessert(user)
    await chooses(user, sheet)
    expect(bubbles()).toHaveLength(2)
    expect(totals()).toBe('Ce dessert : + 320 kcal, + 20 g prot.')
  })

  it('une habitude devenue obsolète le dit, relit les habitudes et n’offre rien à noter', async () => {
    const { api, user } = await opens(afterMeal(), { dosage: () => problem(409, 'habitude_obsolete') })
    const sheet = await openDessert(user)
    await waitFor(() => expect(api.habitReads).toBe(1))
    await user.click(within(sheet).getByRole('button', { name: 'Mon dessert habituel' }))
    await waitFor(() => expect(bubbles()).toEqual(['person : Mon dessert habituel', 'popote : Cette habitude a changé. Choisis-en une autre, ou dis-le-moi.']))
    await waitFor(() => expect(api.habitReads).toBe(2))
    expect(within(sheet).queryByRole('button', { name: 'Ajouter au dîner' })).toBeNull()
    expect(within(sheet).getByRole('button', { name: 'Mon dessert habituel' })).toHaveFocus()
  })

  it('un refus du serveur laisse « Pas noté. » et « Réessayer », qui rejoue le même dessert avec la même clé', async () => {
    const { api, user } = await opens(afterMeal())
    api.entryAnswer = () => problem(422, 'saisie_invalide')
    const sheet = await openDessert(user)
    await chooses(user, sheet)
    await user.click(within(sheet).getByRole('button', { name: 'Ajouter au dîner' }))
    await waitFor(() => expect(rowText()).toContain('Pas noté.'))
    expect(bubbleText()).toBe('Oups, pas noté. Réessaie.')
    api.entryAnswer = null
    await user.click(within(row()).getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(bubbleText()).toBe('Pile 2 000 ! Dessert noté avec ton dîner.'))
    expect(api.posts).toHaveLength(2)
    expect(api.posts[1]).toEqual(api.posts[0])
  })

  it('la feuille refermée oublie l’habitude choisie ; aucune violation axe', async () => {
    const { user } = await opens(afterMeal())
    let sheet = await openDessert(user)
    await chooses(user, sheet)
    expect(await verifieAxe(sheet)).toEqual([])
    await user.click(within(sheet).getByRole('button', { name: 'Fermer' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    sheet = await openDessert(user)
    expect(dosageLines()).toEqual([])
    expect(within(sheet).getByRole('button', { name: 'Mon dessert habituel' })).toBeTruthy()
  })
})
