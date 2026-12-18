import type { Page, Route } from '@playwright/test'
import { http, HttpResponse } from 'msw'
import type { components } from '../src/api/schema.d.ts'
import {
  API,
  connect,
  fresh,
  household,
  LEA,
  loosely,
  menuItem,
  problem,
  proposal,
  recipeId,
  retained,
  SAM,
  session,
  sessionId,
  titleOf,
  whoSent,
} from './aides/cuisiner.ts'
import { dressingAndStoring } from './aides/dresser-et-ranger.ts'
import {
  bubbleSaying,
  cardSaying,
  deviceSpeech,
  inKitchen,
  kitchenOf,
  OVEN_TIMER,
  secondPhone,
  storingOf,
  timers,
  toStore,
} from './aides/ecrans-cuisiner.ts'
import { COOK, kitchen, plan, STEPS } from './aides/plan-et-cuisine.ts'
import { AVAILABLE_LIMIT } from './aides/popote.ts'
import { expect, expectNoHorizontalScroll, test } from './garde.ts'

// Les scénarios au clic du menu, des courses, du plan et de la cuisine (monde Cuisiner, spec § 20, critères 3, 26, 28, 29, 30, 40, 45,
// 46, 49 et 52), joués contre les fausses API de `aides/`. Ce que tient le serveur (le placard réservé à une session en cuisine, les
// fusions et les durées d'un plan, les places au four, la cuisson à allonger, la version que le recalcul attend, le placard qui ne passe
// pas sous zéro) se rejoue avec ses réponses : l'écran doit les dire telles quelles. Les rappels poussés (41, 53) et la résolution des
// liens (51) n'ont rien à l'écran au-delà de `notifications.spec.ts` et `cuisiner.scenarios-recettes.spec.ts` : l'API les prouve.

type Schemas = components['schemas']
type MenuDemand = Schemas['MenuDemand']
type ShoppingList = Schemas['ShoppingList']
type ShoppingLine = Schemas['ShoppingLine']

test.use({ serviceWorkers: 'block' })

const proposed = (page: Page) => page.getByRole('list', { name: 'Le menu proposé' }).getByRole('listitem')
const summary = (page: Page) => page.getByRole('list', { name: 'Le menu en bref' }).getByRole('listitem')

async function sayToMenu(page: Page, phrase: string) {
  await page.getByRole('button', { name: 'Parle-moi, ou écris' }).click()
  const sheet = page.getByRole('dialog', { name: 'Que veux-tu changer ?' })
  await sheet.getByRole('textbox', { name: 'Ta phrase' }).fill(phrase)
  await sheet.getByRole('button', { name: 'Envoyer' }).click()
}

test('3. « Pas de soupe » : Popote récapitule le filtre, la soupe quitte le menu, le résumé suit ; une phrase incomprise ne change rien', async ({
  page,
}) => {
  const unexpected: string[] = []
  const withSoup = proposal(0, [menuItem(5, 4, { code: 'quick', minutes: 25 }), menuItem(4, 6, { code: 'freezes_well' })])
  const noSoup = {
    ...proposal(0, [menuItem(1, 4, { code: 'protein', grams: 40 }), menuItem(4, 6, { code: 'freezes_well' })]),
    summary: { servings: 10, minutes_two: 95, minutes_job_id: null, estimate_cents: 5400 },
    filters: { exclude_dish_types: ['soup' as const], exclude_foods: [], max_minutes: null, want_appliance: null },
  }
  const demands: MenuDemand[] = []
  await connect(
    page,
    SAM,
    [
      ...household([]).handlers,
      http.post(`${API}/cooking-sessions/:id/menu-proposals`, async ({ request }) => {
        const demand = (await request.json()) as MenuDemand
        demands.push(demand)
        if (demand.phrase === 'Pas de soupe') return fresh({ ...noSoup, understood: noSoup.filters })
        // Une phrase sans filtre, rien de compris : l'écran garde son menu, quoi que l'API propose avec.
        return fresh(withSoup)
      }),
    ],
    unexpected,
  )
  await page.goto('/cuisiner/nouvelle')
  await page.getByRole('button', { name: 'Propose-moi' }).click()
  await expect(proposed(page)).toHaveText([loosely(titleOf(5)), loosely(titleOf(4))])

  await sayToMenu(page, 'Pas de soupe')
  await expect(bubbleSaying(page, 'compris')).toHaveText('Sans soupe : compris.')
  await expect(proposed(page)).toHaveText([loosely(titleOf(1)), loosely(titleOf(4))])
  await expect(summary(page)).toHaveText(['10 parts', loosely('1 h 35'), loosely('≈ 54 €')])

  await sayToMenu(page, 'Bof')
  await expect(bubbleSaying(page, 'pas compris')).toHaveText('Je n’ai pas compris ce que tu veux changer. Dis-le autrement ?')
  await expect(proposed(page)).toHaveText([loosely(titleOf(1)), loosely(titleOf(4))])
  await expect(summary(page)).toHaveText(['10 parts', loosely('1 h 35'), loosely('≈ 54 €')])
  // La phrase part telle quelle, avec le filtre déjà compris : elle ne le défait pas.
  expect(demands.slice(1)).toEqual([
    expect.objectContaining({ mode: 'propose', phrase: 'Pas de soupe', filters: withSoup.filters }),
    expect.objectContaining({ mode: 'propose', phrase: 'Bof', filters: noSoup.filters }),
  ])
  expect(unexpected).toEqual([])
})

