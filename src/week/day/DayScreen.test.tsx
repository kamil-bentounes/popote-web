import { onlineManager } from '@tanstack/react-query'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { CatchUpCard } from '../../api/ressources/catch-up'
import type { Day, DayLine, LineChanged, LineRemoved, MealPatch } from '../../api/ressources/day'
import type { DishDetail } from '../../api/ressources/dish'
import type { FridgeDish } from '../../api/ressources/fridge'
import type { MealEntryCancelled, NewMealEntry } from '../../api/ressources/today'
import type { Week } from '../../api/ressources/week'
import { estCleIdempotence } from '../../api/idempotence'
import { etats } from '../../textes/etats'
import { today as todayTexts } from '../../textes/today'
import { week as texts } from '../../textes/week'
import { verifieAxe } from '../../test/axe'
import { dish, dishDetail, dishPortion, fridgeView } from '../../test/fridge'
import { refusal, weekPatchOf } from '../../test/meals'
import { todayState } from '../../test/today'
import { DESKTOP, setViewport } from '../../test/viewport'
import { API, CHILI_RECIPE, ME, mountWeek, plain, popoteApi, sayApi } from '../../test/week-screen'
import { day, LEA, other, portion, SAM, week } from '../../test/week'

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => serveur.use(http.get(`${API}/me`, () => HttpResponse.json(ME))))
afterEach(() => {
  serveur.resetHandlers()
  onlineManager.setOnline(true)
})
afterAll(() => serveur.close())

const YESTERDAY = day(-1)
const LASAGNES = '00000000-0000-4000-8000-0000000000d1'
const PART = '00000000-0000-4000-8000-0000000000e1'

function line(overrides: Partial<DayLine> & Pick<DayLine, 'line_id' | 'label'>): DayLine {
  return {
    kind: 'food',
    provenance: 'known_food',
    quantity: null,
    kcal: 100,
    protein_g: 5,
    estimated: false,
    values_unknown: false,
    entry_id: '00000000-0000-4000-8000-0000000000b1',
    line_version: 1,
    editable: true,
    ...overrides,
  }
}

const PORTION_LINE = line({ line_id: PART, kind: 'portion', provenance: 'portion', label: 'lasagnes', kcal: 620, protein_g: 32 })
const YOGURT = line({ line_id: '00000000-0000-4000-8000-0000000000c1', label: 'yaourt nature × 2 pots', quantity: { amount: 2, unit: 'pot' }, kcal: 120, protein_g: 8, line_version: 2 })
const APPLE = line({
  line_id: '00000000-0000-4000-8000-0000000000c2',
  provenance: 'estimate',
  label: 'pomme, 150 g',
  quantity: { amount: 150, unit: 'g' },
  kcal: 78,
  protein_g: 0.4,
  estimated: true,
  line_version: 3,
})

/** La ligne telle que la rend une écriture : notée, donc avec sa saisie et sa version. */
const noted = (from: DayLine, overrides: Partial<LineChanged['line']>): LineChanged['line'] => ({ ...from, entry_id: from.entry_id!, line_version: from.line_version! + 1, ...overrides })

type Slot = Day['blocks']['lunch']['meal']
const slot = (overrides: Partial<Slot> = {}): Slot => ({
  person_id: SAM,
  version: 1,
  state: 'nothing_planned',
  needs_noting: false,
  plan: null,
  set_by: null,
  skipped: false,
  ...overrides,
})
type MealBlock = Day['blocks']['lunch']
const mealBlock = (overrides: Partial<Slot> = {}, lines: DayLine[] = [], nothingEntry: MealBlock['nothing_entry'] = null): MealBlock => ({
  meal: slot(overrides),
  lines,
  nothing_entry: nothingEntry,
})

/** Hier, pour Sam : les lasagnes au midi, un soir pas noté, un yaourt et une pomme estimée hors des repas. */
function dayRead(overrides: Partial<Day> = {}): Day {
  return {
    person_id: SAM,
    day: YESTERDAY,
    future: false,
    editable: true,
    complete: false,
    marked: false,
    gauges: { energy_kcal: 1850, protein_g: 96, goal: { energy_kcal: 2400, protein_g: 160 } },
    blocks: {
      lunch: mealBlock({ state: 'eaten' }, [PORTION_LINE]),
      dinner: mealBlock({ needs_noting: true }),
      rest: { lines: [YOGURT, APPLE] },
    },
    server_now: '2026-11-15T19:00:00Z',
    ...overrides,
  }
}

// La réponse décrit aussi l'accueil d'aujourd'hui ; l'écran du jour ne la lit pas (il relit l'accueil).
const today = todayState()
const patch: MealPatch = {
  meal_row: { state: 'planned', dish: null, label: null, last_entry: null, other_ate_planned: null },
  journey: today.journey,
  streak: today.streak,
  chore: null,
  worlds: { week: { state: 'nothing_planned' }, fridge: today.worlds.fridge },
  server_now: '2026-11-15T19:00:00Z',
}

const restored = (askDiscarded: boolean, portion: Partial<NonNullable<LineRemoved['restored_portion']>> = {}): LineRemoved => ({
  removed: 'entry',
  restored_portion: { portion_id: PART, dish_id: LASAGNES, version: 5, taken_out: false, due_on: day(1), ...portion },
  ask_discarded: askDiscarded,
  lost_meals: [],
  patch,
})

type Sent = { key: string | null; ifMatch?: string | null; url: string; body: unknown }
/** Ce que change `PATCH /meal-lines/{id}` : la quantité, ou les vraies valeurs. */
type LineChange = { quantity?: NonNullable<DayLine['quantity']>; values?: { kcal: number; protein_g: number } }

/**
 * Le détail d'un jour côté serveur : `days` rend le jour de chaque membre, une réponse par lecture (la dernière ensuite) ; `change` et
 * `remove` répondent aux écritures d'une ligne (par défaut, faites) ; `cards`, les cartes du rattrapage.
 */
function dayApi(
  options: {
    days?: Record<string, (Day | (() => Response | Promise<Response>))[]>
    change?: (body: LineChange) => Response
    remove?: () => Response
    cards?: readonly CatchUpCard[]
    week?: Week
  } = {},
) {
  const { days = { [SAM]: [dayRead()] } } = options
  const reads: URL[] = []
  const sent: Sent[] = []
  serveur.use(
    http.get(`${API}/me/week`, () => HttpResponse.json(options.week ?? week())),
    http.get(`${API}/days/:day`, ({ request }) => {
      const url = new URL(request.url)
      reads.push(url)
      const person = url.searchParams.get('person_id') ?? SAM
      const replies = days[person] ?? []
      const count = reads.filter((read) => (read.searchParams.get('person_id') ?? SAM) === person).length
      const reply = replies[Math.min(count, replies.length) - 1]
      if (reply === undefined) return refusal(404, 'introuvable')
      return typeof reply === 'function' ? reply() : HttpResponse.json(reply)
    }),
    http.patch(`${API}/meal-lines/:lineId`, async ({ request }) => {
      const body = (await request.json()) as LineChange
      sent.push({ key: request.headers.get('Idempotency-Key'), ifMatch: request.headers.get('If-Match'), url: request.url, body })
      if (options.change) return options.change(body)
      const changed: LineChanged = {
        line: noted(APPLE, { label: `pomme, ${body.quantity!.amount} g`, quantity: body.quantity!, kcal: 104 }),
        gauges: { energy_kcal: 1876, protein_g: 97, goal: { energy_kcal: 2400, protein_g: 160 } },
        patch,
      }
      return HttpResponse.json(changed)
    }),
    http.post(`${API}/meal-lines/:lineId/removals`, async ({ request }) => {
      sent.push({ key: request.headers.get('Idempotency-Key'), url: request.url, body: await request.json() })
      return options.remove?.() ?? HttpResponse.json(restored(false))
    }),
    http.post(`${API}/dishes/:dishId/discards`, async ({ request }) => {
      sent.push({ key: request.headers.get('Idempotency-Key'), url: request.url, body: await request.json() })
      return HttpResponse.json({ gesture_id: '00000000-0000-4000-8000-000000000091', dish: null, released_meals: [] }, { status: 201 })
    }),
    http.put(`${API}/me/day-marks/:day`, ({ request }) => {
      sent.push({ key: request.headers.get('Idempotency-Key'), url: `PUT ${request.url}`, body: null })
      return HttpResponse.json({ outcome: 'done', day: YESTERDAY, marked: true, week_patch: null })
    }),
    http.delete(`${API}/me/day-marks/:day`, ({ request }) => {
      sent.push({ key: null, url: `DELETE ${request.url}`, body: null })
      return HttpResponse.json({ outcome: 'done', day: YESTERDAY, marked: false, week_patch: null })
    }),
    http.get(`${API}/me/catch-up`, () => HttpResponse.json({ meals: options.cards ?? [] })),
  )
  return { reads, sent }
}

/** La part prévue de `portion()` : celle que vise la saisie d'un repas où elle était prévue. */
const PLANNED_PART = '00000000-0000-4000-8000-0000000000f1'

const GRATIN = '00000000-0000-4000-8000-0000000000d2'
const GRATIN_PART = '00000000-0000-4000-8000-0000000000e2'

const CURRY = '00000000-0000-4000-8000-0000000000d3'
const COOKED_TODAY_PART = '00000000-0000-4000-8000-0000000000e3'

/**
 * Le frigo de « Manger en plus » : par défaut, une part de gratin, libre, cuite vendredi 13 ; les saisies reçues, dans l'ordre.
 * La sélection rend toutes les parts de la fiche, dans son ordre.
 */
