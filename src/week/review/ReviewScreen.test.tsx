import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Day } from '../../api/ressources/day'
import type { MyGoals } from '../../api/ressources/goals'
import type { Review, ReviewedDay, ReviewPhrase } from '../../api/ressources/review'
import { etats } from '../../textes/etats'
import { today as todayTexts } from '../../textes/today'
import { week as texts } from '../../textes/week'
import { verifieAxe } from '../../test/axe'
import { refusal } from '../../test/meals'
import { API, ME, mountWeek, plain } from '../../test/week-screen'
import { day, LEA, SAM, week } from '../../test/week'

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => serveur.use(http.get(`${API}/me`, () => HttpResponse.json(ME))))
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const GOAL = { energy_kcal: 2400, protein_g: 160 }

function reviewed(offset: number, overrides: Partial<ReviewedDay> = {}): ReviewedDay {
  return { day: day(offset), complete: true, marked: false, energy_kcal: 2300, protein_g: 162, goal: GOAL, in_goals: true, ...overrides }
}

/**
 * Les 7 jours de Sam jusqu'à hier (samedi 14) : lundi hors de ses objectifs pour 153 g sur 160 (un seul seuil, cas 34), mardi complet à
 * 60 kcal (« rien », « rien » et un yaourt : il compte tel quel, cas 9), vendredi pas fini.
 */
const SEVEN_DAYS: ReviewedDay[] = [
  reviewed(-7),
  reviewed(-6, { protein_g: 153, in_goals: false }),
  reviewed(-5, { energy_kcal: 60, protein_g: 4, in_goals: false }),
  reviewed(-4),
  reviewed(-3),
  reviewed(-2, { complete: false, energy_kcal: 900, protein_g: 40, in_goals: null }),
  reviewed(-1, { energy_kcal: 1850, protein_g: 96, in_goals: false }),
]

function reviewRead(overrides: Partial<Review> = {}): Review {
  return {
    person_id: SAM,
    period: 'last_7_days',
    days: SEVEN_DAYS,
    complete_days: 6,
    averages: { energy_kcal: 2280, protein_g: 152, goal: GOAL, variable_goal: false },
    in_goals: { days: 3, out_of: 6 },
    streak: { days: 12, counts_today: true },
    discarded: 1,
    phrase: 'protein_below',
    server_now: '2026-11-15T19:00:00Z',
    ...overrides,
  }
}

const NO_GOAL_DAYS = SEVEN_DAYS.map((one) => ({ ...one, goal: null, in_goals: null }))
const NO_GOAL_REVIEW = { days: NO_GOAL_DAYS, averages: { energy_kcal: 2280, protein_g: 152, goal: null, variable_goal: false }, in_goals: { days: 0, out_of: 0 } }

const BOUNDS = { energy_kcal: { min: 1000, max: 4000, step: 50 }, protein_g: { min: 40, max: 250, step: 5 } }
const NO_GOALS: MyGoals = { bounds: BOUNDS, current: null, pending: null, latest: null, per_meal: null, first_time: true, effective_from_next: day(0), version: 'v1' }

/** Mes objectifs tels que l'API les rend aujourd'hui (dimanche 15). */
const myGoalsApi = (goals: MyGoals) => serveur.use(http.get(`${API}/me/goals`, () => HttpResponse.json(goals)))

/** Le bilan simulé : une réponse par personne et par période (`<personne>:<période>`) ; chaque lecture est gardée. */
function reviewApi(replies: Record<string, Review | (() => Response)> = { [`${SAM}:last_7_days`]: reviewRead() }) {
  const reads: URL[] = []
  serveur.use(
    http.get(`${API}/me/week`, () => HttpResponse.json(week())),
    http.get(`${API}/me/review`, ({ request }) => {
      const url = new URL(request.url)
      reads.push(url)
      const reply = replies[`${url.searchParams.get('person_id')}:${url.searchParams.get('period')}`]
      if (reply === undefined) return refusal(404, 'introuvable')
      return typeof reply === 'function' ? reply() : HttpResponse.json(reply)
    }),
  )
  return { reads }
}