/** Une ligne de riz, pour la session de curry (rang 2) : `overrides` dit ce que l'API en a fait. */
const rice = (overrides: Partial<ShoppingLine>): ShoppingLine => ({
  line_key: 'food:riz',
  name: 'Riz',
  state: 'to_buy',
  to_buy: [{ amount: 300, unit: 'g' }],
  needed: [{ amount: 300, unit: 'g' }],
  taken: null,
  at_home: [],
  at_home_unknown: false,
  checked_by: null,
  added_by: null,
  for: { manual: false, recipes: [{ recipe_id: recipeId(2), title: titleOf(2) }] },
  needs: [{ session_id: sessionId(2), amount: 300, unit: 'g' }],
  recurring: false,
  last_price_age_days: null,
  version: 1,
  ...overrides,
})

const listOf = (lines: ShoppingLine[]): ShoppingList => ({
  aisles: [{ aisle: 'dry_savory', lines }],
  at_home: [],
  checked_by: { [SAM.id]: { name: 'Sam' }, [LEA.id]: { name: 'Léa' } },
  added_by: {},
  counts: { done: lines.filter((line) => line.state === 'checked').length, total: lines.length },
  estimate_cents: 300,
  last_aisle_of_other: null,
})

test('26 et 46. le riz du placard réservé à la session en cuisine ; coché par Léa, il le reste ; le besoin monte, la ligne redemande le reste ; « Je repasserai » survit', async ({
  page,
}) => {
  const unexpected: string[] = []
  const api = household([
    session(1, { state: 'cooking', recipes: [retained(4, 6)] }),
    session(2, { state: 'shopping', recipes: [retained(2, 4)] }),
  ])
  let served = listOf([rice({})])
  await connect(page, SAM, [...api.handlers, http.get(`${API}/shopping-list`, () => fresh(served))], unexpected)
  const aisle = page.getByRole('region', { name: 'Épicerie salée', exact: true })
  const row = (name: string) => aisle.getByRole('listitem').filter({ hasText: name })
  const box = page.getByRole('checkbox', { name: 'Riz' })

  // 26 : le placard a 300 g de riz, mais la session en cuisine les prend ; l'API ne les dit pas chez soi.
  await page.goto('/courses')
  await expect(row('Riz')).toHaveText(loosely('Riz', '300 g', titleOf(2)))
  await expect(row('Riz')).not.toContainText('tu en as')
  await expect(page.getByRole('region', { name: /déjà chez toi/ })).toHaveCount(0)

  // 46 : Léa a pris les 300 g ; Sam retire le chili, la ligne cochée reste valable.
  const taken = { state: 'checked' as const, taken: [{ amount: 300, unit: 'g' as const }], checked_by: LEA.id, version: 2 }
  served = listOf([rice(taken)])
  await page.reload()
  await expect(box).toBeChecked()
  await expect(box).toHaveAccessibleDescription(loosely('coché par Léa'))
  await expect(row('Riz')).toContainText('300 g pris')

  // Le curry passe à 500 g : la ligne redemande 200 g, les 300 g pris restant chez soi.
  const partly = { state: 'partly' as const, to_buy: [{ amount: 200, unit: 'g' as const }], at_home: taken.taken, version: 3 }
  served = listOf([rice({ ...taken, ...partly })])
  await page.reload()
  await expect(box).not.toBeChecked()
  await expect(row('Riz')).toHaveText(loosely('Riz', '200 g', titleOf(2), 'tu en as 300 g'))

  // La session finie, la ligne « Je repasserai » reste sur la liste, à reprendre.
  served = listOf([rice({ state: 'to_resume', needs: [], for: { manual: false, recipes: [] }, version: 4 })])
  await page.reload()
  await expect(row('Riz')).toHaveText(loosely('Riz', '300 g', 'à reprendre'))
  expect(unexpected).toEqual([])
})