function eatMoreApi({
  dishes = [dish('gratin', { dish_id: GRATIN, portions: 1, cooked_on: day(-2) })],
  details = [dishDetail('gratin', { dish: { dish_id: GRATIN }, portions: [dishPortion({ portion_id: GRATIN_PART, cooked_on: day(-2) })] })],
}: { dishes?: FridgeDish[]; details?: DishDetail[] } = {}) {
  const entries: NewMealEntry[] = []
  const byId = new Map(details.map((detail) => [detail.dish.dish_id, detail]))
  serveur.use(
    http.get(`${API}/me/fridge`, () => HttpResponse.json(fridgeView({ fridge: { dishes } }))),
    http.get(`${API}/dishes/:id`, ({ params }) => HttpResponse.json(byId.get(String(params.id)))),
    http.get(`${API}/dishes/:id/selections`, ({ params }) =>
      HttpResponse.json({ portions: byId.get(String(params.id))!.portions.map(({ portion_id, version }) => ({ portion_id, version })) }),
    ),
    http.post(`${API}/me/meal-entries`, async ({ request }) => {
      entries.push((await request.json()) as NewMealEntry)
      return HttpResponse.json({ entry: null, lines: [], lost_meals: [], patch: {}, release_offer: null, replacement_offers: [] }, { status: 201 })
    }),
  )
  return entries
}

const NOTHING = '00000000-0000-4000-8000-0000000000a9'

/** L'annulation d'une saisie (`POST /me/meal-entries/{id}/cancellations`) : par défaut faite ; les envois reçus, dans l'ordre. */
function nothingCancellationApi(reply?: () => Response) {
  const sent: Sent[] = []
  serveur.use(
    http.post(`${API}/me/meal-entries/:entryId/cancellations`, async ({ request, params }) => {
      sent.push({ key: request.headers.get('Idempotency-Key'), url: request.url, body: await request.json() })
      const entry = { id: String(params.entryId), version: 3, cancelled: true, day: YESTERDAY, kind: 'nothing', meal: 'dinner' } as const
      return reply?.() ?? HttpResponse.json({ entry, patch, restored_planned: false, lost_meals: [] } satisfies MealEntryCancelled)
    }),
  )
  return sent
}

type User = ReturnType<typeof userEvent.setup>

async function opens(at = YESTERDAY, title = 'Samedi 14 novembre') {
  const user = userEvent.setup()
  const { router } = mountWeek({ at: `/semaine/jour/${at}` })
  await screen.findByRole('heading', { level: 1, name: title })
  await screen.findByRole('region', { name: texts.day.blocks.lunch })
  return { user, router }
}

const block = (name: string) => screen.getByRole('region', { name })
const gaugeNames = () => screen.queryAllByRole('progressbar').map((gauge) => plain(gauge.getAttribute('aria-label')))
const lineButton = (label: string) => screen.getByRole('button', { name: new RegExp(`^${label}`) })
/** Le jour relu après le retrait de la part du midi. */
const withoutLunch = dayRead({ blocks: { ...dayRead().blocks, lunch: mealBlock() } })
const GAUGES_BEFORE = ['Énergie : 1 850 sur 2 400 kcal', 'Protéines : 96 sur 160 g']

async function openLine(user: User, label: string) {
  await user.click(lineButton(label))
  return screen.findByRole('dialog', { name: new RegExp(`^${label}`) })
}

async function setGrams(user: User, sheet: HTMLElement, grams: string) {
  const field = within(sheet).getByLabelText(texts.day.line.grams)
  await user.clear(field)
  await user.type(field, grams)
}

const tap = (user: User, sheet: HTMLElement, name: string) => user.click(within(sheet).getByRole('button', { name }))

