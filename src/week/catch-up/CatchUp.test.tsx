import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { CatchUpAnswered, CatchUpCard } from '../../api/ressources/catch-up'
import type { Review, ReviewPhrase } from '../../api/ressources/review'
import type { Week } from '../../api/ressources/week'
import { estCleIdempotence } from '../../api/idempotence'
import { today as todayTexts } from '../../textes/today'
import { week as texts } from '../../textes/week'
import { verifieAxe } from '../../test/axe'
import { refusal, weekPatchOf } from '../../test/meals'
import { API, bubbleText, CHILI_RECIPE, DESSERT_HABIT, FROMAGE_BLANC, ME, mountWeek, plain, popoteApi, sayApi } from '../../test/week-screen'
import { day, LEA, portion, SAM, week } from '../../test/week'

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => serveur.use(http.get(`${API}/me`, () => HttpResponse.json(ME))))
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const LASAGNES = { dish_id: '00000000-0000-4000-8000-0000000000d1', short_name: 'lasagnes', image_id: null }
const PART = '00000000-0000-4000-8000-0000000000e1'

/** Une carte de rattrapage ; par défaut, vendredi soir, une part de lasagnes prévue et encore là. */
function card(overrides: Partial<CatchUpCard> = {}): CatchUpCard {
  return {
    day: day(-2),
    meal: 'dinner',
    slot_version: 3,
    kind: 'planned_portion',
    dish: LASAGNES,
    portion: { portion_id: PART, version: 2, to_discard: false, still_there: true },
    other_label: null,
    ...overrides,
  }
}
const nothingPlanned = (overrides: Partial<CatchUpCard>) => card({ kind: 'empty', dish: null, portion: null, ...overrides })

/** Un bilan sans jours, réduit à sa phrase : ce test ne regarde que s'il se relit. */
const reviewOf = (phrase: ReviewPhrase): Review => ({
  person_id: SAM,
  period: 'last_7_days',
  days: [],
  complete_days: 0,
  averages: { energy_kcal: null, protein_g: null, goal: null, variable_goal: false },
  in_goals: { days: 0, out_of: 0 },
  streak: { days: 0, counts_today: false },
  discarded: 0,
  phrase,
  server_now: '2026-11-15T19:00:00Z',
})

const uncaught = (count: number): Week => week({ bubble: { kind: 'uncaught_meals', count, oldest_day: day(-2), newest_day: day(-1) } })

function answered(overrides: Partial<CatchUpAnswered> = {}): CatchUpAnswered {
  return { outcome: 'done', day_complete: false, release_offer: null, week_patch: weekPatchOf(week()), ...overrides }
}

type Sent = { key: string | null; body: Record<string, unknown> }

/**
 * La semaine et le rattrapage côté serveur : `cards` à chaque lecture des cartes (une liste, ou une réponse par lecture, la dernière
 * ensuite), `answer` à chaque réponse (par défaut : notée).
 */
function catchUpApi(options: { cards: readonly CatchUpCard[] | (() => Response)[]; answer?: (body: Record<string, unknown>) => Response; before?: Week }) {
  const { before = uncaught(2) } = options
  const reads: URL[] = []
  const sent: Sent[] = []
  const marks: { method: string; day: string }[] = []
  const changes: Record<string, unknown>[] = []
  let weekReads = 0
  const replies = typeof options.cards[0] === 'function' ? (options.cards as (() => Response)[]) : [() => HttpResponse.json({ meals: options.cards })]
  serveur.use(
    http.get(`${API}/me/week`, () => {
      weekReads += 1
      return HttpResponse.json(before)
    }),
    http.get(`${API}/me/catch-up`, ({ request }) => {
      reads.push(new URL(request.url))
      return replies[Math.min(reads.length, replies.length) - 1]!()
    }),
    http.post(`${API}/catch-up-answers`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      sent.push({ key: request.headers.get('Idempotency-Key'), body })
      return options.answer?.(body) ?? HttpResponse.json(answered(), { status: 201 })
    }),
    http.put(`${API}/me/day-marks/:day`, ({ params }) => {
      marks.push({ method: 'PUT', day: String(params.day) })
      return HttpResponse.json({ outcome: 'done', day: params.day, marked: true, week_patch: weekPatchOf(week()) })
    }),
    http.delete(`${API}/me/day-marks/:day`, ({ params }) => {
      marks.push({ method: 'DELETE', day: String(params.day) })
      return HttpResponse.json({ outcome: 'done', day: params.day, marked: false, week_patch: weekPatchOf(week()) })
    }),
    http.post(`${API}/meal-changes`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      changes.push(body)
      return HttpResponse.json(
        { outcome: 'done', meals: [{ day: body.day, meal: body.meal }], consequences: [], week_patch: weekPatchOf(week()) },
        { status: 201 },
      )
    }),
  )
  return { reads, sent, marks, changes, weekReads: () => weekReads }
}