type PlanStep = Schemas['PlanTimeline']['steps'][number]

const planStep = (stepId: string, recipes: number[], minutes: number, start: number, overrides: Partial<PlanStep> = {}): PlanStep => ({
  step_id: stepId,
  appliance: null,
  cook_ref: 0,
  duration_min: minutes,
  label_code: null,
  nature: 'hands',
  recipe_ids: recipes.map(recipeId),
  start_min: start,
  temperature: null,
  text: null,
  ...overrides,
})

test('28 et 29. le plan rendu par l’API : les oignons des deux recettes émincés une fois, en 10 minutes ; les lasagnes en double, leurs gestes deux fois plus longs, leur cuisson inchangée', async ({
  page,
}) => {
  const unexpected: string[] = []
  const api = household([session(1, { state: 'ready', recipes: [retained(1, 8), retained(2, 4)] })])
  // Les oignons : 8 et 4 minutes l'une après l'autre, 10 ensemble. Les lasagnes doublées : monter 30 → 60 min, surveiller 10 → 14 min
  // (√2), cuire 35 min. Les 2 places au four des lasagnes doublées, l'API les compte : la frise ne les dessine pas.
  const steps = [
    planStep('s-oignons', [1, 2], 10, 0),
    planStep('s-monter', [1], 60, 10),
    planStep('s-cuisson', [1], 35, 70, { cook_ref: null, nature: 'alone', appliance: 'four', temperature: 180 }),
    planStep('s-gratiner', [1], 14, 105, { nature: 'watch', appliance: 'four', temperature: 220 }),
  ]
  const timeline: Schemas['PlanTimeline'] = {
    bottleneck: null,
    bounds: { gap: 0 },
    cooks: [{ ref: 0, person_id: SAM.id, name: null }],
    finish_at: '2026-11-14T12:09:00Z',
    finish_min: 119,
    leave_min: 119,
    phrases: [{ code: 'merged', food: 'oignons', gesture: 'Émincer des oignons', recipe_ids: [recipeId(1), recipeId(2)] }],
    sequential_min: 131,
    steps,
  }
  const current: Schemas['CookingPlan'] = { version: 'plan-fusion', plan: timeline, no_plan_reason: null, exits: [] }
  await connect(
    page,
    SAM,
    [
      ...api.handlers,
      http.post(`${API}/cooking-sessions/${sessionId(1)}/plans`, () => fresh({ plan_version: current.version })),
      http.get(`${API}/cooking-sessions/${sessionId(1)}/plans/current`, () =>
        fresh(current, { headers: { ETag: `"${current.version}"` } }),
      ),
      ...plan(api, sessionId(1)).handlers,
    ],
    unexpected,
  )
  await page.goto(`/cuisiner/session/${sessionId(1)}/plan`)
  await page.getByRole('button', { name: 'Préparer le plan' }).click()

  await expect(page.getByRole('list', { name: 'Ce que le plan a gagné' }).getByRole('listitem')).toHaveText([
    `« Émincer des oignons », une seule fois pour « ${titleOf(1)} » et « ${titleOf(2)} ».`,
  ])
  const bricks = page.getByRole('list', { name: 'Les étapes, dans l’ordre' }).getByRole('button')
  await expect(bricks).toHaveCount(4)
  await expect(bricks.nth(0)).toHaveAccessibleName(loosely(`${titleOf(1)} + ${titleOf(2)}`, 'tes gestes', 'dès le début', 'pendant 10 min'))
  await expect(bricks.nth(1)).toHaveAccessibleName(loosely(titleOf(1), 'tes gestes', 'à 10 min', 'pendant 1 h'))
  await expect(bricks.nth(2)).toHaveAccessibleName(loosely(titleOf(1), 'sans toi', 'avec le four', '180 °C', 'pendant 35 min'))
  await expect(bricks.nth(3)).toHaveAccessibleName(loosely(titleOf(1), 'à surveiller', 'avec le four', 'pendant 14 min'))
  expect(unexpected).toEqual([])
})