describe('Le détail d’un jour (§ 6)', () => {
  it('se lit : les jauges du jour, puis Midi, Soir et le reste, chaque ligne avec sa quantité, ses valeurs et « estimé »', async () => {
    const api = dayApi()
    await opens()

    expect(gaugeNames()).toEqual(GAUGES_BEFORE)
    expect(plain(within(block('Midi')).getByRole('listitem').textContent)).toBe('lasagnes, 620 kcal · 32 g de protéines')
    expect(within(block('Soir')).getByText(texts.day.nothing)).toBeVisible()
    const rest = within(block(texts.day.blocks.rest))
      .getAllByRole('listitem')
      .map((item) => plain(item.textContent))
    expect(rest).toEqual(['yaourt nature × 2 pots, 120 kcal · 8 g de protéines', 'pomme, 150 g, 78 kcal · 0,4 g de protéines estimé'])
    expect(api.reads[0]!.pathname).toBe(`/api/v1/days/${YESTERDAY}`)
    expect(api.reads[0]!.searchParams.get('person_id')).toBe(SAM)
    expect(screen.getByRole('link', { name: texts.backToWeek })).not.toHaveAttribute('aria-current')
    expect(await verifieAxe(document.body)).toEqual([])
  })

  it('une ligne écrite à la main dit sa quantité après son libellé, que l’API rend tel qu’il a été écrit', async () => {
    const leftover = line({ line_id: '00000000-0000-4000-8000-0000000000c3', kind: 'free', provenance: 'estimate', label: 'reste de pizza', quantity: { amount: 120, unit: 'g' }, kcal: 300, protein_g: 12 })
    dayApi({ days: { [SAM]: [dayRead({ blocks: { ...dayRead().blocks, rest: { lines: [leftover] } } })] } })
    await opens()

    expect(plain(within(block(texts.day.blocks.rest)).getByRole('listitem').textContent)).toBe('reste de pizza, 120 g 300 kcal · 12 g de protéines')
  })

  it('le nom d’une ligne qui finit par un chiffre ne se lit pas avec ses valeurs : « Salade composée 1 », puis 640 kcal', async () => {
    const salad = line({ line_id: '00000000-0000-4000-8000-0000000000c6', kind: 'free', provenance: 'estimate', label: 'Salade composée 1', kcal: 640, protein_g: 22.5 })
    dayApi({ days: { [SAM]: [dayRead({ blocks: { ...dayRead().blocks, rest: { lines: [salad] } } })] } })
    await opens()

    expect(plain(lineButton('Salade composée 1').textContent)).toBe('Salade composée 1, 640 kcal · 22,5 g de protéines')
    expect(screen.getByText(/^Salade composée 1/)).not.toHaveTextContent('640')
  })

  it('une part aux valeurs inconnues dit « valeurs inconnues » sur sa ligne, et sous les jauges qu’elle n’y est pas comptée', async () => {
    const poelee = line({ line_id: '00000000-0000-4000-8000-0000000000c4', kind: 'portion', provenance: 'portion', label: 'Poêlée express', kcal: 0, protein_g: 0, values_unknown: true })
    const second = { ...poelee, line_id: '00000000-0000-4000-8000-0000000000c5' }
    dayApi({ days: { [SAM]: [dayRead({ blocks: { ...dayRead().blocks, lunch: mealBlock({ state: 'eaten' }, [PORTION_LINE, poelee, second]) } })] } })
    await opens()

    const lunch = within(block('Midi'))
      .getAllByRole('listitem')
      .map((item) => plain(item.textContent))
    expect(lunch).toEqual(['lasagnes, 620 kcal · 32 g de protéines', 'Poêlée express, valeurs inconnues', 'Poêlée express, valeurs inconnues'])
    expect(screen.getByText('Valeurs inconnues, pas comptées : Poêlée express.')).toBeVisible()
  })

  it('une journée sans part aux valeurs inconnues ne dit rien de plus sous ses jauges', async () => {
    dayApi()
    await opens()

    expect(screen.queryByText(/Valeurs inconnues/)).toBeNull()
  })

  it('on y arrive en touchant le nom d’un jour de la semaine', async () => {
    dayApi({ days: { [SAM]: [dayRead({ day: day(0) })] } })
    const user = userEvent.setup()
    mountWeek()

    await user.click(await screen.findByRole('link', { name: 'Aujourd’hui' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Dimanche 15 novembre' })).toBeVisible()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('region', { name: texts.days })).toBeNull()
  })

  it('« Léa » montre sa journée et ses jauges, à lire : ses objectifs ne se règlent pas d’ici ; d’un jour passé, elle n’en avait pas ce jour-là', async () => {
    const api = dayApi({
      days: {
        [SAM]: [dayRead()],
        [LEA]: [dayRead({ person_id: LEA, gauges: { energy_kcal: 1400, protein_g: 70, goal: null } })],
      },
    })
    const { user } = await opens()

    await user.click(screen.getByRole('button', { name: 'Léa' }))

    expect(await screen.findByText(plain(texts.day.noGoalsThatDay('Léa')))).toBeVisible()
    expect(screen.getByText(plain(texts.day.totals(1400, 70)))).toBeVisible()
    expect(screen.queryByRole('link', { name: todayTexts.journey.setGoals })).toBeNull()
    expect(screen.getByRole('button', { name: 'Léa' })).toHaveAttribute('aria-pressed', 'true')
    expect(api.reads.at(-1)!.searchParams.get('person_id')).toBe(LEA)
    expect(screen.getAllByRole('button', { name: texts.day.addFor('Léa') })).toHaveLength(3)
  })

  it('aujourd’hui, Léa sans objectifs n’en a pas, au présent', async () => {
    const withoutGoals = (on: string) => dayRead({ person_id: LEA, day: on, gauges: { energy_kcal: 450, protein_g: 20, goal: null } })
    dayApi({ days: { [SAM]: [dayRead({ day: day(0) })], [LEA]: [withoutGoals(day(0))] } })
    const { user } = await opens(day(0), 'Dimanche 15 novembre')

    await user.click(screen.getByRole('button', { name: 'Léa' }))

    expect(await screen.findByText(plain(texts.day.noGoals('Léa')))).toBeVisible()
  })

  it('ouvert pour Léa (depuis son bilan), il montre son jour, son titre et l’interrupteur sur « Léa » ; « Moi » y revient', async () => {
    const api = dayApi({ days: { [SAM]: [dayRead()], [LEA]: [dayRead({ person_id: LEA, marked: true })] } })
    const user = userEvent.setup()
    mountWeek({ at: `/semaine/jour/${YESTERDAY}?person=${LEA}` })

    expect(await screen.findByRole('heading', { level: 1, name: texts.day.markedTitle('samedi 14 novembre') })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Léa' })).toHaveAttribute('aria-pressed', 'true')
    await screen.findByRole('region', { name: texts.day.blocks.lunch })
    expect(screen.getAllByRole('button', { name: texts.day.addFor('Léa') })).toHaveLength(3)
    expect(api.reads.map((read) => read.searchParams.get('person_id'))).toEqual([LEA])

    await user.click(screen.getByRole('button', { name: texts.me }))

    expect(screen.getByRole('button', { name: texts.me })).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(api.reads.at(-1)!.searchParams.get('person_id')).toBe(SAM))
  })

  it('ouvert pour quelqu’un hors du foyer, il s’ouvre sur « Moi » sans demander son jour', async () => {
    const api = dayApi()
    await opens(`${YESTERDAY}?person=00000000-0000-4000-8000-00000000dead`)

    expect(screen.getByRole('button', { name: texts.me })).toHaveAttribute('aria-pressed', 'true')
    expect(api.reads.map((read) => read.searchParams.get('person_id'))).toEqual([SAM])
  })

  it('un jour d’une autre année dit son année', async () => {
    dayApi({ days: { [SAM]: [dayRead({ day: '2025-01-01' })] } })
    await opens('2025-01-01', 'Mercredi 1er janvier 2025')

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Mercredi 1er janvier 2025')
  })

  it('sous l’objectif de protéines, la jauge dit ce qu’il manque (153 sur 160 g : « encore 7 g », cas 34) ; atteint, elle ne dit rien de plus', async () => {
    dayApi({
      days: {
        [SAM]: [dayRead({ gauges: { energy_kcal: 2300, protein_g: 153, goal: { energy_kcal: 2400, protein_g: 160 } } })],
        [LEA]: [dayRead({ person_id: LEA, gauges: { energy_kcal: 2000, protein_g: 160, goal: { energy_kcal: 2000, protein_g: 160 } } })],
      },
    })
    const { user } = await opens()

    expect(screen.getByText('encore 7 g')).toBeVisible()
    expect(gaugeNames()).toEqual(['Énergie : 2 300 sur 2 400 kcal', 'Protéines : 153 sur 160 g'])

    await user.click(screen.getByRole('button', { name: 'Léa' }))

    expect(await screen.findByRole('progressbar', { name: 'Protéines\u202f: 160 sur 160 g' })).toBeVisible()
    expect(screen.queryByText(/^encore/)).toBeNull()
  })

  it('aujourd’hui sans mes objectifs : « Tes objectifs ? » et « Régler », comme l’accueil', async () => {
    dayApi({ days: { [SAM]: [dayRead({ day: day(0), gauges: { energy_kcal: 1850, protein_g: 96, goal: null } })] } })
    await opens(day(0), 'Dimanche 15 novembre')

    expect(screen.getByRole('link', { name: todayTexts.journey.setGoals })).toHaveAttribute('href', '/reglages/objectifs')
    expect(gaugeNames()).toEqual([])
  })

  it('un jour d’avant mes objectifs (aucun ce jour-là) : ses totaux, sans l’invitation à les régler', async () => {
    dayApi({ days: { [SAM]: [dayRead({ gauges: { energy_kcal: 1850, protein_g: 96, goal: null } })] } })
    await opens()

    expect(screen.getByText(plain(texts.day.totals(1850, 96)))).toBeVisible()
    expect(screen.queryByRole('link', { name: todayTexts.journey.setGoals })).toBeNull()
    expect(gaugeNames()).toEqual([])
  })

  it('un jour à venir n’a pas de jauges : ses repas prévus, et « Prévoir ce repas » sur un repas vide', async () => {
    const tomorrow = day(1)
    const empty = { lunch: mealBlock(), dinner: mealBlock(), rest: { lines: [] } }
    dayApi({ days: { [SAM]: [dayRead({ day: tomorrow, future: true, gauges: null, blocks: empty })] } })
    await opens(tomorrow, 'Lundi 16 novembre')

    expect(gaugeNames()).toEqual([])
    expect(screen.queryByText(plain(todayTexts.journey.noGoals.strong))).toBeNull()
    // Rien n'a encore pu être noté : la carte de la semaine dit « rien de prévu », le jour aussi.
    for (const name of ['Midi', 'Soir', texts.day.blocks.rest]) expect(within(block(name)).getByText('Rien de prévu.')).toBeVisible()
    expect(within(block('Midi')).getByRole('link', { name: texts.day.planMeal })).toHaveAttribute('href', '/semaine')
    expect(screen.queryByRole('button', { name: texts.catchUp.skipDay })).toBeNull()
  })

  it('un repas prévu et pas encore noté dit ce qui est prévu, à venir comme aujourd’hui', async () => {
    const tomorrow = day(1)
    const planned = {
      lunch: mealBlock({ state: 'planned', plan: portion('chili') }),
      dinner: mealBlock({ state: 'planned', plan: other('Resto') }),
      rest: { lines: [] },
    }
    dayApi({ days: { [SAM]: [dayRead({ day: tomorrow, future: true, gauges: null, blocks: planned })] } })
    await opens(tomorrow, 'Lundi 16 novembre')

    expect(within(block('Midi')).getByText(plain(texts.day.planned('chili')))).toBeVisible()
    expect(within(block('Soir')).getByText(plain(texts.day.planned('Resto')))).toBeVisible()
    expect(within(block('Midi')).queryByText(texts.day.nothing)).toBeNull()
    expect(within(block('Midi')).queryByRole('link', { name: texts.day.planMeal })).toBeNull()
  })

  it('la part prévue dit son état comme la carte de la semaine : « encore congelée », « à sortir ce soir »', async () => {
    const tomorrow = day(1)
    const curry = portion('curry')
    const planned = { lunch: mealBlock({ state: 'planned', plan: curry }), dinner: mealBlock({ state: 'planned', plan: other('Resto') }), rest: { lines: [] } }
    const frozen = week({
      meals: {
        1: {
          lunch: [{ people: [SAM], state: 'planned', plan: curry, label: { code: 'to_take_out', day: day(0) } }],
          dinner: [{ people: [SAM], state: 'planned', plan: other('Resto') }],
        },
      },
    })
    dayApi({ week: frozen, days: { [SAM]: [dayRead({ day: tomorrow, future: true, gauges: null, blocks: planned })] } })
    await opens(tomorrow, 'Lundi 16 novembre')

    expect(within(block('Midi')).getByText('Prévu : curry, à sortir ce soir')).toBeVisible()
    expect(within(block('Soir')).getByText(plain(texts.day.planned('Resto')))).toBeVisible()
  })

  it('« Prévu : … » d’un plat au nom d’un seul mot long se coupe avec un trait d’union, comme sa tuile et sa fiche', async () => {
    const tomorrow = day(1)
    const long = other('Anticonstitutionnellementpoêléedelégumes')
    const planned = { lunch: mealBlock({ state: 'planned', plan: long }), dinner: mealBlock(), rest: { lines: [] } }
    const plannedWeek = week({ meals: { 1: { lunch: [{ people: [SAM], state: 'planned', plan: long }] } } })
    dayApi({ week: plannedWeek, days: { [SAM]: [dayRead({ day: tomorrow, future: true, gauges: null, blocks: planned })] } })
    await opens(tomorrow, 'Lundi 16 novembre')

    expect(within(block('Midi')).getByText(plain(texts.day.planned('Anticonstitutionnellementpoêléedelégumes')))).toHaveClass('wrap-anywhere', 'hyphens-auto')
  })

  it('« encore congelée » sur le soir d’aujourd’hui, et sur ma seule case quand l’autre mange autre chose', async () => {
    const soup = portion('soupe')
    const planned = { lunch: mealBlock(), dinner: mealBlock({ state: 'planned', plan: soup }), rest: { lines: [] } }
    const frozen = week({
      meals: {
        0: {
          dinner: [
            { people: [LEA], state: 'planned', plan: portion('quiche', { dish_id: '00000000-0000-4000-8000-0000000000d9' }) },
            { people: [SAM], state: 'planned', plan: soup, label: { code: 'still_frozen' } },
          ],
        },
      },
    })
    dayApi({ week: frozen, days: { [SAM]: [dayRead({ day: day(0), blocks: planned })] } })
    await opens(day(0), 'Dimanche 15 novembre')

    expect(within(block('Soir')).getByText('Prévu : soupe, encore congelée')).toBeVisible()
  })

  it('un repas prévu où l’on a mangé en plus dit encore ce qui est prévu, puis ce qui a été ajouté (§ 6, § 6.1) ; mangé, il ne le redit pas', async () => {
    const poelee = line({ line_id: '00000000-0000-4000-8000-0000000000c7', kind: 'portion', provenance: 'portion', label: 'Poêlée maison', kcal: 300, protein_g: 12 })
    const blocks = {
      ...dayRead().blocks,
      lunch: mealBlock({ state: 'eaten', plan: portion('lasagnes') }, [PORTION_LINE]),
      dinner: mealBlock({ state: 'planned', plan: portion('blanquette') }, [poelee]),
    }
    dayApi({ days: { [SAM]: [dayRead({ day: day(0), blocks })] } })
    await opens(day(0), 'Dimanche 15 novembre')

    const planned = within(block('Soir')).getByText(plain(texts.day.planned('blanquette')))
    expect(planned).toBeVisible()
    expect(planned.compareDocumentPosition(within(block('Soir')).getByRole('list')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(plain(within(block('Soir')).getByRole('listitem').textContent)).toBe('Poêlée maison, 300 kcal · 12 g de protéines')
    expect(within(block('Midi')).queryByText(/^Prévu/)).toBeNull()
  })

  it('« Prévoir ce repas » ouvre la feuille de ce repas sur la semaine, pour celle dont on lit le jour ; refermée, le focus est sur sa ligne', async () => {
    const tomorrow = day(1)
    const empty = { lunch: mealBlock(), dinner: mealBlock(), rest: { lines: [] } }
    dayApi({
      days: {
        [SAM]: [dayRead({ day: tomorrow, future: true, gauges: null, blocks: { ...empty, dinner: mealBlock({ state: 'planned', plan: portion('chili') }) } })],
        [LEA]: [dayRead({ person_id: LEA, day: tomorrow, future: true, gauges: null, blocks: empty })],
      },
    })
    serveur.use(http.get(`${API}/me/week`, () => HttpResponse.json(week({ meals: { 1: { dinner: [{ people: [SAM], state: 'planned', plan: portion('chili') }] } } }))))
    const { user } = await opens(tomorrow, 'Lundi 16 novembre')
    await user.click(screen.getByRole('button', { name: 'Léa' }))

    await user.click(await within(block('Soir')).findByRole('link', { name: texts.day.planMeal }))

    const sheet = await screen.findByRole('dialog', { name: 'Demain soir' })
    expect(within(sheet).queryByRole('group', { name: texts.meal.forWhom })).toBeNull()
    expect(within(sheet).queryByText('chili')).toBeNull()
    fireEvent(sheet, new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('button', { name: /^lundi 16, soir\u202f: rien de prévu, pour Léa/ })).toHaveFocus()
  })

  it('au-delà de 7 jours, tout se lit et rien ne se change', async () => {
    const readOnly = (from: DayLine) => ({ ...from, editable: false })
    const blocks = dayRead().blocks
    dayApi({
      days: {
        [SAM]: [
          dayRead({
            editable: false,
            blocks: { lunch: { ...blocks.lunch, lines: [readOnly(PORTION_LINE)] }, dinner: blocks.dinner, rest: { lines: [readOnly(APPLE)] } },
          }),
        ],
      },
    })
    await opens()

    expect(screen.getByText('pomme, 150 g')).toBeVisible()
    expect(screen.getByText(texts.day.estimated)).toBeVisible()
    for (const name of [texts.day.blocks.lunch, texts.day.blocks.dinner, texts.day.blocks.rest]) expect(within(block(name)).queryAllByRole('button')).toEqual([])
    expect(screen.queryByRole('button', { name: texts.catchUp.skipDay })).toBeNull()
  })

  it('une personne d’un autre foyer : la lecture est refusée, l’écran le dit', async () => {
    dayApi({ days: { [SAM]: [() => refusal(404, 'introuvable')] } })
    mountWeek({ at: `/semaine/jour/${YESTERDAY}` })

    expect(await screen.findByRole('alert')).toHaveTextContent(etats.erreurTitre)
    expect(screen.queryByRole('heading', { level: 1, name: 'Samedi 14 novembre' })).toBeNull()
  })

  it('une adresse qui ne nomme pas un jour est une page introuvable, sans appel', async () => {
    const api = dayApi()
    mountWeek({ at: '/semaine/jour/2026-13-45' })

    expect(await screen.findByRole('heading', { level: 1, name: /introuvable/i })).toBeVisible()
    expect(api.reads).toEqual([])
  })
})

describe('La feuille d’une ligne', () => {
  it('changer les grammes envoie la quantité à la version lue, et les jauges suivent l’API', async () => {
    const api = dayApi()
    const { user } = await opens()
    const sheet = await openLine(user, 'pomme')

    await setGrams(user, sheet, '200')
    await tap(user, sheet, texts.day.line.save)

    await waitFor(() => expect(gaugeNames()).toEqual(['Énergie : 1 876 sur 2 400 kcal', 'Protéines : 97 sur 160 g']))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(plain(lineButton('pomme').textContent)).toBe('pomme, 200 g, 104 kcal · 0,4 g de protéines')
    const [sent] = api.sent as [Sent]
    expect(sent.url).toBe(`${API}/meal-lines/${APPLE.line_id}`)
    expect(sent.ifMatch).toBe('"v3"')
    expect(estCleIdempotence(sent.key)).toBe(true)
    expect(sent.body).toEqual({ quantity: { amount: 200, unit: 'g' } })
  })

  it('le retour arrière du navigateur ferme la feuille d’une ligne et laisse sur le jour ; fermée autrement, elle ne laisse pas de retour à faire', async () => {
    dayApi()
    const { user, router } = await opens()
    const lineSheet = () => screen.queryByRole('dialog', { name: /^yaourt nature/ })

    await openLine(user, 'yaourt nature')
    act(() => router.history.back())
    await waitFor(() => expect(lineSheet()).toBeNull())
    expect(router.state.location.pathname).toBe(`/semaine/jour/${YESTERDAY}`)

    fireEvent(await openLine(user, 'yaourt nature'), new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(lineSheet()).toBeNull())
    await waitFor(() => expect(router.history.canGoBack()).toBe(false))
  })

  it('une ligne en pièces se change au compteur, dans son unité', async () => {
    const api = dayApi({ change: ({ quantity }) => HttpResponse.json({ line: noted(YOGURT, { quantity }), gauges: dayRead().gauges!, patch } satisfies LineChanged) })
    const { user } = await opens()
    const sheet = await openLine(user, 'yaourt nature')

    await tap(user, sheet, texts.day.line.more)
    await tap(user, sheet, texts.day.line.save)

    await waitFor(() => expect(api.sent).toHaveLength(1))
    expect(api.sent[0]!.body).toEqual({ quantity: { amount: 3, unit: 'pot' } })
    expect(api.sent[0]!.ifMatch).toBe('"v2"')
  })

  it('le compteur s’arrête à 1 et à 20', async () => {
    dayApi({ days: { [SAM]: [dayRead({ blocks: { ...dayRead().blocks, rest: { lines: [{ ...YOGURT, label: 'yaourt nature × 1 pot', quantity: { amount: 1, unit: 'pot' } }] } } })] } })
    const { user } = await opens()
    const sheet = await openLine(user, 'yaourt nature')

    const fewer = within(sheet).getByRole('button', { name: texts.day.line.fewer })
    expect(fewer).toHaveAttribute('aria-disabled', 'true')
    expect(within(sheet).getByText('1 pot')).toBeVisible()
    // Au clavier, la borne garde le focus sur son bouton : il ne s'éteint pas sous le doigt.
    fewer.focus()
    await user.keyboard('{Enter}')
    expect(within(sheet).getByText('1 pot')).toBeVisible()
    const more = within(sheet).getByRole('button', { name: texts.day.line.more })
    more.focus()
    for (let count = 1; count < 21; count += 1) await user.keyboard('{Enter}')
    expect(more).toHaveAttribute('aria-disabled', 'true')
    expect(more).toHaveFocus()
    expect(within(sheet).getByText('20 pots')).toBeVisible()
  })

  it('des grammes hors de 0,1 à 5 000 ne partent pas', async () => {
    const api = dayApi()
    const { user } = await opens()
    const sheet = await openLine(user, 'pomme')

    await setGrams(user, sheet, '6000')
    await tap(user, sheet, texts.day.line.save)

    expect(within(sheet).getByText(texts.day.line.gramsInvalid)).toBeVisible()
    expect(api.sent).toEqual([])
  })

  it('une part se retire seulement : sa feuille n’a pas de quantité', async () => {
    dayApi()
    const { user } = await opens()
    const sheet = await openLine(user, 'lasagnes')

    expect(within(sheet).queryByRole('button', { name: texts.day.line.save })).toBeNull()
    expect(within(sheet).getByRole('button', { name: texts.day.line.remove })).toBeVisible()
    expect(await verifieAxe(sheet)).toEqual([])
  })

  it('« Retirer » une part mangée la rend à son état d’avant : la journée se relit sans elle', async () => {
    const api = dayApi({ days: { [SAM]: [dayRead(), withoutLunch] } })
    const { user } = await opens()
    const sheet = await openLine(user, 'lasagnes')

    await tap(user, sheet, texts.day.line.remove)

    // « Retiré » d'abord : il ne s'accorde avec aucun nom (« Pâtes au beurre : retiré. »).
    expect(await screen.findByText('Retiré : lasagnes.')).toBeVisible()
    await waitFor(() => expect(screen.queryByRole('button', { name: /^lasagnes/ })).toBeNull())
    const [sent] = api.sent as [Sent]
    expect(sent.url).toBe(`${API}/meal-lines/${PART}/removals`)
    expect(sent.body).toEqual({ line_version: 1 })
    expect(estCleIdempotence(sent.key)).toBe(true)
  })

  it('« Retirer » une part dont le repas prévu a été pris entre-temps : elle revient libre, et l’écran le dit (§ 10)', async () => {
    const lost = { ...restored(false), lost_meals: [{ day: '2026-11-19', meal: 'dinner' as const, person_id: SAM, reason: 'taken' as const }] }
    dayApi({ days: { [SAM]: [dayRead(), withoutLunch] }, remove: () => HttpResponse.json(lost) })
    const { user } = await opens()
    const sheet = await openLine(user, 'lasagnes')

    await tap(user, sheet, texts.day.line.remove)

    const said = await screen.findByText(plain(texts.day.removed('lasagnes').strong))
    expect(plain(said.closest('p')?.textContent ?? null)).toBe('Retiré : lasagnes. Le repas prévu jeudi soir a changé entre-temps : la part revient libre.')
  })

  // Spec § 6.1 : une part du congélateur mangée en plus revient sortie, avec sa date, jamais au congélateur. `due_on` est le jour où
  // elle passe « à jeter » : elle se mange jusqu'à la veille, comme le dit le Frigo (« sortie aujourd'hui, à manger demain »).
  it.each([
    { dueOn: '2026-11-19', lostMeals: [], sentence: 'Retiré : lasagnes. La part reste sortie, à manger d’ici mercredi.' },
    { dueOn: '2026-11-17', lostMeals: [], sentence: 'Retiré : lasagnes. La part reste sortie, à manger demain.' },
    { dueOn: '2026-11-16', lostMeals: [], sentence: 'Retiré : lasagnes. La part reste sortie, à manger aujourd’hui.' },
    { dueOn: '2026-11-15', lostMeals: [], sentence: 'Retiré : lasagnes. La part reste sortie.' },
    {
      dueOn: '2026-11-21',
      lostMeals: [{ day: '2026-11-19', meal: 'dinner' as const, person_id: SAM, reason: 'taken' as const }],
      sentence: 'Retiré : lasagnes. Le repas prévu jeudi soir a changé entre-temps : la part revient libre. Elle reste sortie, à manger d’ici vendredi.',
    },
    // Sortie, elle ne tient plus jusqu'au repas où elle était prévue : rien n'a changé entre-temps, c'est sa date (§ 10).
    {
      dueOn: '2026-11-17',
      lostMeals: [{ day: '2026-11-19', meal: 'dinner' as const, person_id: SAM, reason: 'expires_before' as const }],
      sentence: 'Retiré : lasagnes. Je la remets au frigo : une part sortie ne retourne pas au congélateur. Elle n’est plus prévue jeudi soir, à manger demain.',
    },
    {
      dueOn: '2026-11-19',
      lostMeals: [{ day: '2026-11-19', meal: 'lunch' as const, person_id: SAM, reason: 'expires_before' as const }],
      sentence: 'Retiré : lasagnes. Je la remets au frigo : une part sortie ne retourne pas au congélateur. Elle n’est plus prévue jeudi midi, à manger d’ici mercredi.',
    },
    // Pris entre-temps, le repas l'emporte sur la date : l'API le dit, l'écran ne le devine pas.
    {
      dueOn: '2026-11-17',
      lostMeals: [{ day: '2026-11-19', meal: 'dinner' as const, person_id: SAM, reason: 'taken' as const }],
      sentence: 'Retiré : lasagnes. Le repas prévu jeudi soir a changé entre-temps : la part revient libre. Elle reste sortie, à manger demain.',
    },
  ])('« Retirer » une part revenue sortie du congélateur le dit : « $sentence »', async ({ dueOn, lostMeals, sentence }) => {
    const out = { ...restored(false, { taken_out: true, due_on: dueOn }), lost_meals: lostMeals }
    dayApi({ days: { [SAM]: [dayRead(), withoutLunch] }, remove: () => HttpResponse.json(out) })
    const { user } = await opens()
    const sheet = await openLine(user, 'lasagnes')

    await tap(user, sheet, texts.day.line.remove)

    const said = await screen.findByText(plain(texts.day.removed('lasagnes').strong))
    expect(plain(said.closest('p')?.textContent ?? null)).toBe(sentence)
  })

  it('ce que Popote a dit d’une écriture reste au jour où elle a eu lieu : « Léa » l’efface', async () => {
    dayApi({ days: { [SAM]: [dayRead()], [LEA]: [dayRead({ person_id: LEA })] } })
    const { user } = await opens()
    const sheet = await openLine(user, 'lasagnes')
    await tap(user, sheet, texts.day.line.remove)
    expect(await screen.findByText(plain(texts.day.removed('lasagnes').strong))).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Léa' }))

    await waitFor(() => expect(screen.getByRole('button', { name: 'Léa' })).toHaveAttribute('aria-pressed', 'true'))
    expect(screen.queryByText(plain(texts.day.removed('lasagnes').strong))).toBeNull()
  })

  it('une ligne retirée part de la journée sans attendre sa relecture, et le focus va au bloc qui la portait', async () => {
    dayApi({ days: { [SAM]: [dayRead(), () => new Promise<Response>(() => {})] } })
    const { user } = await opens()
    const sheet = await openLine(user, 'yaourt nature')

    await tap(user, sheet, texts.day.line.remove)

    expect(await screen.findByText('Retiré : yaourt nature × 2 pots.')).toBeVisible()
    expect(screen.queryByRole('button', { name: /^yaourt nature/ })).toBeNull()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: texts.day.blocks.rest })).toHaveFocus())
  })

  it('la part revenue a passé sa date : « Tu l’as jetée ? », et « Oui » la jette à sa version', async () => {
    const api = dayApi({ days: { [SAM]: [dayRead(), withoutLunch] }, remove: () => HttpResponse.json(restored(true)) })
    const { user } = await opens()
    const sheet = await openLine(user, 'lasagnes')
    await tap(user, sheet, texts.day.line.remove)

    // La question remplace le bouton touché : elle prend son focus.
    expect(await within(sheet).findByText(plain(texts.day.discarded.strong))).toBeVisible()
    expect(within(sheet).getByRole('heading', { level: 3 })).toHaveFocus()
    await tap(user, sheet, texts.day.discardedYes)

    expect(await screen.findByText(plain(texts.day.thrown.strong))).toBeVisible()
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: texts.day.blocks.lunch })).toHaveFocus())
    const discard = api.sent[1]!
    expect(discard.url).toBe(`${API}/dishes/${LASAGNES}/discards`)
    expect(discard.body).toMatchObject({ parts: [{ portion_id: PART, version: 5 }] })
    expect(estCleIdempotence(discard.key)).toBe(true)
  })

  it('« Non, je l’ai encore » ne jette rien', async () => {
    const api = dayApi({ remove: () => HttpResponse.json(restored(true)) })
    const { user } = await opens()
    const sheet = await openLine(user, 'lasagnes')
    await tap(user, sheet, texts.day.line.remove)
    await user.click(await within(sheet).findByRole('button', { name: texts.day.discardedNo }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.sent).toHaveLength(1)
  })

  it('la ligne a changé ailleurs (412) : rien n’est écrit, la feuille montre la ligne à jour', async () => {
    dayApi({ change: () => refusal(412, 'ligne_perimee', { current: noted(APPLE, { label: 'pomme, 180 g', quantity: { amount: 180, unit: 'g' } }) }) })
    const { user } = await opens()
    const sheet = await openLine(user, 'pomme')
    await setGrams(user, sheet, '200')
    await tap(user, sheet, texts.day.line.save)

    expect(await within(sheet).findByText(texts.day.stale.strong)).toBeVisible()
    expect(within(sheet).getByLabelText(texts.day.line.grams)).toHaveValue(180)
    expect(plain(lineButton('pomme').textContent)).toContain('180 g')
    expect(gaugeNames()).toEqual(GAUGES_BEFORE)
  })

  it('refusée (409) : la raison est dite, rien n’est écrit', async () => {
    dayApi({ change: () => refusal(409, 'ligne_non_modifiable') })
    const { user } = await opens()
    const sheet = await openLine(user, 'yaourt nature')
    await tap(user, sheet, texts.day.line.more)
    await tap(user, sheet, texts.day.line.save)

    expect(await within(sheet).findByText(texts.day.refusals.ligne_non_modifiable.strong)).toBeVisible()
    expect(gaugeNames()).toEqual(GAUGES_BEFORE)
  })

  it('l’issue inconnue : « Pas sûr que ce soit noté. » ; « Réessayer » renvoie le même changement sous la même clé', async () => {
    let calls = 0
    const api = dayApi({
      change: ({ quantity }) =>
        ++calls === 1 ? refusal(409, 'requete_en_cours') : HttpResponse.json({ line: noted(YOGURT, { quantity }), gauges: dayRead().gauges!, patch } satisfies LineChanged),
    })
    const { user } = await opens()
    const sheet = await openLine(user, 'yaourt nature')
    await tap(user, sheet, texts.day.line.more)
    await tap(user, sheet, texts.day.line.save)

    expect(await within(sheet).findByText(texts.write.uncertain)).toBeVisible()
    await tap(user, sheet, texts.write.retry)

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.sent).toHaveLength(2)
    expect(api.sent[1]).toEqual(api.sent[0])
  })

  it('hors ligne : « En attente. », puis le changement part au retour du réseau', async () => {
    const api = dayApi()
    const { user } = await opens()
    const sheet = await openLine(user, 'pomme')
    await setGrams(user, sheet, '200')
    onlineManager.setOnline(false)
    await tap(user, sheet, texts.day.line.save)

    expect(await within(sheet).findByText(texts.write.pending)).toBeVisible()
    expect(api.sent).toEqual([])
    onlineManager.setOnline(true)

    await waitFor(() => expect(api.sent).toHaveLength(1))
  })

  it('un double appui sur « Enregistrer » n’envoie qu’un changement', async () => {
    const api = dayApi()
    const { user } = await opens()
    const sheet = await openLine(user, 'pomme')
    await setGrams(user, sheet, '200')

    await user.dblClick(within(sheet).getByRole('button', { name: texts.day.line.save }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.sent).toHaveLength(1)
  })
})