type User = ReturnType<typeof userEvent.setup>

async function opens(title = texts.catchUp.title) {
  const user = userEvent.setup()
  mountWeek()
  // Au premier essai, l'écran se charge encore : sans bulle, « pas en chargement » serait vrai trop tôt.
  await user.click(await screen.findByRole('button', { name: texts.catchUp.open }))
  const sheet = await screen.findByRole('dialog', { name: title })
  return { user, sheet }
}

/** La question de la carte montrée. */
const question = async (sheet: HTMLElement) => plain((await within(sheet).findByRole('heading', { level: 3 })).textContent)
const tap = (user: User, sheet: HTMLElement, name: string) => user.click(within(sheet).getByRole('button', { name }))
const fateGroup = (sheet: HTMLElement, name = 'Et ta part de lasagnes\u202f?') => within(sheet).getByRole('group', { name })

describe('Rattraper les repas pas notés (§ 5.3)', () => {
  it('le « Oui » de la bulle ouvre les cartes, de la plus ancienne à la plus récente, avec leurs quatre réponses', async () => {
    const api = catchUpApi({ cards: [card(), nothingPlanned({ day: day(-1), meal: 'lunch' })] })
    const { sheet } = await opens()

    expect(await question(sheet)).toBe('Vendredi soir : tu avais prévu une part de lasagnes : mangée ?')
    for (const name of [texts.catchUp.eaten, texts.catchUp.otherThing, texts.catchUp.nothing, texts.catchUp.forgot, texts.catchUp.skipDay]) {
      expect(within(sheet).getByRole('button', { name })).toBeVisible()
    }
    expect(api.reads[0]!.searchParams.get('for_person_id')).toBe(SAM)
    expect(await verifieAxe(sheet)).toEqual([])
  })

  it('la bulle 4 n’offre « Oui » qu’à elle : une autre bulle n’ouvre pas le rattrapage', async () => {
    catchUpApi({ cards: [card()], before: week() })
    mountWeek()
    await waitFor(() => expect(bubbleText()).not.toBe(texts.loading))
    expect(screen.queryByRole('button', { name: texts.catchUp.open })).toBeNull()
  })

  it('« Oui, mangé » note la part prévue sous une clé, et la carte suivante prend le focus', async () => {
    const api = catchUpApi({ cards: [card(), nothingPlanned({ day: day(-1), meal: 'lunch', slot_version: 0 })] })
    const { user, sheet } = await opens()
    await question(sheet)

    await tap(user, sheet, texts.catchUp.eaten)

    await waitFor(async () => expect(await question(sheet)).toBe('Hier midi : tu as mangé quoi ?'))
    await waitFor(() => expect(within(sheet).getByRole('heading', { level: 3 })).toHaveFocus())
    expect(api.sent).toHaveLength(1)
    const [{ key, body }] = api.sent as [Sent]
    expect(estCleIdempotence(key)).toBe(true)
    expect(body).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), person_id: SAM, day: day(-2), meal: 'dinner', slot_version: 3, answer: 'eaten_planned' })
  })

  it('« Rien » : le récapitulatif demande ce que devient la part prévue ; sans réponse, elle reste où elle est (cas 39)', async () => {
    const api = catchUpApi({ cards: [card()] })
    const { user, sheet } = await opens()
    await question(sheet)

    await tap(user, sheet, texts.catchUp.nothing)

    expect(within(sheet).getByText('Vendredi soir : rien.')).toBeVisible()
    const fates = fateGroup(sheet)
    expect(within(fates).getAllByRole('button').map((button) => button.textContent)).toEqual(['Au frigo', 'Au congélateur', 'À la poubelle'])
    expect(api.sent).toEqual([])
    await tap(user, sheet, texts.catchUp.note)
    await waitFor(() => expect(api.sent).toHaveLength(1))
    expect(api.sent[0]!.body).toMatchObject({ answer: 'nothing', part_fate: null })
  })

  it('« Rien », puis « Au congélateur » : la part prévue part au congélateur (cas 40)', async () => {
    const api = catchUpApi({ cards: [card()] })
    const { user, sheet } = await opens()
    await question(sheet)
    await tap(user, sheet, texts.catchUp.nothing)

    await user.click(within(fateGroup(sheet)).getByRole('button', { name: 'Au congélateur' }))
    expect(within(fateGroup(sheet)).getByRole('button', { name: 'Au congélateur' })).toHaveAttribute('aria-pressed', 'true')
    await tap(user, sheet, texts.catchUp.note)

    await waitFor(() => expect(api.sent).toHaveLength(1))
    expect(api.sent[0]!.body).toMatchObject({ answer: 'nothing', part_fate: 'freezer' })
  })

  it('« Au frigo » : Popote propose un repas vide, et « Oui » y pose la part', async () => {
    const offer = { portion_id: PART, day: day(0), meal: 'dinner' as const, person_id: SAM, slot_version: 0 }
    const api = catchUpApi({ cards: [card()], answer: () => HttpResponse.json(answered({ release_offer: offer }), { status: 201 }) })
    const { user, sheet } = await opens()
    await question(sheet)
    await tap(user, sheet, texts.catchUp.nothing)
    await user.click(within(fateGroup(sheet)).getByRole('button', { name: 'Au frigo' }))
    await tap(user, sheet, texts.catchUp.note)

    expect(await within(sheet).findByText('Je te la mets ce soir ?')).toBeVisible()
    await tap(user, sheet, texts.catchUp.yes)

    await waitFor(() => expect(api.changes).toHaveLength(1))
    expect(api.changes[0]).toMatchObject({
      day: day(0),
      meal: 'dinner',
      persons: [{ person_id: SAM, slot_version: 0, plan: { kind: 'portion', dish_id: LASAGNES.dish_id, portion_id: PART } }],
    })
    expect(await within(sheet).findByText('Lasagnes ce soir.')).toBeVisible()
  })

  it('« Non » à la proposition : rien n’est posé, la carte suivante vient', async () => {
    const offer = { portion_id: PART, day: day(0), meal: 'dinner' as const, person_id: SAM, slot_version: 0 }
    const api = catchUpApi({ cards: [card()], answer: () => HttpResponse.json(answered({ release_offer: offer }), { status: 201 }) })
    const { user, sheet } = await opens()
    await question(sheet)
    await tap(user, sheet, texts.catchUp.nothing)
    await user.click(within(fateGroup(sheet)).getByRole('button', { name: 'Au frigo' }))
    await tap(user, sheet, texts.catchUp.note)
    await within(sheet).findByText('Je te la mets ce soir ?')

    await tap(user, sheet, texts.catchUp.no)

    expect(await within(sheet).findByText(plain(texts.catchUp.done))).toBeVisible()
    expect(api.changes).toEqual([])
  })

  it('le congélateur refusé dit sa raison et s’éteint ; un autre devenir part sous une autre clé', async () => {
    const api = catchUpApi({
      cards: [card()],
      answer: (body) =>
        body.part_fate === 'freezer'
          ? refusal(409, 'part_non_eligible', { parts: [{ portion_id: PART, reason: 'taken_out' }], week_patch: weekPatchOf(week()) })
          : HttpResponse.json(answered(), { status: 201 }),
    })
    const { user, sheet } = await opens()
    await question(sheet)
    await tap(user, sheet, texts.catchUp.nothing)
    await user.click(within(fateGroup(sheet)).getByRole('button', { name: 'Au congélateur' }))
    await tap(user, sheet, texts.catchUp.note)

    expect(await within(sheet).findByText('Elle a déjà été décongelée : elle ne se recongèle pas.')).toBeVisible()
    expect(within(fateGroup(sheet)).getByRole('button', { name: 'Au congélateur' })).toBeDisabled()
    await user.click(within(fateGroup(sheet)).getByRole('button', { name: 'À la poubelle' }))
    await tap(user, sheet, texts.catchUp.note)

    await waitFor(() => expect(api.sent).toHaveLength(2))
    expect(api.sent[1]!.body).toMatchObject({ answer: 'nothing', part_fate: 'trash' })
    expect(api.sent[1]!.key).not.toBe(api.sent[0]!.key)
  })

  it('une part à jeter ne se garde ni au frigo ni au congélateur', async () => {
    catchUpApi({ cards: [card({ portion: { portion_id: PART, version: 2, to_discard: true, still_there: true } })] })
    const { user, sheet } = await opens()
    await question(sheet)

    await tap(user, sheet, texts.catchUp.nothing)

    expect(within(fateGroup(sheet)).getByRole('button', { name: 'Au frigo' })).toBeDisabled()
    expect(within(fateGroup(sheet)).getByRole('button', { name: 'Au congélateur' })).toBeDisabled()
    expect(within(fateGroup(sheet)).getByRole('button', { name: 'À la poubelle' })).toBeEnabled()
    expect(within(sheet).getByText('Elle est à jeter.')).toBeVisible()
  })

  it('la part d’origine n’est plus là : « Rien » ne demande rien, et « Oui, mangé » sans part libre dit « Il n’y a plus de lasagnes. »', async () => {
    const api = catchUpApi({
      cards: [card({ portion: { portion_id: PART, version: 2, to_discard: false, still_there: false } })],
      answer: (body) =>
        body.answer === 'eaten_planned'
          ? refusal(409, 'plus_de_part', { dish_id: LASAGNES.dish_id, week_patch: weekPatchOf(week()) })
          : HttpResponse.json(answered(), { status: 201 }),
    })
    const { user, sheet } = await opens()
    await question(sheet)

    await tap(user, sheet, texts.catchUp.eaten)

    expect(await within(sheet).findByText('Il n’y a plus de lasagnes.')).toBeVisible()
    expect(await question(sheet)).toBe('Vendredi soir : tu avais prévu une part de lasagnes : mangée ?')
    await tap(user, sheet, texts.catchUp.nothing)
    await waitFor(() => expect(api.sent).toHaveLength(2))
    expect(api.sent[1]!.body).toMatchObject({ answer: 'nothing' })
    expect(within(sheet).queryByRole('group')).toBeNull()
  })

  it('« Je ne sais plus » : la carte ne revient pas (cas 42) ; à la fin, tout est rattrapé et la semaine se relit', async () => {
    const api = catchUpApi({ cards: [card()] })
    const { user, sheet } = await opens()
    await question(sheet)

    await tap(user, sheet, texts.catchUp.forgot)

    expect(await within(sheet).findByText(plain(texts.catchUp.done))).toBeVisible()
    expect(api.sent[0]!.body).toMatchObject({ answer: 'skip' })
    await waitFor(() => expect(api.weekReads()).toBe(2))
    await tap(user, sheet, texts.catchUp.close)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('un repas rattrapé fait relire le bilan, même lu il y a moins de 30 s', async () => {
    catchUpApi({ cards: [card()] })
    let reviewReads = 0
    serveur.use(
      http.get(`${API}/me/review`, () => {
        reviewReads += 1
        return HttpResponse.json(reviewOf(reviewReads === 1 ? 'no_complete_day' : 'great_week'))
      }),
    )
    const user = userEvent.setup()
    mountWeek({ at: '/semaine/bilan', staleTime: 30_000 })
    expect(await screen.findByText(plain(texts.review.phrases.no_complete_day.strong))).toBeVisible()
    await user.click(screen.getByRole('link', { name: texts.backToWeek }))
    await user.click(await screen.findByRole('button', { name: texts.catchUp.open }))
    const sheet = await screen.findByRole('dialog', { name: texts.catchUp.title })
    await question(sheet)

    await tap(user, sheet, texts.catchUp.forgot)
    await within(sheet).findByText(plain(texts.catchUp.done))
    await tap(user, sheet, texts.catchUp.close)
    await user.click(screen.getByRole('link', { name: texts.review.link }))

    expect(await screen.findByText(plain(texts.review.phrases.great_week.strong))).toBeVisible()
    expect(reviewReads).toBe(2)
  })

  it('« Je ne note pas ce jour » écarte les cartes du jour ; « Je le note finalement » les rend (cas 57)', async () => {
    const api = catchUpApi({ cards: [card(), nothingPlanned({ day: day(-1), meal: 'lunch' })] })
    const { user, sheet } = await opens()
    await question(sheet)

    await tap(user, sheet, texts.catchUp.skipDay)

    await waitFor(async () => expect(await question(sheet)).toBe('Hier midi : tu as mangé quoi ?'))
    expect(within(sheet).getByText('Vendredi : je ne le note pas.')).toBeVisible()
    expect(api.marks).toEqual([{ method: 'PUT', day: day(-2) }])
    await tap(user, sheet, texts.catchUp.unskipDay)

    await waitFor(() => expect(api.marks).toEqual([{ method: 'PUT', day: day(-2) }, { method: 'DELETE', day: day(-2) }]))
    await waitFor(async () => expect(await question(sheet)).toBe('Vendredi soir : tu avais prévu une part de lasagnes : mangée ?'))
    expect(within(sheet).queryByText('Vendredi : je ne le note pas.')).toBeNull()
  })

  it('un repas « pas là » : « Je le dis », « Rien », « Je ne sais plus » ; « Je le dis » ouvre la saisie visée sur ce repas, « Rien » note tout de suite', async () => {
    const api = catchUpApi({ cards: [nothingPlanned({ kind: 'away', day: day(-1), meal: 'lunch' })] })
    const popote = popoteApi(serveur)
    const { user, sheet } = await opens()

    expect(await question(sheet)).toBe('Hier midi, tu n’étais pas là : tu as mangé quoi ?')
    expect(within(sheet).queryByRole('button', { name: texts.catchUp.eaten })).toBeNull()
    await tap(user, sheet, texts.catchUp.sayIt)
    const saying = await screen.findByRole('dialog', { name: todayTexts.other.title })
    expect(saying).toHaveTextContent(plain(texts.catchUp.sayLine('hier midi')))
    // Le mode vocal parle du repas de l'accueil : une saisie visée sur un autre repas n'a pas de micro.
    expect(within(saying).queryByRole('button', { name: todayTexts.talkBar.microphone })).toBeNull()
    await user.type(within(saying).getByRole('textbox', { name: todayTexts.popote.request }), 'Un sandwich{Enter}')
    await waitFor(() => expect(popote.turns).toEqual([{ text: 'Un sandwich', target: { day: day(-1), meal: 'lunch', portion_id: null } }]))
    await user.click(within(saying).getByRole('button', { name: todayTexts.popote.close }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: todayTexts.other.title })).toBeNull())

    await tap(user, sheet, texts.catchUp.nothing)

    await waitFor(() => expect(api.sent).toHaveLength(1))
    expect(api.sent[0]!.body).toMatchObject({ answer: 'nothing', day: day(-1), meal: 'lunch' })
  })

  it('« autre chose » prévu se rappelle ; le jour complet se dit', async () => {
    catchUpApi({
      cards: [card({ kind: 'planned_other', dish: null, portion: null, other_label: 'Resto' })],
      answer: () => HttpResponse.json(answered({ day_complete: true }), { status: 201 }),
    })
    const { user, sheet } = await opens()

    expect(await question(sheet)).toBe('Vendredi soir : tu avais prévu « Resto ». Tu as mangé quoi ?')
    await tap(user, sheet, texts.catchUp.nothing)

    expect(await within(sheet).findByText('Vendredi est complet.')).toBeVisible()
  })

  it('« Autre chose » sur une part prévue : la saisie d’« Aujourd’hui » visée sur ce repas et sa part, jamais un sort de la part choisi d’office ; fermée, les cartes se relisent', async () => {
    const api = catchUpApi({ cards: [card()] })
    const popote = popoteApi(serveur)
    const { user, sheet } = await opens()

    expect(await question(sheet)).toBe('Vendredi soir : tu avais prévu une part de lasagnes : mangée ?')
    await tap(user, sheet, texts.catchUp.otherThing)
    const saying = await screen.findByRole('dialog', { name: todayTexts.other.title })
    await user.type(within(saying).getByRole('textbox', { name: todayTexts.popote.request }), 'Un kebab-frites{Enter}')
    await waitFor(() => expect(popote.turns).toEqual([{ text: 'Un kebab-frites', target: { day: day(-2), meal: 'dinner', portion_id: PART } }]))
    expect(api.sent).toEqual([])
    const reads = api.reads.length
    await user.click(within(saying).getByRole('button', { name: todayTexts.popote.close }))

    await waitFor(() => expect(api.reads.length).toBeGreaterThan(reads))
    expect(await question(sheet)).toBe('Vendredi soir : tu avais prévu une part de lasagnes : mangée ?')
  })

  it('« Rattraper pour Léa » : « Autre chose » ouvre la saisie visée sur son repas et sa part, au nom de Léa', async () => {
    const api = catchUpApi({ cards: [card()] })
    const popote = popoteApi(serveur)
    const user = userEvent.setup()
    mountWeek()
    await waitFor(() => expect(bubbleText()).not.toBe(texts.loading))
    await user.click(await screen.findByRole('button', { name: texts.more }))
    await user.click(await screen.findByRole('button', { name: 'Rattraper pour Léa' }))
    const sheet = await screen.findByRole('dialog', { name: 'Les repas de Léa' })
    expect(await question(sheet)).toBe('Vendredi soir : Léa avait prévu une part de lasagnes : mangée ?')

    await tap(user, sheet, texts.catchUp.otherThing)
    const saying = await screen.findByRole('dialog', { name: todayTexts.other.title })
    expect(saying).toHaveTextContent(plain(texts.catchUp.sayLine('vendredi soir', 'Léa')))
    await user.type(within(saying).getByRole('textbox', { name: todayTexts.popote.request }), 'Une pizza{Enter}')
    await waitFor(() => expect(popote.turns).toEqual([{ text: 'Une pizza', target: { day: day(-2), meal: 'dinner', portion_id: PART, person_id: LEA } }]))
    expect(api.sent).toEqual([])
  })

  it('Popote au repos : « Je le dis » offre les plats du frigo et les habitudes (« Aujourd’hui » § 8) ; le plat se note sur ce repas, sans elle', async () => {
    const api = catchUpApi({ cards: [nothingPlanned({ kind: 'away', day: day(-1), meal: 'lunch' })] })
    const entries = sayApi(serveur)
    const { user, sheet } = await opens()

    expect(await question(sheet)).toBe('Hier midi, tu n’étais pas là : tu as mangé quoi ?')
    await tap(user, sheet, texts.catchUp.sayIt)
    const saying = await screen.findByRole('dialog', { name: todayTexts.popote.resting.title })
    await user.click(await within(saying).findByRole('button', { name: 'Chili' }))
    expect(within(saying).queryByRole('button', { name: 'Mon dessert habituel' })).toBeNull()
    await waitFor(() => expect(saying).toHaveTextContent('Chili : 540 kcal et 31 g de protéines. Je le note pour hier midi ?'))
    expect(entries).toEqual([])
    const reads = api.reads.length
    await user.click(within(saying).getByRole('button', { name: texts.say.note }))

    await waitFor(() => expect(screen.queryByRole('dialog', { name: todayTexts.popote.resting.title })).toBeNull())
    expect(entries).toEqual([
      {
        url: '/api/v1/me/meal-entries',
        key: expect.any(String),
        body: {
          id: expect.any(String),
          day: day(-1),
          meal: 'lunch',
          items: [{ type: 'stock_dish', dish: { recipe_id: CHILI_RECIPE, label: 'Chili con carne', location: 'frigo', state: 'au_frais' } }],
        },
      },
    ])
    expect(estCleIdempotence(entries[0]!.key!)).toBe(true)
    await waitFor(() => expect(api.reads.length).toBeGreaterThan(reads))
  })

  it.each([
    ['estimées', { values_estimated: true }, 'Chili : estimé environ 540 kcal et 31 g de protéines. Je le note pour hier midi ?'],
    ['inconnues', { values_unknown: true, kcal: 0, protein_g: 0 }, 'Chili : je ne connais pas ses valeurs. Je le note pour hier midi ?'],
  ])('Popote au repos, « Je le dis » : un plat aux valeurs %s le dit plutôt que des chiffres sûrs (« Aujourd’hui » § 5.4)', async (_, portion, said) => {
    catchUpApi({ cards: [nothingPlanned({ kind: 'away', day: day(-1), meal: 'lunch' })] })
    sayApi(serveur, { portion })
    const { user, sheet } = await opens()
    await question(sheet)

    await tap(user, sheet, texts.catchUp.sayIt)
    const saying = await screen.findByRole('dialog', { name: todayTexts.popote.resting.title })
    await user.click(await within(saying).findByRole('button', { name: 'Chili' }))

    await waitFor(() => expect(saying).toHaveTextContent(said))
  })

  it.each([
    ['rien de prévu', texts.catchUp.sayIt, nothingPlanned({ day: day(-3), meal: 'lunch' })],
    ['une part prévue', texts.catchUp.otherThing, card({ day: day(-3) })],
  ])('Popote au repos, sans habitude ni plat du frigo cuit avant ce repas (%s) : « %s » ne mènerait qu’à un champ éteint, la carte dit qu’elle se repose', async (_, say, meal) => {
    catchUpApi({ cards: [meal] })
    sayApi(serveur)
    serveur.use(http.get(`${API}/me/habits`, () => HttpResponse.json({ items: [], next_cursor: null })))
    const { sheet } = await opens()
    await question(sheet)

    expect(await within(sheet).findByText(plain(texts.say.resting.strong))).toBeVisible()
    expect(within(sheet).queryByRole('button', { name: say })).toBeNull()
    expect(within(sheet).getByRole('button', { name: texts.catchUp.nothing })).toBeVisible()
    expect(within(sheet).getByRole('button', { name: texts.catchUp.forgot })).toBeVisible()
  })

  it('Popote au repos, sans habitude mais avec un plat du frigo cuit avant ce repas : « Je le dis » reste et le propose', async () => {
    catchUpApi({ cards: [nothingPlanned({ day: day(-1), meal: 'lunch' })] })
    sayApi(serveur)
    serveur.use(http.get(`${API}/me/habits`, () => HttpResponse.json({ items: [], next_cursor: null })))
    const { user, sheet } = await opens()
    await question(sheet)

    await tap(user, sheet, texts.catchUp.sayIt)
    const saying = await screen.findByRole('dialog', { name: todayTexts.popote.resting.title })
    expect(await within(saying).findByRole('button', { name: 'Chili' })).toBeVisible()
  })

  it('Popote au repos, « Rattraper pour Léa » : une habitude se note à ses quantités habituelles, sur le repas de Léa, sans sort choisi pour sa part', async () => {
    const api = catchUpApi({ cards: [card()] })
    const entries = sayApi(serveur)
    const user = userEvent.setup()
    mountWeek()
    await waitFor(() => expect(bubbleText()).not.toBe(texts.loading))
    await user.click(await screen.findByRole('button', { name: texts.more }))
    await user.click(await screen.findByRole('button', { name: 'Rattraper pour Léa' }))
    const sheet = await screen.findByRole('dialog', { name: 'Les repas de Léa' })
    await question(sheet)

    await tap(user, sheet, texts.catchUp.otherThing)
    const saying = await screen.findByRole('dialog', { name: todayTexts.popote.resting.title })
    await user.click(await within(saying).findByRole('button', { name: 'Mon dessert habituel' }))
    await waitFor(() => expect(saying).toHaveTextContent('Mon dessert habituel : 160 kcal et 16 g de protéines. Je le note pour vendredi soir, pour Léa ?'))
    await user.click(within(saying).getByRole('button', { name: texts.say.note }))

    await waitFor(() => expect(entries).toHaveLength(1))
    expect(entries[0]).toEqual({
      url: `/api/v1/members/${LEA}/meal-entries`,
      key: expect.any(String),
      body: { id: expect.any(String), day: day(-2), meal: 'dinner', habit_id: DESSERT_HABIT, items: [{ type: 'food', food_id: FROMAGE_BLANC, quantity: { amount: 2, unit: 'pot' } }] },
    })
    expect(api.sent).toEqual([])
  })

  it('Popote au repos : « Corriger » revient aux raccourcis ; une note à l’issue inconnue se rejoue sous la même clé, une note refusée sous une autre', async () => {
    catchUpApi({ cards: [nothingPlanned({ kind: 'away', day: day(-1), meal: 'lunch' })] })
    const replies = [() => refusal(409, 'requete_en_cours'), () => refusal(409, 'cible_impossible'), () => HttpResponse.json({ entry: null, lines: [], lost_meals: [], patch: {}, release_offer: null, replacement_offers: [] }, { status: 201 })]
    const entries = sayApi(serveur, { entry: () => replies[Math.min(entries.length, replies.length) - 1]!() })
    const { user, sheet } = await opens()
    await question(sheet)
    await tap(user, sheet, texts.catchUp.sayIt)
    const saying = await screen.findByRole('dialog', { name: todayTexts.popote.resting.title })

    await user.click(await within(saying).findByRole('button', { name: 'Chili' }))
    await user.click(await within(saying).findByRole('button', { name: texts.say.correct }))
    await user.click(await within(saying).findByRole('button', { name: 'Mon dessert habituel' }))
    await user.click(await within(saying).findByRole('button', { name: texts.say.note }))

    expect(await within(saying).findByText(texts.write.uncertain)).toBeVisible()
    expect(within(saying).queryByRole('button', { name: texts.say.note })).toBeNull()
    await user.click(within(saying).getByRole('button', { name: texts.write.retry }))
    await waitFor(() => expect(saying).toHaveTextContent(plain(`${texts.say.refused.strong}${texts.say.refused.after}`)))
    await user.click(within(saying).getByRole('button', { name: texts.write.retry }))

    await waitFor(() => expect(screen.queryByRole('dialog', { name: todayTexts.popote.resting.title })).toBeNull())
    expect(entries.map((entry) => entry.body.habit_id)).toEqual([DESSERT_HABIT, DESSERT_HABIT, DESSERT_HABIT])
    expect(entries[1]!.key).toBe(entries[0]!.key)
    expect(entries[2]!.key).not.toBe(entries[1]!.key)
  })

  it('« Rattraper pour Léa » : ses cartes et sa part, sans « Je ne note pas ce jour »', async () => {
    const api = catchUpApi({ cards: [card()] })
    const user = userEvent.setup()
    mountWeek()
    await waitFor(() => expect(bubbleText()).not.toBe(texts.loading))
    await user.click(screen.getByRole('button', { name: texts.more }))
    await user.click(await screen.findByRole('button', { name: 'Rattraper pour Léa' }))
    const sheet = await screen.findByRole('dialog', { name: 'Les repas de Léa' })

    expect(await question(sheet)).toBe('Vendredi soir : Léa avait prévu une part de lasagnes : mangée ?')
    expect(api.reads.at(-1)!.searchParams.get('for_person_id')).toBe(LEA)
    expect(within(sheet).queryByRole('button', { name: texts.catchUp.skipDay })).toBeNull()
    await tap(user, sheet, texts.catchUp.nothing)
    expect(fateGroup(sheet, 'Et la part de lasagnes de Léa\u202f?')).toBeVisible()
    await tap(user, sheet, texts.catchUp.note)

    await waitFor(() => expect(api.sent).toHaveLength(1))
    expect(api.sent[0]!.body).toMatchObject({ person_id: LEA, answer: 'nothing' })
  })

  it('le retour arrière du navigateur ferme « … », puis le rattrapage ouvert depuis « … », et laisse sur la semaine', async () => {
    catchUpApi({ cards: [card()] })
    const user = userEvent.setup()
    const { router } = mountWeek()
    await waitFor(() => expect(bubbleText()).not.toBe(texts.loading))

    await user.click(screen.getByRole('button', { name: texts.more }))
    await screen.findByRole('dialog', { name: texts.more })
    act(() => router.history.back())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(router.state.location.pathname).toBe('/semaine')

    await user.click(screen.getByRole('button', { name: texts.more }))
    await user.click(await screen.findByRole('button', { name: 'Rattraper pour Léa' }))
    await screen.findByRole('dialog', { name: 'Les repas de Léa' })
    act(() => router.history.back())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(router.state.location.pathname).toBe('/semaine')
    expect(router.history.canGoBack()).toBe(false)
  })

  it('seul au foyer, « … » n’offre pas de rattraper pour un autre', async () => {
    catchUpApi({ cards: [], before: week({ household: [SAM] }) })
    const user = userEvent.setup()
    mountWeek()
    await waitFor(() => expect(bubbleText()).not.toBe(texts.loading))
    await user.click(screen.getByRole('button', { name: texts.more }))
    await screen.findByRole('dialog', { name: texts.more })
    expect(screen.queryByRole('button', { name: /^Rattraper pour/ })).toBeNull()
  })

  it('la case a changé depuis la lecture : les cartes se relisent, et Popote le dit', async () => {
    const api = catchUpApi({ cards: [card()], answer: () => refusal(409, 'semaine_changee', { week_patch: weekPatchOf(week()) }) })
    const { user, sheet } = await opens()
    await question(sheet)

    await tap(user, sheet, texts.catchUp.eaten)

    expect(plain((await within(sheet).findByText('Vendredi soir vient de changer.')).parentElement!.textContent)).toBe('Vendredi soir vient de changer. Regarde, et réessaie.')
    expect(api.reads).toHaveLength(2)
  })

  it.each([
    ['Léa l’a noté elle-même : son nom', { people: [LEA], state: 'nothing_eaten' }, 'Léa vient de changer vendredi soir.'],
    ['passé en « Je ne sais plus », qui ne dit pas qui : sans nom', { people: [LEA], state: 'planned', plan: portion('lasagnes'), skipped: true }, 'Vendredi soir vient de changer.'],
  ] as const)('« Rattraper pour Léa », la carte répondue n’est plus à noter (%s) : le repas se dit, sans « réessaie », la carte suivante vient', async (_case, entry, said) => {
    const next = nothingPlanned({ day: day(-1), meal: 'lunch' })
    catchUpApi({
      cards: [() => HttpResponse.json({ meals: [card(), next] }), () => HttpResponse.json({ meals: [next] })],
      answer: () => refusal(409, 'repas_note', { week_patch: weekPatchOf(week()) }),
    })
    const user = userEvent.setup()
    mountWeek()
    await waitFor(() => expect(bubbleText()).not.toBe(texts.loading))
    await user.click(screen.getByRole('button', { name: texts.more }))
    await user.click(await screen.findByRole('button', { name: 'Rattraper pour Léa' }))
    const sheet = await screen.findByRole('dialog', { name: 'Les repas de Léa' })
    await question(sheet)
    // La semaine que rend le refus s'arrête à aujourd'hui : c'est la semaine relue qui montre le repas changé.
    serveur.use(http.get(`${API}/me/week`, () => HttpResponse.json(week({ meals: { [-2]: { dinner: [entry] } } }))))

    await tap(user, sheet, texts.catchUp.nothing)
    await tap(user, sheet, texts.catchUp.note)

    expect(plain((await within(sheet).findByText(said)).parentElement!.textContent)).toBe(said)
    expect(await question(sheet)).toBe('Samedi midi : qu’a mangé Léa ?')
  })

  it('l’issue inconnue : « Pas sûr que ce soit noté. » ; « Réessayer » renvoie la même réponse sous la même clé', async () => {
    let answers = 0
    const api = catchUpApi({
      cards: [card()],
      answer: () => (++answers === 1 ? refusal(409, 'requete_en_cours') : HttpResponse.json(answered(), { status: 201 })),
    })
    const { user, sheet } = await opens()
    await question(sheet)
    await tap(user, sheet, texts.catchUp.eaten)

    expect(await within(sheet).findByText(texts.write.uncertain)).toBeVisible()
    await tap(user, sheet, texts.write.retry)

    expect(await within(sheet).findByText(plain(texts.catchUp.done))).toBeVisible()
    expect(api.sent).toHaveLength(2)
    expect(api.sent[1]).toEqual(api.sent[0])
  })

  it('un double appui n’envoie qu’une réponse', async () => {
    const api = catchUpApi({ cards: [card(), nothingPlanned({ day: day(-1), meal: 'lunch' })] })
    const { user, sheet } = await opens()
    await question(sheet)

    await user.dblClick(within(sheet).getByRole('button', { name: texts.catchUp.forgot }))

    await waitFor(async () => expect(await question(sheet)).toBe('Hier midi : tu as mangé quoi ?'))
    expect(api.sent).toHaveLength(1)
  })

  it('les cartes ne se lisent pas : la feuille le dit, et « Réessayer » les relit', async () => {
    catchUpApi({ cards: [() => HttpResponse.json({}, { status: 500 }), () => HttpResponse.json({ meals: [card()] })] })
    const { user, sheet } = await opens()

    expect(await within(sheet).findByText(texts.catchUp.unread)).toBeVisible()
    await tap(user, sheet, texts.write.retry)

    expect(await question(sheet)).toBe('Vendredi soir : tu avais prévu une part de lasagnes : mangée ?')
  })
})