test('à 390 px, un invité au prénom de 40 lettres sans espace (la limite du champ) : la phrase de ses gestes passe à la ligne et tient dans sa bulle', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const unexpected: string[] = []
  const guest = 'Bartholomeusvandenbergheschmidtlaurentin'
  const api = household([session(1, { state: 'ready', recipes: [retained(1, 4)] })])
  const timeline: Schemas['PlanTimeline'] = {
    bottleneck: null,
    bounds: { gap: 0 },
    cooks: [
      { ref: 0, person_id: SAM.id, name: null },
      { ref: 1, person_id: null, name: guest },
    ],
    finish_at: '2026-11-14T11:02:00Z',
    finish_min: 52,
    leave_min: 52,
    phrases: [{ code: 'shared_work', cook_refs: [0, 1], minutes: [52, 49] }],
    sequential_min: 101,
    steps: [planStep('s-oignons', [1], 52, 0), planStep('s-monter', [1], 49, 0, { cook_ref: 1 })],
  }
  const current: Schemas['CookingPlan'] = { version: 'plan-invite', plan: timeline, no_plan_reason: null, exits: [] }
  await connect(
    page,
    SAM,
    [
      ...api.handlers,
      http.post(`${API}/cooking-sessions/${sessionId(1)}/plans`, () => fresh({ plan_version: current.version })),
      http.get(`${API}/cooking-sessions/${sessionId(1)}/plans/current`, () =>
        fresh(current, { headers: { ETag: `"${current.version}"` } }),
      ),
      ...plan(api, sessionId(1)).handlers,
    ],
    unexpected,
  )
  await page.goto(`/cuisiner/session/${sessionId(1)}/plan`)
  await page.getByRole('button', { name: 'Préparer le plan' }).click()

  const shares = page.getByRole('list', { name: 'Ce que le plan a gagné' }).getByRole('listitem')
  await expect(shares).toHaveText([`52 min de gestes pour toi, 49 pour ${guest}.`])
  expect(await shares.evaluate((bubble) => bubble.scrollWidth - bubble.clientWidth), 'le prénom déborde de la bulle').toBe(0)
  await expectNoHorizontalScroll(page)
  expect(unexpected).toEqual([])
})

test('30. une cuisson à allonger : Popote le propose au bilan, rien ne part sans réponse ; « Non » ne change rien, « Oui » allonge', async ({
  page,
}) => {
  const unexpected: string[] = []
  const api = toStore()
  const end = dressingAndStoring(api, sessionId(1), {
    proposals: [
      { recipe_id: recipeId(1), step_rank: 4, new_minutes: 40 },
      { recipe_id: recipeId(2), step_rank: 3, new_minutes: 30 },
    ],
  })
  const answers: Schemas['DurationDecisionRequest'][] = []
  await connect(
    page,
    SAM,
    [
      ...api.handlers,
      ...end.handlers,
      http.post(`${API}/cooking-sessions/${sessionId(1)}/duration-proposals`, async ({ request }) => {
        const answer = (await request.json()) as Schemas['DurationDecisionRequest']
        answers.push(answer)
        const minutes = answer.recipe_id === recipeId(1) ? (answer.accept ? 40 : 35) : answer.accept ? 30 : 25
        return fresh({ ...answer, accepted: answer.accept, minutes, outcome: 'applied' } satisfies Schemas['DurationDecision'])
      }),
    ],
    unexpected,
  )
  await page.goto(storingOf(sessionId(1)))
  await page.getByRole('button', { name: 'Tout ranger' }).click()

  const card = page.getByRole('region', { name: 'La session' })
  const lasagna = card.getByRole('group', { name: `${titleOf(1)} : 40 min de cuisson la prochaine fois ?` })
  const curry = card.getByRole('group', { name: `${titleOf(2)} : 30 min de cuisson la prochaine fois ?` })
  await expect(lasagna).toBeVisible()
  await expect(curry).toBeVisible()
  expect(answers).toEqual([])

  await lasagna.getByRole('button', { name: 'Non' }).click()
  await expect(card.getByText(`${titleOf(1)} : d’accord, rien ne change.`)).toBeVisible()
  await curry.getByRole('button', { name: 'Oui' }).click()
  await expect(card.getByText(`${titleOf(2)} : 30 min la prochaine fois, c’est noté.`)).toBeVisible()
  expect(answers).toEqual([
    { recipe_id: recipeId(1), step_rank: 4, accept: false },
    { recipe_id: recipeId(2), step_rank: 3, accept: true },
  ])
  expect(unexpected).toEqual([])
})