describe('Ce que le jour offre encore', () => {
  it('« estimé » puis « Je les donne » : les vraies valeurs partent sur la version lue ; la ligne n’est plus estimée, le focus revient à son bloc', async () => {
    const api = dayApi({
      change: () => HttpResponse.json({ line: noted(APPLE, { kcal: 95, protein_g: 0.5, estimated: false }), gauges: dayRead().gauges!, patch } satisfies LineChanged),
    })
    const { user } = await opens()

    await user.click(screen.getByRole('button', { name: texts.day.estimated }))
    const sheet = await screen.findByRole('dialog', { name: texts.day.estimate.title })
    expect(within(sheet).getByText(plain(texts.day.estimate.question))).toBeVisible()
    await tap(user, sheet, texts.day.estimate.give)

    expect(within(sheet).getByRole('heading', { level: 3, name: texts.day.estimate.values })).toHaveFocus()
    await user.type(within(sheet).getByRole('textbox', { name: texts.day.estimate.kcal }), '95')
    await user.type(within(sheet).getByRole('textbox', { name: texts.day.estimate.protein }), '0,5')
    await tap(user, sheet, texts.day.line.save)

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.sent).toEqual([{ key: expect.any(String), ifMatch: '"v3"', url: `${API}/meal-lines/${APPLE.line_id}`, body: { values: { kcal: 95, protein_g: 0.5 } } }])
    expect(estCleIdempotence(api.sent[0]!.key)).toBe(true)
    expect(screen.queryByRole('button', { name: texts.day.estimated })).toBeNull()
    expect(plain(lineButton('pomme').textContent)).toContain('95 kcal')
    expect(screen.getByRole('heading', { level: 2, name: texts.day.blocks.rest })).toHaveFocus()
  })

  it('« Je les donne » : des valeurs hors bornes se disent sur leur champ, le premier prend le focus, rien ne part', async () => {
    const api = dayApi()
    const { user } = await opens()
    await user.click(screen.getByRole('button', { name: texts.day.estimated }))
    const sheet = await screen.findByRole('dialog', { name: texts.day.estimate.title })
    await tap(user, sheet, texts.day.estimate.give)

    const kcal = within(sheet).getByRole('textbox', { name: texts.day.estimate.kcal })
    const protein = within(sheet).getByRole('textbox', { name: texts.day.estimate.protein })
    await user.type(kcal, '95,5')
    await user.type(protein, '501')
    await tap(user, sheet, texts.day.line.save)

    expect(kcal).toHaveAccessibleDescription(texts.day.estimate.kcalInvalid)
    expect(protein).toHaveAccessibleDescription(texts.day.estimate.proteinInvalid)
    expect(kcal).toHaveFocus()
    expect(api.sent).toEqual([])
  })

  it('« estimé » d’une part : ses valeurs sont celles de son plat, la feuille dit où elles se corrigent, sans « Je les donne » que l’API refuserait', async () => {
    const estimatedPortion = { ...PORTION_LINE, estimated: true }
    const api = dayApi({ days: { [SAM]: [dayRead({ blocks: { ...dayRead().blocks, lunch: mealBlock({ state: 'eaten' }, [estimatedPortion]), rest: { lines: [] } } })] } })
    const { user } = await opens()

    await user.click(within(block('Midi')).getByRole('button', { name: texts.day.estimated }))
    const sheet = await screen.findByRole('dialog', { name: texts.day.estimate.title })

    expect(sheet).toHaveTextContent(plain(texts.day.estimate.portion))
    expect(within(sheet).queryByRole('button', { name: texts.day.estimate.give })).toBeNull()
    await tap(user, sheet, texts.day.estimate.understood)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.sent).toEqual([])
  })

  it('« Je les donne » sur une ligne changée ailleurs (412) : la raison est dite, et le second envoi part sur la version à jour', async () => {
    let calls = 0
    const api = dayApi({
      change: () =>
        ++calls === 1
          ? refusal(412, 'ligne_perimee', { current: noted(APPLE, { line_version: 4 }) })
          : HttpResponse.json({ line: noted(APPLE, { line_version: 5, kcal: 95, estimated: false }), gauges: dayRead().gauges!, patch } satisfies LineChanged),
    })
    const { user } = await opens()
    await user.click(screen.getByRole('button', { name: texts.day.estimated }))
    const sheet = await screen.findByRole('dialog', { name: texts.day.estimate.title })
    await tap(user, sheet, texts.day.estimate.give)
    await user.type(within(sheet).getByRole('textbox', { name: texts.day.estimate.kcal }), '95')
    await user.type(within(sheet).getByRole('textbox', { name: texts.day.estimate.protein }), '1')
    await tap(user, sheet, texts.day.line.save)

    expect(await within(sheet).findByText(texts.day.stale.strong)).toBeVisible()
    await tap(user, sheet, texts.day.line.save)

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.sent.map(({ ifMatch }) => ifMatch)).toEqual(['"v3"', '"v4"'])
  })

  it('« Je les donne » refusé (409 valeurs_connues) : la raison est dite dans la feuille, rien n’est écrit', async () => {
    dayApi({ change: () => refusal(409, 'valeurs_connues') })
    const { user } = await opens()
    await user.click(screen.getByRole('button', { name: texts.day.estimated }))
    const sheet = await screen.findByRole('dialog', { name: texts.day.estimate.title })
    await tap(user, sheet, texts.day.estimate.give)
    await user.type(within(sheet).getByRole('textbox', { name: texts.day.estimate.kcal }), '95')
    await user.type(within(sheet).getByRole('textbox', { name: texts.day.estimate.protein }), '1')
    await tap(user, sheet, texts.day.line.save)

    expect(await within(sheet).findByText(texts.day.refusals.valeurs_connues.strong)).toBeVisible()
    expect(gaugeNames()).toEqual(GAUGES_BEFORE)
  })

  it('« Noter ce repas » ouvre la carte de ce repas seulement', async () => {
    const card = (meal: 'lunch' | 'dinner', when: string): CatchUpCard => ({ day: when, meal, slot_version: 1, kind: 'empty', dish: null, portion: null, other_label: null })
    dayApi({ cards: [card('dinner', day(-2)), card('dinner', YESTERDAY)] })
    const { user } = await opens()

    await user.click(within(block('Soir')).getByRole('button', { name: texts.day.noteMeal }))

    const sheet = await screen.findByRole('dialog', { name: texts.catchUp.title })
    expect(plain((await within(sheet).findByRole('heading', { level: 3 })).textContent)).toBe('Hier soir : tu as mangé quoi ?')
  })

  it('un repas laissé en « Je ne sais plus » offre encore « Noter ce repas » : la feuille lit la carte de ce seul repas', async () => {
    const card: CatchUpCard = { day: YESTERDAY, meal: 'dinner', slot_version: 1, kind: 'empty', dish: null, portion: null, other_label: null }
    dayApi({ days: { [SAM]: [dayRead({ blocks: { ...dayRead().blocks, dinner: mealBlock({ skipped: true }) } })] } })
    const asked: URLSearchParams[] = []
    serveur.use(
      http.get(`${API}/me/catch-up`, ({ request }) => {
        const query = new URL(request.url).searchParams
        asked.push(query)
        return HttpResponse.json({ meals: query.has('day') ? [card] : [] })
      }),
    )
    const { user } = await opens()

    await user.click(within(block('Soir')).getByRole('button', { name: texts.day.noteMeal }))

    const sheet = await screen.findByRole('dialog', { name: texts.catchUp.title })
    expect(plain((await within(sheet).findByRole('heading', { level: 3 })).textContent)).toBe('Hier soir : tu as mangé quoi ?')
    expect(asked.map((query) => [query.get('day'), query.get('meal')])).toEqual([[YESTERDAY, 'dinner']])
  })

  it('un repas laissé en « Je ne sais plus » d’un jour marqué « je ne note pas » n’offre pas « Noter ce repas »', async () => {
    dayApi({ days: { [SAM]: [dayRead({ marked: true, blocks: { ...dayRead().blocks, dinner: mealBlock({ skipped: true }) } })] } })
    await opens()

    expect(within(block('Soir')).queryByRole('button', { name: texts.day.noteMeal })).toBeNull()
  })

  it('« Noter ce repas » noté, la feuille dit que ce repas est fait, sans parler des autres repas à rattraper', async () => {
    const card = (meal: 'lunch' | 'dinner', when: string): CatchUpCard => ({ day: when, meal, slot_version: 1, kind: 'empty', dish: null, portion: null, other_label: null })
    dayApi({ cards: [card('dinner', day(-2)), card('dinner', YESTERDAY)] })
    serveur.use(
      http.post(`${API}/catch-up-answers`, () =>
        HttpResponse.json({ outcome: 'done', day_complete: false, release_offer: null, week_patch: weekPatchOf(week()) }, { status: 201 }),
      ),
    )
    const { user } = await opens()

    await user.click(within(block('Soir')).getByRole('button', { name: texts.day.noteMeal }))
    const sheet = await screen.findByRole('dialog', { name: texts.catchUp.title })
    await user.click(await within(sheet).findByRole('button', { name: texts.catchUp.nothing }))

    expect(await within(sheet).findByText('Hier soir, c’est fait !')).toBeVisible()
    expect(within(sheet).queryByText(plain(texts.catchUp.done))).toBeNull()
  })

  it.each([['« Fermer »'], ['Échap']])('le repas noté, « Noter ce repas » n’est plus là : fermée par %s, la feuille rend le focus au titre du bloc', async (how) => {
    const card: CatchUpCard = { day: YESTERDAY, meal: 'dinner', slot_version: 1, kind: 'empty', dish: null, portion: null, other_label: null }
    const dinnerNoted = dayRead({ blocks: { ...dayRead().blocks, dinner: mealBlock({ state: 'nothing_eaten' }) } })
    dayApi({ days: { [SAM]: [dayRead(), dinnerNoted] } })
    let answered = false
    serveur.use(
      http.get(`${API}/me/catch-up`, () => HttpResponse.json({ meals: answered ? [] : [card] })),
      http.post(`${API}/catch-up-answers`, () => {
        answered = true
        return HttpResponse.json({ outcome: 'done', day_complete: false, release_offer: null, week_patch: weekPatchOf(week()) }, { status: 201 })
      }),
    )
    const { user } = await opens()

    await user.click(within(block('Soir')).getByRole('button', { name: texts.day.noteMeal }))
    const sheet = await screen.findByRole('dialog', { name: texts.catchUp.title })
    await user.click(await within(sheet).findByRole('button', { name: texts.catchUp.nothing }))
    await within(sheet).findByText('Hier soir, c’est fait !')
    await waitFor(() => expect(within(block('Soir')).queryByRole('button', { name: texts.day.noteMeal })).toBeNull())
    // jsdom n'émet pas `cancel` sur Échap : c'est l'événement que le navigateur envoie au dialogue.
    if (how === 'Échap') fireEvent(sheet, new Event('cancel', { cancelable: true }))
    else await user.click(within(sheet).getByRole('button', { name: texts.catchUp.close }))

    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: texts.day.blocks.dinner })).toHaveFocus())
  })

  it('un repas noté « rien » le dit, avec sa coche ; « Retirer » annule cette note à sa version, le jour se relit et le focus va au bloc', async () => {
    const nothingNoted = dayRead({ blocks: { ...dayRead().blocks, dinner: mealBlock({ state: 'nothing_eaten' }, [], { id: NOTHING, version: 2 }) } })
    const api = dayApi({ days: { [SAM]: [nothingNoted, dayRead()] } })
    const cancellations = nothingCancellationApi()
    const { user } = await opens()
    const dinner = block(texts.day.blocks.dinner)
    expect(within(dinner).getByText(texts.slot.nothing_eaten)).toBeVisible()
    expect(within(dinner).queryByText(texts.day.nothing)).toBeNull()

    await user.click(within(dinner).getByRole('button', { name: texts.day.line.remove }))

    // « Retiré : rien. » se lirait « rien n'a été retiré »
    expect(await screen.findByText('Le soir n’est plus noté.')).toBeVisible()
    const [sent] = cancellations as [Sent]
    expect(sent.url).toBe(`${API}/me/meal-entries/${NOTHING}/cancellations`)
    expect(sent.body).toEqual({ entry_version: 2 })
    expect(estCleIdempotence(sent.key)).toBe(true)
    await waitFor(() => expect(within(block(texts.day.blocks.dinner)).queryByText(texts.slot.nothing_eaten)).toBeNull())
    expect(api.reads).toHaveLength(2)
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: texts.day.blocks.dinner })).toHaveFocus())
  })

  it('un « rien » qui ne se retire plus (noté par l’ancienne appli, ou suivi d’une autre saisie) se lit, sans « Retirer »', async () => {
    dayApi({ days: { [SAM]: [dayRead({ blocks: { ...dayRead().blocks, dinner: mealBlock({ state: 'nothing_eaten' }) } })] } })
    await opens()

    const dinner = block(texts.day.blocks.dinner)
    expect(within(dinner).getByText(texts.slot.nothing_eaten)).toBeVisible()
    expect(within(dinner).queryByRole('button', { name: texts.day.line.remove })).toBeNull()
  })

  it.each([
    ['n’est plus la dernière saisie du repas', 'saisie_non_derniere', texts.day.refusals.saisie_non_derniere.strong],
    ['a changé ailleurs', 'saisie_perimee', texts.day.mealStale.strong],
  ])('« Retirer » un « rien » qui %s (409 %s) : la raison est dite, le jour se relit', async (_, code, said) => {
    const nothingNoted = dayRead({ blocks: { ...dayRead().blocks, dinner: mealBlock({ state: 'nothing_eaten' }, [], { id: NOTHING, version: 1 }) } })
    const api = dayApi({ days: { [SAM]: [nothingNoted, dayRead()] } })
    nothingCancellationApi(() => refusal(409, code, { today: patch }))
    const { user } = await opens()

    await user.click(within(block(texts.day.blocks.dinner)).getByRole('button', { name: texts.day.line.remove }))

    expect(await screen.findByText(said)).toBeVisible()
    await waitFor(() => expect(api.reads).toHaveLength(2))
  })

  it('« + Ajouter » sous un repas ouvre la saisie d’« Aujourd’hui », visée sur ce repas de ce jour ; le jour se relit à sa fermeture', async () => {
    const api = dayApi({ days: { [SAM]: [dayRead({ blocks: { ...dayRead().blocks, lunch: mealBlock({ state: 'eaten', plan: portion('lasagnes') }, [PORTION_LINE]) } })] } })
    const popote = popoteApi(serveur)
    const { user } = await opens()

    await user.click(within(block('Midi')).getByRole('button', { name: texts.day.add }))

    const saying = await screen.findByRole('dialog', { name: todayTexts.other.title })
    expect(saying).toHaveTextContent(plain(texts.catchUp.sayLine('hier midi')))
    await user.type(within(saying).getByRole('textbox', { name: todayTexts.popote.request }), 'Un yaourt{Enter}')
    await waitFor(() => expect(popote.turns).toEqual([{ text: 'Un yaourt', target: { day: YESTERDAY, meal: 'lunch', portion_id: PLANNED_PART } }]))
    const before = api.reads.length
    await user.click(within(saying).getByRole('button', { name: todayTexts.popote.close }))
    await waitFor(() => expect(api.reads.length).toBeGreaterThan(before))
  })

  it('« + Ajouter » quand Popote se repose : les plats du frigo et les habitudes restent là (« Aujourd’hui » § 8) ; le plat noté, le jour se relit', async () => {
    const api = dayApi({ days: { [SAM]: [dayRead({ blocks: { ...dayRead().blocks, lunch: mealBlock({ state: 'planned', plan: portion('lasagnes') }) } })] } })
    const entries = sayApi(serveur)
    const { user } = await opens()

    await user.click(within(block('Midi')).getByRole('button', { name: texts.day.add }))
    const saying = await screen.findByRole('dialog', { name: todayTexts.popote.resting.title })
    expect(await within(saying).findByRole('button', { name: 'Mon dessert habituel' })).toBeVisible()
    await user.click(await within(saying).findByRole('button', { name: 'Chili' }))
    await waitFor(() => expect(saying).toHaveTextContent('Chili : 540 kcal et 31 g de protéines. Je le note pour hier midi ?'))
    const before = api.reads.length
    await user.click(within(saying).getByRole('button', { name: texts.say.note }))

    await waitFor(() => expect(screen.queryByRole('dialog', { name: todayTexts.popote.resting.title })).toBeNull())
    expect(entries.map(({ url, body }) => ({ url, body }))).toEqual([
      {
        url: '/api/v1/me/meal-entries',
        body: {
          id: expect.any(String),
          day: YESTERDAY,
          meal: 'lunch',
          items: [{ type: 'stock_dish', dish: { recipe_id: CHILI_RECIPE, label: 'Chili con carne', location: 'frigo', state: 'au_frais' } }],
        },
      },
    ])
    await waitFor(() => expect(api.reads.length).toBeGreaterThan(before))
  })

  it('« + Ajouter » sous le reste de la journée, Popote au repos : les habitudes seulement, un plat ne se note pas hors d’un repas', async () => {
    dayApi()
    sayApi(serveur)
    const { user } = await opens()

    await user.click(within(block(texts.day.blocks.rest)).getByRole('button', { name: texts.day.add }))
    const saying = await screen.findByRole('dialog', { name: todayTexts.popote.resting.title })
    expect(await within(saying).findByRole('button', { name: 'Mon dessert habituel' })).toBeVisible()
    expect(within(saying).queryByRole('button', { name: 'Chili' })).toBeNull()
  })

  it('« + Ajouter » quand Popote se repose, sans habitude ni plat du frigo cuit avant ce jour : la saisie ne mènerait qu’à un champ éteint, aucun bloc ne l’offre', async () => {
    dayApi()
    sayApi(serveur)
    serveur.use(
      http.get(`${API}/me/habits`, () => HttpResponse.json({ items: [], next_cursor: null })),
      http.get(`${API}/me/fridge`, () => HttpResponse.json(fridgeView({ fridge: { dishes: [dish('chili', { portions: 1, cooked_on: day(0) })] } }))),
    )
    await opens()

    for (const name of ['Midi', texts.day.blocks.dinner, texts.day.blocks.rest]) {
      await waitFor(() => expect(within(block(name)).queryByRole('button', { name: texts.day.add })).toBeNull())
    }
  })

  it('« + Ajouter » sous le reste de la journée vise ce bloc, sans part prévue', async () => {
    dayApi()
    const popote = popoteApi(serveur)
    const { user } = await opens()

    await user.click(within(block(texts.day.blocks.rest)).getByRole('button', { name: texts.day.add }))

    const saying = await screen.findByRole('dialog', { name: todayTexts.other.title })
    expect(saying).toHaveTextContent(plain(texts.catchUp.sayLine(texts.restMoment(-1, 'samedi'))))
    await user.type(within(saying).getByRole('textbox', { name: todayTexts.popote.request }), 'Une pomme{Enter}')
    await waitFor(() => expect(popote.turns).toEqual([{ text: 'Une pomme', target: { day: YESTERDAY, meal: 'rest', portion_id: null } }]))
  })

  it('« Ajouter pour Léa » vise son repas et sa part prévue, à son nom', async () => {
    const leaLunch = mealBlock({ person_id: LEA, state: 'planned', plan: portion('lasagnes') })
    dayApi({ days: { [SAM]: [dayRead()], [LEA]: [dayRead({ person_id: LEA, blocks: { ...dayRead().blocks, lunch: leaLunch } })] } })
    const popote = popoteApi(serveur)
    const { user } = await opens()

    await user.click(screen.getByRole('button', { name: 'Léa' }))
    await user.click(within(await screen.findByRole('region', { name: 'Midi' })).getByRole('button', { name: texts.day.addFor('Léa') }))

    const saying = await screen.findByRole('dialog', { name: todayTexts.other.title })
    expect(saying).toHaveTextContent(plain(texts.catchUp.sayLine('hier midi', 'Léa')))
    await user.type(within(saying).getByRole('textbox', { name: todayTexts.popote.request }), 'Une salade{Enter}')
    await waitFor(() =>
      expect(popote.turns).toEqual([{ text: 'Une salade', target: { day: YESTERDAY, meal: 'lunch', portion_id: PLANNED_PART, person_id: LEA } }]),
    )
  })

  it('« + Manger autre chose en plus » note une part sur ce repas d’hier, puis le jour se relit', async () => {
    const api = dayApi({ days: { [SAM]: [dayRead(), dayRead({ gauges: { energy_kcal: 2450, protein_g: 128, goal: { energy_kcal: 2400, protein_g: 160 } } })] } })
    const entries = eatMoreApi()
    const { user } = await opens()

    await user.click(within(block('Soir')).getByRole('button', { name: texts.eatMore.open }))
    const sheet = await screen.findByRole('dialog', { name: 'Hier soir' })
    await user.click(await within(sheet).findByRole('button', { name: texts.eatMore.more('gratin') }))
    await tap(user, sheet, texts.eatMore.done)
    await tap(user, sheet, texts.eatMore.note)

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(entries).toEqual([
      { id: expect.any(String), day: YESTERDAY, meal: 'dinner', items: [{ type: 'chosen_portion', portion_id: GRATIN_PART, portion_version: 1, expired_ok: false }] },
    ])
    expect(plain(screen.getByText(texts.eatMore.noted.strong).textContent)).toBe('C’est noté.')
    await waitFor(() => expect(gaugeNames()).toEqual(['Énergie : 2 450 sur 2 400 kcal', 'Protéines : 128 sur 160 g']))
    expect(api.reads.length).toBe(2)
  })

  it('« + Manger autre chose en plus » sur le repas d’hier ne propose ni un plat cuit après lui, ni ses parts cuites après', async () => {
    dayApi()
    const entries = eatMoreApi({
      dishes: [dish('gratin', { dish_id: GRATIN, portions: 2, cooked_on: day(-2) }), dish('curry', { dish_id: CURRY, portions: 1, cooked_on: day(0) })],
      details: [
        dishDetail('gratin', {
          dish: { dish_id: GRATIN, cooked_on: day(-2) },
          portions: [dishPortion({ portion_id: COOKED_TODAY_PART, cooked_on: day(0) }), dishPortion({ portion_id: GRATIN_PART, cooked_on: day(-2) })],
        }),
      ],
    })
    const { user } = await opens()

    await user.click(within(block('Soir')).getByRole('button', { name: texts.eatMore.open }))
    const sheet = await screen.findByRole('dialog', { name: 'Hier soir' })
    const more = await within(sheet).findByRole('button', { name: texts.eatMore.more('gratin') })
    expect(within(sheet).queryByRole('button', { name: texts.eatMore.more('curry') })).toBeNull()
    await waitFor(() => expect(more).not.toHaveAttribute('aria-disabled'))
    expect(plain(within(sheet).getByRole('group', { name: 'gratin' }).textContent)).toBe('gratin encore 4 jours, 1 part − 0 +')
    await user.click(more)
    await waitFor(() => expect(more).toHaveAttribute('aria-disabled', 'true'))
    await tap(user, sheet, texts.eatMore.done)
    await tap(user, sheet, texts.eatMore.note)

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(entries).toEqual([
      { id: expect.any(String), day: YESTERDAY, meal: 'dinner', items: [{ type: 'chosen_portion', portion_id: GRATIN_PART, portion_version: 1, expired_ok: false }] },
    ])
  })

  it('« + Manger autre chose en plus » sur le repas d’hier ne propose pas un plat dont seule une part à jeter est d’avant lui', async () => {
    dayApi()
    eatMoreApi({
      dishes: [dish('dahl', { dish_id: CURRY, portions: 2, to_discard: 1, cooked_on: day(-5) })],
      details: [
        dishDetail('dahl', {
          dish: { dish_id: CURRY, cooked_on: day(-5) },
          portions: [
            dishPortion({ cooked_on: day(-5), state: 'to_discard', allowed: { ...dishPortion().allowed, eat: false } }),
            dishPortion({ cooked_on: day(0) }),
            dishPortion({ cooked_on: day(0) }),
          ],
        }),
      ],
    })
    const { user } = await opens()

    await user.click(within(block('Soir')).getByRole('button', { name: texts.eatMore.open }))
    const sheet = await screen.findByRole('dialog', { name: 'Hier soir' })

    expect(await within(sheet).findByText(texts.eatMore.allCookedAfter)).toBeVisible()
    expect(within(sheet).queryByRole('group', { name: 'dahl' })).toBeNull()
  })

  it('« + Manger autre chose en plus » sur le repas d’hier, quand tout le frigo a été cuit après, le dit', async () => {
    dayApi()
    eatMoreApi({ dishes: [dish('curry', { dish_id: CURRY, portions: 1, cooked_on: day(0) })], details: [] })
    const { user } = await opens()

    await user.click(within(block('Soir')).getByRole('button', { name: texts.eatMore.open }))
    const sheet = await screen.findByRole('dialog', { name: 'Hier soir' })

    expect(await within(sheet).findByText(texts.eatMore.allCookedAfter)).toBeVisible()
    expect(within(sheet).queryByText(texts.eatMore.empty)).toBeNull()
  })

  it('« + Manger autre chose en plus » : à chacun de mes repas notables, sauf ceux où je n’étais pas là, et pas pour l’autre', async () => {
    const away = dayRead({ blocks: { ...dayRead().blocks, dinner: mealBlock({ state: 'away', needs_noting: true }) } })
    dayApi({ days: { [SAM]: [away], [LEA]: [dayRead({ person_id: LEA })] } })
    const { user } = await opens()
    expect(within(block('Midi')).getByRole('button', { name: texts.eatMore.open })).toBeVisible()
    expect(within(block('Soir')).queryByRole('button', { name: texts.eatMore.open })).toBeNull()
    expect(within(block(texts.day.blocks.rest)).queryByRole('button', { name: texts.eatMore.open })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Léa' }))
    await screen.findAllByRole('button', { name: texts.day.addFor('Léa') })
    expect(screen.queryByRole('button', { name: texts.eatMore.open })).toBeNull()
  })

  it.each([
    ['à venir', dayRead({ day: day(1), future: true }), 'Lundi 16 novembre'],
    ['de plus de 7 jours', dayRead({ day: day(-8), editable: false }), 'Samedi 7 novembre'],
  ])('un jour %s ne prend pas de « + Manger autre chose en plus »', async (_case, read, title) => {
    dayApi({ days: { [SAM]: [read] } })
    await opens(read.day, title)
    expect(screen.queryByRole('button', { name: texts.eatMore.open })).toBeNull()
  })

  it('« Je ne note pas ce jour », puis « Je le note finalement » quand il est marqué : le titre du jour le dit, et prend le focus (§ 16)', async () => {
    const api = dayApi({ days: { [SAM]: [dayRead(), dayRead({ marked: true }), dayRead()] } })
    const { user } = await opens()

    await user.click(screen.getByRole('button', { name: texts.catchUp.skipDay }))
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Samedi 14 novembre\u202f: je ne note pas ce jour' })).toHaveFocus())
    await user.click(screen.getByRole('button', { name: texts.catchUp.unskipDay }))
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Samedi 14 novembre' })).toHaveFocus())

    await waitFor(() => expect(api.sent.map((sent) => sent.url)).toEqual([`PUT ${API}/me/day-marks/${YESTERDAY}`, `DELETE ${API}/me/day-marks/${YESTERDAY}`]))
    expect(estCleIdempotence(api.sent[0]!.key)).toBe(true)
  })

  it('« Je ne note pas ce jour » ne se dit que pour soi, et pas d’un jour complet', async () => {
    dayApi({ days: { [SAM]: [dayRead({ complete: true })], [LEA]: [dayRead({ person_id: LEA })] } })
    const { user } = await opens()
    expect(screen.queryByRole('button', { name: texts.catchUp.skipDay })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Léa' }))

    await screen.findAllByRole('button', { name: texts.day.addFor('Léa') })
    expect(screen.queryByRole('button', { name: texts.catchUp.skipDay })).toBeNull()
  })
})