async function opens({ staleTime }: { staleTime?: number } = {}) {
  const user = userEvent.setup()
  mountWeek({ at: '/semaine/bilan', staleTime })
  await screen.findByRole('heading', { level: 1, name: texts.review.title })
  await screen.findByRole('table')
  return { user }
}

const columns = () => screen.queryAllByRole('link').filter((link) => link.getAttribute('href')?.startsWith('/semaine/jour/'))
const rows = () =>
  within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell').map((cell) => plain(cell.textContent)))
const phraseOf = (strong: string) => plain(screen.getByText(plain(strong)).parentElement!.textContent)

describe('La semaine en chiffres (§ 7)', () => {
  it('se lit : sept colonnes jusqu’à hier, les deux chiffres, les jours dans les objectifs, la série, ce qu’on a jeté, la phrase', async () => {
    const api = reviewApi()
    await opens()

    expect(api.reads[0]!.searchParams.get('period')).toBe('last_7_days')
    expect(api.reads[0]!.searchParams.get('person_id')).toBe(SAM)
    expect(screen.getByRole('button', { name: texts.review.periods.last_7_days })).toHaveAttribute('aria-pressed', 'true')
    expect(columns()).toEqual(
      ['dimanche 8', 'lundi 9', 'mardi 10', 'mercredi 11', 'jeudi 12', 'vendredi 13', 'samedi 14'].map((name) =>
        screen.getByRole('link', { name: `${name} novembre` }),
      ),
    )
    expect(screen.getByText((_, element) => element?.tagName === 'P' && plain(element.textContent) === 'Énergie : 2 280 par jour, objectif 2 400')).toBeVisible()
    expect(screen.getByText((_, element) => element?.tagName === 'P' && plain(element.textContent) === 'Protéines : 152 g par jour, objectif 160 g')).toBeVisible()
    expect(screen.getByText('3 jours dans tes objectifs sur 6 jours complets.')).toBeVisible()
    expect(screen.getByText('12 jours de suite')).toBeVisible()
    expect(screen.getByText('1 part jetée cette semaine.')).toBeVisible()
    expect(phraseOf(texts.review.phrases.protein_below.strong)).toBe('Les protéines, il manque un petit quelque chose.')
    expect(screen.queryByRole('link', { name: todayTexts.journey.setGoals })).toBeNull()
    expect(await verifieAxe(document.body)).toEqual([])
  })

  it('toucher une colonne ouvre le jour', async () => {
    reviewApi()
    await opens()

    expect(screen.getByRole('link', { name: 'samedi 14 novembre' })).toHaveAttribute('href', `/semaine/jour/${day(-1)}?person=${SAM}`)
  })

  it('toucher une colonne du bilan de Léa ouvre son jour, pas le mien', async () => {
    reviewApi({ [`${SAM}:last_7_days`]: reviewRead(), [`${LEA}:last_7_days`]: reviewRead({ person_id: LEA }) })
    const { user } = await opens()

    await user.click(screen.getByRole('button', { name: 'Léa' }))

    await screen.findByRole('heading', { level: 1, name: texts.review.titleFor('Léa') })
    expect(await screen.findByRole('link', { name: 'samedi 14 novembre' })).toHaveAttribute('href', `/semaine/jour/${day(-1)}?person=${LEA}`)
  })

  it('au début de janvier, les jours de décembre disent leur année ; ceux de janvier la taisent', async () => {
    const days = [reviewed(-7, { day: '2026-12-31' }), reviewed(-6, { day: '2027-01-01' })]
    reviewApi({ [`${SAM}:last_7_days`]: reviewRead({ days, server_now: '2027-01-02T09:00:00Z' }) })
    await opens()

    expect(columns().map((link) => link.textContent)).toEqual([expect.stringContaining('jeudi 31 décembre 2026'), expect.stringContaining('vendredi 1er janvier')])
    expect(rows().map((row) => row[0])).toEqual(['jeudi 31 décembre 2026', 'vendredi 1er janvier'])
  })

  it('un jour incomplet porte « ? », un jour marqué « je ne note pas » : la couleur n’est jamais le seul signe', async () => {
    const days = SEVEN_DAYS.map((one, index) => (index === 0 ? { ...one, complete: false, marked: true, in_goals: null } : one))
    reviewApi({ [`${SAM}:last_7_days`]: reviewRead({ days }) })
    await opens()

    expect(within(screen.getByRole('link', { name: 'vendredi 13 novembre' })).getByText(texts.review.unknown)).toBeInTheDocument()
    const marked = screen.getByRole('link', { name: 'dimanche 8 novembre' })
    expect(within(marked).getByText(texts.review.unknown)).toBeInTheDocument()
    expect(within(marked).getByText(texts.review.marked)).toBeInTheDocument()
    expect(within(screen.getByRole('link', { name: 'samedi 14 novembre' })).queryByText(texts.review.unknown)).toBeNull()
    expect(rows()[0]).toEqual(['dimanche 8 novembre', '2 300 kcal', '162 g', 'incomplet, je ne note pas'])
  })

  it('le tableau dit chaque jour à un lecteur d’écran : un seul seuil suffit, et un jour complet compte tel quel, même petit', async () => {
    reviewApi()
    await opens()

    expect(screen.getByRole('table', { name: texts.review.table.caption('last_7_days') })).toBeInTheDocument()
    expect(rows()).toEqual([
      ['dimanche 8 novembre', '2 300 kcal', '162 g', 'complet, dans tes objectifs'],
      ['lundi 9 novembre', '2 300 kcal', '153 g', 'complet, hors de tes objectifs'],
      ['mardi 10 novembre', '60 kcal', '4 g', 'complet, hors de tes objectifs'],
      ['mercredi 11 novembre', '2 300 kcal', '162 g', 'complet, dans tes objectifs'],
      ['jeudi 12 novembre', '2 300 kcal', '162 g', 'complet, dans tes objectifs'],
      ['vendredi 13 novembre', '900 kcal', '40 g', 'incomplet'],
      ['samedi 14 novembre', '1 850 kcal', '96 g', 'complet, hors de tes objectifs'],
    ])
  })

  it.each<[ReviewPhrase, string]>([
    ['no_complete_day', 'Rien à mesurer encore. Note tes repas, et je te montre ta semaine.'],
    ['few_complete_days', 'Peu de jours complets : note tes midis, je verrai mieux.'],
    ['energy_above', 'Un peu au-dessus en énergie, rien de grave.'],
    ['protein_below', 'Les protéines, il manque un petit quelque chose.'],
    ['great_week', 'Belle semaine !'],
  ])('Popote dit la phrase de la table du § 7 : %s', async (phrase, said) => {
    reviewApi({ [`${SAM}:last_7_days`]: reviewRead({ phrase }) })
    await opens()

    expect(phraseOf(texts.review.phrases[phrase].strong)).toBe(said)
  })

  it('une phrase hors de la liste fermée n’est pas dite, le reste se lit', async () => {
    reviewApi({ [`${SAM}:last_7_days`]: reviewRead({ phrase: 'bravo_champion' as ReviewPhrase }) })
    await opens()

    for (const phrase of Object.values(texts.review.phrases)) expect(screen.queryByText(plain(phrase.strong))).toBeNull()
    expect(screen.queryByText(/bravo_champion/)).toBeNull()
    expect(screen.getByText('12 jours de suite')).toBeVisible()
  })

  it('aucun jour complet : ni moyennes, ni « sur N », ni série, ni part jetée ; sept « ? »', async () => {
    reviewApi({
      [`${SAM}:last_7_days`]: reviewRead({
        days: SEVEN_DAYS.map((one) => ({ ...one, complete: false, in_goals: null })),
        complete_days: 0,
        averages: { energy_kcal: null, protein_g: null, goal: null, variable_goal: false },
        in_goals: { days: 0, out_of: 0 },
        streak: { days: 0, counts_today: false },
        discarded: 0,
        phrase: 'no_complete_day',
      }),
    })
    await opens()

    expect(screen.getByText(plain(texts.review.phrases.no_complete_day.strong))).toBeVisible()
    expect(screen.queryByText(/^Énergie :/)).toBeNull()
    expect(screen.queryByText(/objectifs sur/)).toBeNull()
    expect(screen.queryByText(/de suite/)).toBeNull()
    expect(screen.queryByText(/jetée/)).toBeNull()
    expect(screen.getAllByText(texts.review.unknown)).toHaveLength(7)
    expect(screen.queryByRole('link', { name: todayTexts.journey.setGoals })).toBeNull()
  })

  it('« objectif variable » quand l’objectif a changé dans la période ; un jour sans objectif ce jour-là sort du « sur N » et se dit « complet, sans objectif »', async () => {
    const days = SEVEN_DAYS.map((one, index) => (index < 2 ? { ...one, goal: null, in_goals: null } : one))
    reviewApi({
      [`${SAM}:last_7_days`]: reviewRead({ days, in_goals: { days: 1, out_of: 4 }, averages: { energy_kcal: 2280, protein_g: 152, goal: null, variable_goal: true } }),
    })
    await opens()

    expect(screen.getByText((_, element) => element?.tagName === 'P' && plain(element.textContent) === 'Énergie : 2 280 par jour, objectif variable')).toBeVisible()
    expect(screen.getByText((_, element) => element?.tagName === 'P' && plain(element.textContent) === 'Protéines : 152 g par jour, objectif variable')).toBeVisible()
    expect(screen.getByText('1 jour dans tes objectifs sur 4 jours complets.')).toBeVisible()
    expect(rows()[0]).toEqual(['dimanche 8 novembre', '2 300 kcal', '162 g', 'complet, sans objectif'])
    expect(screen.queryByRole('link', { name: todayTexts.journey.setGoals })).toBeNull()
  })

  it('sans objectifs : les moyennes se lisent seules, et « Régler » mène au réglage', async () => {
    reviewApi({ [`${SAM}:last_7_days`]: reviewRead({ ...NO_GOAL_REVIEW, phrase: 'great_week' }) })
    myGoalsApi(NO_GOALS)
    await opens()

    expect(screen.getByText((_, element) => element?.tagName === 'P' && plain(element.textContent) === 'Énergie : 2 280 par jour')).toBeVisible()
    expect(screen.getByText((_, element) => element?.tagName === 'P' && plain(element.textContent) === 'Protéines : 152 g par jour')).toBeVisible()
    expect(screen.queryByText(/objectifs sur/)).toBeNull()
    expect(await screen.findByRole('link', { name: todayTexts.journey.setGoals })).toHaveAttribute('href', '/reglages/objectifs')
  })

  it.each([
    ['réglés aujourd’hui, ils valent depuis ce matin', { current: { ...GOAL, effective_from: day(0) }, pending: null }, 'Tes objectifs comptent à partir de dimanche 15.'],
    ['réglés pour demain', { current: null, pending: { ...GOAL, effective_from: day(1) } }, 'Tes objectifs comptent à partir de lundi 16.'],
  ])('sans objectifs dans la période, mais %s : le bilan dit quand ils comptent, sans m’inviter à les régler', async (_case, goals, said) => {
    reviewApi({ [`${SAM}:last_7_days`]: reviewRead(NO_GOAL_REVIEW) })
    myGoalsApi({ ...NO_GOALS, ...goals, latest: goals.current ?? goals.pending, first_time: false })
    await opens()

    expect(await screen.findByText(said)).toBeVisible()
    expect(screen.queryByRole('link', { name: todayTexts.journey.setGoals })).toBeNull()
  })

  it('le bilan de Léa : le sien, dans ses objectifs', async () => {
    const api = reviewApi({ [`${SAM}:last_7_days`]: reviewRead(), [`${LEA}:last_7_days`]: reviewRead({ person_id: LEA, in_goals: { days: 5, out_of: 6 } }) })
    const { user } = await opens()

    await user.click(screen.getByRole('button', { name: 'Léa' }))

    expect(await screen.findByRole('heading', { level: 1, name: texts.review.titleFor('Léa') })).toBeVisible()
    expect(await screen.findByText('5 jours dans ses objectifs sur 6 jours complets.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Léa' })).toHaveAttribute('aria-pressed', 'true')
    expect(api.reads.at(-1)!.searchParams.get('person_id')).toBe(LEA)
    expect(rows()[0]).toEqual(['dimanche 8 novembre', '2 300 kcal', '162 g', 'complet, dans ses objectifs'])
  })

  it.each<[ReviewPhrase, string]>([
    ['no_complete_day', 'Rien à mesurer encore. Note les repas de Léa, et je te montre sa semaine.'],
    ['few_complete_days', 'Peu de jours complets : note les midis de Léa, je verrai mieux.'],
    ['great_week', 'Belle semaine !'],
  ])('le bilan de Léa : la phrase parle d’elle à celui qui lit (%s)', async (phrase, said) => {
    reviewApi({ [`${SAM}:last_7_days`]: reviewRead(), [`${LEA}:last_7_days`]: reviewRead({ person_id: LEA, phrase }) })
    const { user } = await opens()

    await user.click(screen.getByRole('button', { name: 'Léa' }))

    await screen.findByRole('heading', { level: 1, name: texts.review.titleFor('Léa') })
    expect(phraseOf((await screen.findByText(plain(texts.review.phrases[phrase].strong))).textContent!)).toBe(said)
  })

  it('Léa sans objectifs ces jours-là : la phrase parle de la période, qu’elle en ait réglé depuis ou non ; ils ne se règlent pas d’ici', async () => {
    reviewApi({
      [`${SAM}:last_7_days`]: reviewRead(),
      [`${LEA}:last_7_days`]: reviewRead({ ...NO_GOAL_REVIEW, person_id: LEA, averages: { energy_kcal: 1700, protein_g: 80, goal: null, variable_goal: false } }),
    })
    const { user } = await opens()

    await user.click(screen.getByRole('button', { name: 'Léa' }))

    expect(await screen.findByText('Léa n’avait pas d’objectifs ces jours-là.')).toBeVisible()
    expect(screen.getByText((_, element) => element?.tagName === 'P' && plain(element.textContent) === 'Énergie : 1 700 par jour')).toBeVisible()
    expect(screen.queryByRole('link', { name: todayTexts.journey.setGoals })).toBeNull()
  })

  it('« 4 semaines » : les 28 jours jusqu’à hier, en quatre lignes de sept points légendés', async () => {
    const days = Array.from({ length: 28 }, (_, index) => reviewed(index - 28, index % 7 === 3 ? { complete: false, in_goals: null } : {}))
    const api = reviewApi({
      [`${SAM}:last_7_days`]: reviewRead(),
      [`${SAM}:last_28_days`]: reviewRead({ period: 'last_28_days', days, discarded: 3, averages: { energy_kcal: 2310, protein_g: 158, goal: GOAL, variable_goal: false } }),
    })
    const { user } = await opens()

    await user.click(screen.getByRole('button', { name: texts.review.periods.last_28_days }))

    expect(await screen.findByRole('table', { name: texts.review.table.caption('last_28_days') })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: texts.review.periods.last_28_days })).toHaveAttribute('aria-pressed', 'true')
    expect(api.reads.at(-1)!.searchParams.get('period')).toBe('last_28_days')
    expect(screen.getByText((_, element) => element?.tagName === 'P' && plain(element.textContent) === 'Énergie : 2 310 par jour, objectif 2 400')).toBeVisible()
    expect(rows()).toHaveLength(28)
    expect(rows()[0]![0]).toBe('dimanche 18 octobre')
    expect(rows()[27]![0]).toBe('samedi 14 novembre')
    expect(screen.getByText('3 parts jetées ces 4 semaines.')).toBeVisible()
    expect(columns()).toEqual([])
    const legend = screen.getByRole('list', { name: texts.review.legend })
    expect(within(legend).getAllByRole('listitem').map((item) => plain(item.textContent))).toEqual([
      '✓ complet, dans tes objectifs',
      '• complet, hors de tes objectifs',
      '? incomplet',
    ])
    // Les quatre mercredis pas finis ; la légende dit son « ? » dans la même phrase que son état.
    expect(screen.getAllByText(texts.review.unknown)).toHaveLength(4)
    // Le « ? » d'un point pas fini se lit sur le papier : sur les rayures grises, il tombait à 2,4:1.
    const unknownDots = [...document.querySelectorAll('ol[aria-hidden="true"] > li')].filter((dot) => dot.textContent === texts.review.signs.incomplete)
    expect(unknownDots).toHaveLength(4)
    for (const dot of unknownDots) expect(dot.firstElementChild).toHaveClass('bg-papier')
    expect(await verifieAxe(document.body)).toEqual([])
  })

  it('ne plus noter un jour depuis son détail : le bilan, lu il y a moins de 30 s, se relit', async () => {
    let reviewReads = 0
    const skipped = SEVEN_DAYS.map((one, index) => (index === 6 ? { ...one, complete: false, marked: true, in_goals: null } : one))
    reviewApi({ [`${SAM}:last_7_days`]: () => HttpResponse.json(++reviewReads === 1 ? reviewRead() : reviewRead({ days: skipped })) })
    const slot: Day['blocks']['lunch']['meal'] = { person_id: SAM, version: 1, state: 'nothing_planned', needs_noting: false, plan: null, set_by: null, skipped: false }
    const yesterday: Day = {
      person_id: SAM,
      day: day(-1),
      future: false,
      editable: true,
      complete: false,
      marked: false,
      gauges: null,
      blocks: { lunch: { meal: slot, lines: [], nothing_entry: null }, dinner: { meal: slot, lines: [], nothing_entry: null }, rest: { lines: [] } },
      server_now: '2026-11-15T19:00:00Z',
    }
    let marks = 0
    serveur.use(
      http.get(`${API}/days/:day`, () => HttpResponse.json(yesterday)),
      http.put(`${API}/me/day-marks/:day`, () => {
        marks += 1
        return HttpResponse.json({ outcome: 'done', day: day(-1), marked: true, week_patch: null })
      }),
      http.get(`${API}/me/catch-up`, () => HttpResponse.json({ meals: [] })),
    )
    const { user } = await opens({ staleTime: 30_000 })

    await user.click(screen.getByRole('link', { name: 'samedi 14 novembre' }))
    await user.click(await screen.findByRole('button', { name: texts.catchUp.skipDay }))
    await waitFor(() => expect(marks).toBe(1))
    await user.click(screen.getByRole('link', { name: texts.backToWeek }))
    await user.click(await screen.findByRole('link', { name: texts.review.link }))

    expect(await within(await screen.findByRole('link', { name: 'samedi 14 novembre' })).findByText(texts.review.marked)).toBeInTheDocument()
    expect(reviewReads).toBe(2)
  })

  it('la lecture échoue : la frontière de la route le dit', async () => {
    reviewApi({ [`${SAM}:last_7_days`]: () => refusal(500, 'erreur_interne') })
    mountWeek({ at: '/semaine/bilan' })

    expect(await screen.findByRole('alert')).toHaveTextContent(etats.erreurTitre)
  })

  it('la semaine mène au bilan', async () => {
    reviewApi()
    mountWeek()

    expect(await screen.findByRole('link', { name: texts.review.link })).toHaveAttribute('href', '/semaine/bilan')
  })
})