async function moreActions(page: Page) {
  await page.getByRole('button', { name: 'Plus d’actions' }).click()
  return page.getByRole('dialog', { name: 'En cuisine' })
}

test('40 et 49. Popote à sa limite du jour, le quota de lecture à zéro : « Fait », les minuteurs et la pause marchent', async ({ page }) => {
  const unexpected: string[] = []
  const api = inKitchen()
  const cooking = kitchen(sessionId(1), { [COOK.sam]: [STEPS.bake, STEPS.onions], [COOK.lea]: [STEPS.assemble] })
  const exhausted = { ...AVAILABLE_LIMIT, available: false, cause: 'day', back_at: '2026-11-15T00:00:00Z', remaining_day_pct: 0 }
  await connect(
    page,
    SAM,
    [
      http.get(`${API}/assistant/limite`, () => fresh(exhausted)),
      ...api.handlers,
      ...cooking.handlers,
      ...plan(api, sessionId(1)).handlers,
    ],
    unexpected,
  )
  await page.goto(kitchenOf(sessionId(1)))

  await page.getByRole('button', { name: 'Fait', exact: true }).click()
  await expect(cardSaying(page, STEPS.onions.text)).toBeVisible()
  await expect(timers(page).filter({ hasText: OVEN_TIMER }).locator('time')).toHaveText(/^3[45]:\d\d$/)
  await (await moreActions(page)).getByRole('button', { name: 'Pause', exact: true }).click()
  await expect(page.getByRole('region', { name: 'La pause' })).toContainText('En pause.')
  expect(cooking.received.map(({ kind, target }) => [kind, target])).toEqual([
    ['done', STEPS.bake.id],
    ['pause', null],
  ])
  expect(unexpected).toEqual([])
})

test('45. un recalcul tourne pendant que Sam et Léa touchent « Fait » ensemble : chacun s’écrit, l’un après l’autre ; la carte de Sam vient du plan courant, et son second appui ne renvoie rien', async ({
  page,
  browser,
}, info) => {
  const unexpected: string[] = []
  const api = inKitchen()
  const cooking = kitchen(sessionId(1), { [COOK.sam]: [STEPS.onions, STEPS.spices], [COOK.lea]: [STEPS.assemble, STEPS.parmesan] })
  const lea = await secondPhone(browser, info)
  await connect(page, SAM, [...api.handlers, ...cooking.handlers], unexpected)
  await connect(lea.page, LEA, [...api.handlers, ...cooking.handlers], unexpected)
  await page.goto(kitchenOf(sessionId(1)))
  await lea.page.goto(kitchenOf(sessionId(1)))
  await expect(cardSaying(page, STEPS.onions.text)).toBeVisible()
  await expect(cardSaying(lea.page, STEPS.assemble.text)).toBeVisible()

  // L'API est prise par le recalcul : les « Fait » attendent leur tour, et le plan qu'il rend donne à Sam le parmesan avant les épices.
  const { promise: recomputed, resolve: recompute } = Promise.withResolvers<void>()
  let sent = 0
  const holdGestures = async (route: Route) => {
    if (route.request().method() === 'POST') sent += 1
    await recomputed
    await route.fallback()
  }
  await page.route('**/gestures', holdGestures)
  await lea.page.route('**/gestures', holdGestures)
  await Promise.all([
    page.getByRole('button', { name: 'Fait', exact: true }).click(),
    lea.page.getByRole('button', { name: 'Fait', exact: true }).click(),
  ])
  await expect.poll(() => sent).toBe(2)
  // Le « Fait » de Sam dure jusqu'à l'écran relu : un second appui sur le bouton retenu ne vise pas la carte qui vient d'être faite.
  const samDone = page.getByRole('button', { name: 'Fait', exact: true })
  await expect(samDone).toHaveAttribute('aria-disabled', 'true')
  await samDone.dispatchEvent('click')
  cooking.replan({ [COOK.sam]: [STEPS.onions, STEPS.parmesan, STEPS.spices], [COOK.lea]: [STEPS.assemble] })
  recompute()

  await expect(cardSaying(page, STEPS.parmesan.text)).toBeVisible()
  await expect(lea.page.getByRole('status').filter({ hasText: 'Rien pour toi' })).toHaveText('Rien pour toi pour l’instant.')
  // Les gestes partent dans l'ordre de la file : le « Fait » suivant de Sam passe après tout second appui qui y serait resté.
  await page.getByRole('button', { name: 'Fait', exact: true }).click()
  await expect(cardSaying(page, STEPS.spices.text)).toBeVisible()
  const targets = cooking.received.map(({ kind, target }) => [kind, target])
  expect(targets.filter(([, target]) => target !== STEPS.assemble.id)).toEqual([
    ['done', STEPS.onions.id],
    ['done', STEPS.parmesan.id],
  ])
  expect(targets).toContainEqual(['done', STEPS.assemble.id])
  await lea.context.close()
  expect(lea.problems).toEqual([])
  expect(unexpected).toEqual([])
})