describe('Sur PC, le jour s’ouvre en panneau (§ 12)', () => {
  beforeEach(() => setViewport(DESKTOP))

  const panel = (name = 'Dimanche 15 novembre') => screen.findByRole('dialog', { name })
  const grid = () => screen.queryByRole('region', { name: texts.days, hidden: true })

  async function opensFromWeek() {
    dayApi({ days: { [SAM]: [dayRead({ day: day(0) })] } })
    const user = userEvent.setup()
    const { router } = mountWeek()
    await user.click(await screen.findByRole('link', { name: 'Aujourd’hui' }))
    const sheet = await panel()
    await within(sheet).findByRole('region', { name: texts.day.blocks.lunch })
    return { user, router, sheet }
  }

  it('le nom d’un jour ouvre son panneau par-dessus la grille, qui reste là', async () => {
    const { router, sheet } = await opensFromWeek()

    expect(sheet).toHaveClass('feuille--cote')
    expect(router.state.location.pathname).toBe(`/semaine/jour/${day(0)}`)
    expect(grid()).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1, name: 'Dimanche 15 novembre' })).toBeNull()
  })

  it('« Retour à la semaine » le referme en revenant en arrière : « Précédent » ne le rouvre pas, et le focus revient au jour', async () => {
    const { user, router, sheet } = await opensFromWeek()

    await user.click(within(sheet).getByRole('button', { name: texts.backToWeek }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(router.state.location.pathname).toBe('/semaine')
    expect(router.history.canGoBack()).toBe(false)
    expect(grid()).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('link', { name: 'Aujourd’hui' })).toHaveFocus())
  })

  it('« Je ne note pas ce jour » : le titre du panneau le dit, et prend le focus', async () => {
    dayApi({ days: { [SAM]: [dayRead(), dayRead({ marked: true })] } })
    const user = userEvent.setup()
    mountWeek({ at: `/semaine/jour/${YESTERDAY}` })
    const sheet = await panel('Samedi 14 novembre')

    await user.click(await within(sheet).findByRole('button', { name: texts.catchUp.skipDay }))

    await waitFor(() => expect(within(sheet).getByRole('heading', { level: 2, name: 'Samedi 14 novembre\u202f: je ne note pas ce jour' })).toHaveFocus())
    expect(sheet).toHaveAccessibleName('Samedi 14 novembre\u202f: je ne note pas ce jour')
  })

  it('Échap le referme aussi', async () => {
    const { router, sheet } = await opensFromWeek()

    fireEvent(sheet, new Event('cancel', { cancelable: true }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/semaine'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('ouvert par son adresse, il est posé sur la semaine, et s’y referme', async () => {
    dayApi()
    const user = userEvent.setup()
    const { router } = mountWeek({ at: `/semaine/jour/${YESTERDAY}` })
    const sheet = await panel('Samedi 14 novembre')
    expect(await screen.findByRole('region', { name: texts.days, hidden: true })).toBeInTheDocument()

    await user.click(within(sheet).getByRole('button', { name: texts.backToWeek }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/semaine'))
    expect(router.history.canGoBack()).toBe(false)
    expect(grid()).toBeInTheDocument()
  })
})