test('52. deux téléphones en mains libres dans la même pièce : Léa écoute, Sam lit « Léa écoute déjà sur son téléphone. » et garde « Maintenir pour parler »', async ({
  page,
  browser,
  isMobile,
  problemes,
}, info) => {
  test.skip(isMobile, 'L’écoute continue n’existe que sur un ordinateur (`canListenHandsFree`).')
  const unexpected: string[] = []
  const api = inKitchen()
  const cooking = kitchen(sessionId(1), { [COOK.sam]: [STEPS.onions], [COOK.lea]: [STEPS.assemble] })
  // Le bail de l'écoute : le premier qui le prend le garde, et le reprend ; un autre lit qui le tient.
  let listener: string | null = null
  const handsFree = [
    http.get(`${API}/me/preferences`, () => fresh({ person: { speak_replies: false }, device: { hands_free: true } })),
    http.post(`${API}/cooking-sessions/${sessionId(1)}/hands-free`, ({ request }) => {
      const asking = whoSent(request).id
      const outcome = listener === asking ? 'renewed' : 'taken'
      listener ??= asking
      if (listener !== asking) return problem(409, 'mains_libres_prises', { listener: { person_id: listener, mine: false } })
      return fresh({ expires_at: new Date(Date.now() + 60_000).toISOString(), outcome } satisfies Schemas['HandsFreeTaken'])
    }),
    http.delete(`${API}/cooking-sessions/${sessionId(1)}/hands-free`, () => new HttpResponse(null, { status: 204 })),
  ]
  const lea = await secondPhone(browser, info)
  await deviceSpeech(page)
  await deviceSpeech(lea.page)
  await connect(lea.page, LEA, [...handsFree, ...api.handlers, ...cooking.handlers], unexpected)
  await connect(page, SAM, [...handsFree, ...api.handlers, ...cooking.handlers], unexpected)

  await lea.page.goto(kitchenOf(sessionId(1)))
  await expect(lea.page.getByRole('img', { name: 'Micro ouvert' })).toBeVisible()
  await page.goto(kitchenOf(sessionId(1)))
  await expect(bubbleSaying(page, 'écoute déjà')).toHaveText('Léa écoute déjà sur son téléphone.')
  await expect(page.getByRole('button', { name: 'Maintenir pour parler' })).toBeVisible()
  await expect(page.getByRole('img', { name: 'Micro ouvert' })).toHaveCount(0)
  await lea.context.close()
  expect(lea.problems).toEqual([])
  expect(unexpected).toEqual([])
  // Le navigateur journalise lui-même le `409 mains_libres_prises` : c'est le seul message admis.
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 409/)])
})
