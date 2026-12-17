import AxeBuilder from '@axe-core/playwright'
import type { Locator, Page } from '@playwright/test'
import { popoteColumn, QUIET_POPOTE } from './aides/popote.ts'
import { capture, expect, expectNoHorizontalScroll, test } from './garde.ts'

// Sur PC (spec du monde Cuisiner, § 15) : à partir de 900 px, le menu à gauche et les recettes en grille au centre (le menu
// proposé, sans grille, garde sa colonne) ; le menu à gauche et la frise en grand au centre ; la cuisine sur toute la largeur, une colonne par cuisinier, les minuteurs à droite ;
// le rangement garde sa colonne unique, centrée. Popote ouverte à droite, sauf en cuisine et sur le menu proposé (« Le dire » passe par
// sa barre), où elle reste la barre.

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const PROBLEME = 'application/problem+json'
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Sam et Léa' } }
const FOYER = {
  id: 'f1',
  name: 'Sam et Léa',
  seats: 2,
  members: [
    { id: 'p1', first_name: 'Sam', role: 'owner', is_me: true },
    { id: 'p2', first_name: 'Léa', role: 'member', is_me: false },
  ],
}
const ID = '00000000-0000-4000-8000-00000000c001'
const CURRY = '00000000-0000-4000-8000-0000000c0001'
const LASAGNES = '00000000-0000-4000-8000-0000000c0002'
const RECETTES = [
  { recipe_id: CURRY, title: 'Curry', image_id: null, servings: 4, recipe_servings: 4 },
  { recipe_id: LASAGNES, title: 'Lasagnes', image_id: null, servings: 6, recipe_servings: 4 },
]
const session = (state: string) => ({
  id: ID,
  state,
  recipes: RECETTES,
  target_servings: 10,
  retained_servings: 10,
  day: null,
  created_on: '2026-11-13',
  version: 3,
})
const bulle = (state: string) => ({
  session: {
    id: ID,
    state,
    recipes: RECETTES.map(({ recipe_id, image_id }) => ({ recipe_id, image_id })),
    target_servings: 10,
    retained_servings: 10,
    day: null,
    created_on: '2026-11-13',
    current_step: null,
    ask_still_current: false,
  },
  sessions: [],
})

const TITRES = ['Gratin de chou-fleur', 'Salade de lentilles', 'Soupe de potiron', 'Tajine de légumes', 'Chili sin carne', 'Pâtes au pesto', 'Quiche', 'Risotto']
const recette = (rang: number) => ({
  id: `00000000-0000-4000-8000-${String(rang + 1).padStart(12, '0')}`,
  title: TITRES[rang],
  image_id: null,
  active_min: 20,
  kcal: 480,
  protein_g: 30,
  freezable: null,
  missing_count: 0,
  provenance: 'catalogue',
})

const PROPOSITION = {
  menu_hash: '0'.repeat(64),
  rank: 0,
  menu: RECETTES.map(({ recipe_id, title, servings }) => ({ recipe_id, title, image_id: null, servings, reason: { code: 'liked' } })),
  summary: { servings: 10, minutes_two: 110, minutes_job_id: null, estimate_cents: 6200 },
  reduced_to: null,
  all_freeze: false,
  allergy_notice: null,
}

const EQUIPAGE = {
  version: 3,
  source: 'session',
  cooks: [
    { person_id: 'p1', name: null },
    { person_id: 'p2', name: null },
  ],
  appliances: [
    { code: 'four', places: 2, available: true },
    { code: 'plaques', places: 4, available: true },
  ],
}
const etape = (step_id: string, cook_ref: number | null, start_min: number, duration_min: number, recipe: string, appliance: string | null = null) => ({
  step_id,
  appliance,
  cook_ref,
  duration_min,
  label_code: null,
  nature: cook_ref === null ? 'alone' : 'hands',
  recipe_ids: [recipe],
  start_min,
  temperature: null,
  text: null,
})
const PLAN = {
  version: 'plan-1',
  no_plan_reason: null,
  exits: [],
  plan: {
    bottleneck: null,
    bounds: { gap: 0 },
    cooks: [
      { ref: 0, person_id: 'p1', name: null },
      { ref: 1, person_id: 'p2', name: null },
    ],
    finish_at: '2026-11-14T11:20:00Z',
    finish_min: 90,
    leave_min: 80,
    phrases: [],
    sequential_min: 150,
    steps: [
      etape(`${CURRY}:1`, 0, 0, 20, CURRY),
      etape(`${LASAGNES}:1`, 1, 0, 30, LASAGNES),
      etape(`${CURRY}:2`, 0, 20, 25, CURRY, 'plaques'),
      etape(`${LASAGNES}:2`, null, 30, 45, LASAGNES, 'four'),
      etape(`${CURRY}:3`, 1, 45, 20, CURRY),
    ],
  },
}

/** La cuisine de Sam : sa carte, Léa au riz, deux minuteurs qui tournent. */
const cuisine = () => {
  const now = Date.now()
  return {
    session_state: 'cooking',
    current: {
      step_id: `${CURRY}:2`,
      nature: 'hands',
      label_code: null,
      text: 'Émince les oignons.',
      duration_min: 4,
      appliance: 'plaques',
      temperature: null,
      recipe_ids: [CURRY],
      passable: true,
      ingredients: [],
      given_at: new Date(now).toISOString(),
    },
    waiting_for: [],
    ahead: [],
    progress: { done: 7, total: 31 },
    finish_at: new Date(now + 80 * 60_000).toISOString(),
    others: [{ cook_id: 'c2', person_id: 'p2', display_name: null, current: { step_id: `${CURRY}:3`, label_code: null, text: 'Rince le riz.' } }],
    others_todo: [],
    timers: [
      { id: 't1', step_id: `${LASAGNES}:4`, label_code: null, appliance: 'four', recipe_ids: [LASAGNES], state: 'running', ends_at: new Date(now + 24 * 60_000).toISOString() },
      { id: 't2', step_id: null, label_code: null, appliance: null, recipe_ids: [], state: 'running', ends_at: new Date(now + 6 * 60_000).toISOString() },
    ],
    undoable_dones: [],
    appliances_out: [],
    server_now: new Date(now).toISOString(),
  }
}

/** La cuisine de Léa (`cook_id` c2), que l'écran partagé lit pour sa carte : le riz. */
const cuisineDeLea = (mienne: ReturnType<typeof cuisine>) => ({
  ...mienne,
  current: { ...mienne.current, step_id: `${CURRY}:3`, text: 'Rince le riz.', appliance: null, recipe_ids: [CURRY] },
  others: [],
})

const DRESSAGE = {
  version: 7,
  recipes: RECETTES.map(({ recipe_id, title }) => ({
    recipe_id,
    title,
    containers: 4,
    estimated_g: 1200,
    weighed_g: null,
    shares: [
      { person_id: 'p1', grams: [300, 300] },
      { person_id: 'p2', grams: [300, 300] },
    ],
    split: null,
    values_unknown: false,
    diagnosis: null,
    complement: null,
  })),
  stored: null,
}

/** Ce que « Tout ranger » ferait : une barquette de chacun au frigo, le reste au congélateur. */
const apercu = (cooked_on: string) => ({
  version: DRESSAGE.version,
  cooked_on,
  to_eat_before: { fridge: cooked_on, freezer: cooked_on },
  freezer_offered: true,
  placements: RECETTES.flatMap(({ recipe_id }) => ['p1', 'p2'].map((person_id) => ({ recipe_id, person_id, fridge: 1, freezer: 1 }))),
  warnings: [],
  pantry: { items: [], uncountable: 0 },
})

/** L'API de ces essais n'existe pas (le relais rend sa `502`) : elle répond ici, la session à l'étape donnée. */
async function simuleLApi(page: Page, state: string, { crew = EQUIPAGE, plan = PLAN }: { crew?: unknown; plan?: unknown } = {}) {
  await page.route('**/api/**', async (route) => {
    const { pathname, searchParams } = new URL(route.request().url())
    if (pathname === '/api/v1/me') return route.fulfill({ json: SAM })
    if (pathname === '/api/v1/household') return route.fulfill({ json: FOYER })
    if (pathname === '/api/v1/cooking/state') return route.fulfill({ json: bulle(state) })
    if (pathname === `/api/v1/cooking-sessions/${ID}`) return route.fulfill({ json: session(state) })
    if (pathname === `/api/v1/cooking-sessions/${ID}/menu-proposals`) return route.fulfill({ json: PROPOSITION })
    if (pathname === '/api/v1/recipes') return route.fulfill({ json: { items: TITRES.map((_, rang) => recette(rang)), next_cursor: null } })
    if (pathname === `/api/v1/cooking-sessions/${ID}/crew`) return route.fulfill({ json: crew })
    if (pathname === `/api/v1/cooking-sessions/${ID}/plans/current`) return route.fulfill({ json: plan, headers: { ETag: '"plan-1"' } })
    if (pathname === `/api/v1/cooking-sessions/${ID}/kitchen`) {
      const json = searchParams.get('cook_id') === 'c2' ? cuisineDeLea(cuisine()) : cuisine()
      return route.fulfill({ json, headers: { ETag: '"k1"' } })
    }
    if (pathname === `/api/v1/cooking-sessions/${ID}/dressing`) return route.fulfill({ json: DRESSAGE, headers: { ETag: '"v7"' } })
    if (pathname === `/api/v1/cooking-sessions/${ID}/storage-preview`) {
      return route.fulfill({ json: apercu(searchParams.get('cooked_on') ?? new Date().toISOString().slice(0, 10)) })
    }
    if (pathname === '/api/v1/push-config') return route.fulfill({ json: { enabled: false, public_key: null } })
    if (pathname in QUIET_POPOTE) return route.fulfill({ json: QUIET_POPOTE[pathname] })
    return route.fulfill({ status: 404, contentType: PROBLEME, json: { title: 'x', code: 'introuvable' } })
  })
}

/** Les éléments arrivent en grandissant : on mesure une fois posés, sans quoi une vignette encore rapetissée passe pour étroite. */
async function pose(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)
}

/** Une page posée : aucune violation axe, aucun défilement horizontal. */
async function verifieLaPage(page: Page) {
  await pose(page)
  const { violations } = await new AxeBuilder({ page }).withTags(BALISES).analyze()
  expect(violations).toEqual([])
  await expectNoHorizontalScroll(page)
}

async function boite(locator: Locator) {
  const box = await locator.boundingBox()
  if (box === null) throw new Error('élément invisible')
  return { gauche: box.x, droite: box.x + box.width, haut: box.y, largeur: box.width }
}

const HORS_PC = 'la mise en page du PC ne se mesure que sur PC'

const colonnes = (grille: Locator) => grille.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length)

test.use({ serviceWorkers: 'block' })

test('le menu : la session et Popote à gauche, les recettes au centre en cinq colonnes', async ({ page }, info) => {
  test.skip(info.project.name !== 'pc', HORS_PC)
  await simuleLApi(page, 'menu')
  await page.goto(`/cuisiner/session/${ID}/menu`)
  const menu = page.getByRole('list', { name: 'Au menu' })
  const grille = page.getByRole('list', { name: 'Les recettes' })
  await expect(grille.getByRole('listitem')).toHaveCount(TITRES.length)
  await verifieLaPage(page)

  const aGauche = await boite(menu)
  const auCentre = await boite(grille)
  expect(aGauche.droite, 'le menu est à gauche des recettes').toBeLessThanOrEqual(auCentre.gauche)
  expect(await colonnes(grille)).toBe(5)
  const titres = menu.getByRole('listitem').locator('p.titre')
  const coupes = await titres.evaluateAll((elements) =>
    elements
      .filter((element) => {
        const range = document.createRange()
        range.selectNodeContents(element)
        return range.getClientRects().length > 1
      })
      .map((element) => element.textContent),
  )
  expect(coupes, 'chaque titre du menu tient sur sa ligne').toEqual([])
  expect((await boite(page.getByRole('status').filter({ hasText: 'On passe aux courses' }))).droite, 'Popote parle à gauche').toBeLessThanOrEqual(auCentre.gauche)
  await capture(page, info, 'cuisiner-menu-pc.png')
})

test('le menu : la pastille « Retenue » d’une recette de la grille tient dans sa vignette', async ({ page }, info) => {
  test.skip(info.project.name !== 'pc', HORS_PC)
  await simuleLApi(page, 'menu')
  const gratin = recette(0)
  const retenue = { recipe_id: gratin.id, title: gratin.title, image_id: null, servings: 2, recipe_servings: 4 }
  await page.route(`**/api/v1/cooking-sessions/${ID}`, (route) => route.fulfill({ json: { ...session('menu'), recipes: [...RECETTES, retenue] } }))
  await page.goto(`/cuisiner/session/${ID}/menu`)
  const vignette = page.getByRole('list', { name: 'Les recettes' }).locator('article').filter({ hasText: gratin.title })
  const pastille = vignette.getByText(/^Retenue · 2\sparts$/)
  await expect(pastille).toBeVisible()
  await verifieLaPage(page)
  expect((await boite(pastille)).droite, 'la pastille ne sort pas de sa vignette').toBeLessThanOrEqual((await boite(vignette)).droite)
  await capture(page, info, 'cuisiner-menu-retenue-pc.png')
})

test('le menu, de 900 à 1440 px à côté de Popote : chaque vignette de recette garde sa largeur, et la pastille « Retenue » y tient', async ({ page }, info) => {
  test.skip(info.project.name !== 'pc', HORS_PC)
  await simuleLApi(page, 'menu')
  const gratin = recette(0)
  const retenue = { recipe_id: gratin.id, title: gratin.title, image_id: null, servings: 5, recipe_servings: 4 }
  await page.route(`**/api/v1/cooking-sessions/${ID}`, (route) => route.fulfill({ json: { ...session('menu'), recipes: [...RECETTES, retenue] } }))
  await page.goto(`/cuisiner/session/${ID}/menu`)
  const menu = page.getByRole('list', { name: 'Au menu' })
  const grille = page.getByRole('list', { name: 'Les recettes' })
  await expect(grille.getByRole('listitem')).toHaveCount(TITRES.length)
  const vignettes = grille.locator('article')
  const pastille = vignettes.filter({ hasText: gratin.title }).getByText(/^Retenue · 5\sparts$/)
  await pose(page)
  for (const largeur of [900, 960, 1024, 1100, 1200, 1440]) {
    await page.setViewportSize({ width: largeur, height: 900 })
    await expect(popoteColumn(page)).toBeVisible()
    const etroites = await vignettes.evaluateAll((elements) => elements.filter((element) => element.getBoundingClientRect().width < 120).length)
    expect(etroites, `à ${largeur} px, aucune vignette sous 120 px`).toBe(0)
    expect((await boite(pastille)).droite, `à ${largeur} px, la pastille ne sort pas de sa vignette`).toBeLessThanOrEqual(
      (await boite(vignettes.filter({ hasText: gratin.title }))).droite,
    )
    const aGauche = await boite(menu)
    const recettes = await boite(grille)
    expect(aGauche.droite <= recettes.gauche || aGauche.haut < recettes.haut, `à ${largeur} px, le menu à gauche des recettes ou au-dessus`).toBe(true)
  }
  await verifieLaPage(page)
})

test('le menu proposé garde sa colonne, centrée : sans grille de recettes, rien à mettre à côté ; Popote y reste la barre de « Le dire »', async ({ page }, info) => {
  test.skip(info.project.name !== 'pc', HORS_PC)
  await simuleLApi(page, 'menu')
  await page.goto(`/cuisiner/session/${ID}/menu?propose=true`)
  const propose = page.getByRole('list', { name: 'Le menu proposé' })
  await expect(propose.getByRole('listitem')).toHaveCount(RECETTES.length)
  await verifieLaPage(page)
  await expect(page.getByRole('button', { name: 'Parle-moi, ou écris' })).toBeVisible()
  await expect(popoteColumn(page)).toHaveCount(0)

  const colonne = await boite(propose)
  expect(colonne.largeur, 'une colonne').toBeLessThanOrEqual(720)
  expect(Math.abs(colonne.gauche - (1440 - colonne.droite)), 'centrée').toBeLessThan(2)
  expect((await boite(page.getByRole('button', { name: 'Ça me va' }))).largeur, 'le bouton à la largeur de la colonne').toBeLessThanOrEqual(720)
  for (const carte of await propose.getByRole('listitem').all()) {
    const cadre = await boite(carte)
    expect((await boite(carte.locator('[data-recipe-initial]'))).largeur, 'la photo garde son carré').toBeLessThanOrEqual(64)
    expect((await boite(carte.getByRole('link'))).droite, 'le titre tient dans sa carte').toBeLessThanOrEqual(cadre.droite)
    expect((await boite(carte.getByRole('button', { name: /^Changer/ }))).droite, '« Changer » tient dans sa carte').toBeLessThanOrEqual(cadre.droite)
  }
  await capture(page, info, 'cuisiner-menu-propose-pc.png')
})

test('le plan : le menu à gauche, la frise en grand au centre, chaque étape lisible', async ({ page }, info) => {
  test.skip(info.project.name !== 'pc', HORS_PC)
  await simuleLApi(page, 'ready')
  await page.goto(`/cuisiner/session/${ID}/plan`)
  const frise = page.getByRole('region', { name: 'La frise' })
  await expect(frise.getByRole('listitem')).toHaveCount(PLAN.plan.steps.length)
  await verifieLaPage(page)

  const menu = page.getByRole('list', { name: 'Au menu' })
  await expect(menu.getByRole('listitem')).toHaveCount(RECETTES.length)
  const aGauche = await boite(menu)
  const auCentre = await boite(frise)
  expect(aGauche.droite, 'le menu est à gauche de la frise').toBeLessThanOrEqual(auCentre.gauche)
  expect(auCentre.largeur, 'la frise en grand').toBeGreaterThan(700)
  const coupees = await frise.getByRole('list', { name: 'Les étapes, dans l’ordre' }).getByRole('button').evaluateAll((briques) =>
    briques.filter((brique) => brique.scrollWidth > brique.clientWidth).map((brique) => brique.textContent),
  )
  expect(coupees, 'aucune étape coupée').toEqual([])
  await capture(page, info, 'cuisiner-plan-pc.png')
})

test('le plan, de 900 à 1440 px à côté de Popote : la frise garde la largeur d’un téléphone, chaque étape lisible', async ({ page }, info) => {
  test.skip(info.project.name !== 'pc', HORS_PC)
  await simuleLApi(page, 'ready')
  await page.goto(`/cuisiner/session/${ID}/plan`)
  const frise = page.getByRole('region', { name: 'La frise' })
  await expect(frise.getByRole('listitem')).toHaveCount(PLAN.plan.steps.length)
  await pose(page)
  for (const largeur of [900, 960, 1024, 1100, 1200, 1440]) {
    await page.setViewportSize({ width: largeur, height: 900 })
    await expect(popoteColumn(page)).toBeVisible()
    expect((await boite(frise)).largeur, `à ${largeur} px`).toBeGreaterThanOrEqual(360)
    const coupees = await frise.getByRole('list', { name: 'Les étapes, dans l’ordre' }).getByRole('button').evaluateAll((briques) =>
      briques.filter((brique) => brique.scrollWidth > brique.clientWidth).map((brique) => brique.textContent),
    )
    expect(coupees, `à ${largeur} px, aucune étape coupée`).toEqual([])
  }
  await verifieLaPage(page)
})

test('le plan à 900 px avec un invité au prénom de 40 caractères : la colonne des noms reste étroite, chaque étape lisible', async ({ page }, info) => {
  test.skip(info.project.name !== 'pc', HORS_PC)
  const guest = 'Marie-Bernadette Christine-Augustine Dup'
  await simuleLApi(page, 'ready', {
    crew: { ...EQUIPAGE, cooks: [...EQUIPAGE.cooks, { person_id: null, name: guest }] },
    plan: {
      ...PLAN,
      plan: {
        ...PLAN.plan,
        cooks: [...PLAN.plan.cooks, { ref: 2, person_id: null, name: guest }],
        steps: [...PLAN.plan.steps, etape(`${LASAGNES}:3`, 2, 0, 20, LASAGNES)],
      },
    },
  })
  await page.setViewportSize({ width: 900, height: 900 })
  await page.goto(`/cuisiner/session/${ID}/plan`)
  const frise = page.getByRole('region', { name: 'La frise' })
  await expect(frise.getByRole('listitem')).toHaveCount(PLAN.plan.steps.length + 1)
  await pose(page)

  const noms = frise.locator('ul[aria-hidden="true"]')
  await expect(noms).toContainText(guest)
  expect((await boite(noms)).largeur, 'la colonne des noms').toBeLessThanOrEqual(96)
  const coupees = await frise.getByRole('list', { name: 'Les étapes, dans l’ordre' }).getByRole('button').evaluateAll((briques) =>
    briques.filter((brique) => brique.scrollWidth > brique.clientWidth).map((brique) => brique.textContent),
  )
  expect(coupees, 'aucune étape coupée').toEqual([])
})

test('la cuisine : toute la largeur, une colonne par cuisinier, les minuteurs à droite', async ({ page }, info) => {
  test.skip(info.project.name !== 'pc', HORS_PC)
  await simuleLApi(page, 'cooking')
  await page.goto(`/cuisiner/session/${ID}/cuisine`)
  const moi = page.getByRole('article').filter({ has: page.getByRole('heading', { level: 2, name: 'Émince les oignons.' }) })
  const elle = page.getByRole('article').filter({ has: page.getByRole('heading', { level: 2, name: 'Rince le riz.' }) })
  await expect(elle).toBeVisible()
  // Sa carte, et pas la ligne du téléphone (« À Léa : Rince le riz. », lu au lecteur d'écran, est de la carte).
  await expect(page.getByText('Léa : Rince le riz.', { exact: true })).toHaveCount(0)
  await verifieLaPage(page)

  const maCarte = await boite(moi)
  const saCarte = await boite(elle)
  const minuteurs = await boite(page.getByRole('region', { name: 'Pendant ce temps' }))
  expect(Math.abs(maCarte.haut - saCarte.haut), 'les deux colonnes côte à côte').toBeLessThan(2)
  expect(maCarte.droite, 'ma colonne, puis celle de Léa').toBeLessThanOrEqual(saCarte.gauche)
  expect(saCarte.droite, 'les minuteurs à droite').toBeLessThanOrEqual(minuteurs.gauche)
  expect(minuteurs.droite - maCarte.gauche, 'toute la largeur').toBeGreaterThan(1200)

  await page.getByRole('button', { name: 'Plus d’actions' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('button', { name: 'On partage cet écran' }), 'l’écran est déjà partagé').toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await capture(page, info, 'cuisiner-cuisine-pc.png')
})

test('à 899 px, la cuisine reste celle du téléphone : l’autre en une ligne, sa carte sur son téléphone', async ({ page }, info) => {
  test.skip(info.project.name !== 'pc', HORS_PC)
  await simuleLApi(page, 'cooking')
  await page.setViewportSize({ width: 899, height: 900 })
  await page.goto(`/cuisiner/session/${ID}/cuisine`)
  await expect(page.getByText('Léa : Rince le riz.')).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Rince le riz.' })).toHaveCount(0)
  await verifieLaPage(page)
})

test('le rangement garde sa colonne unique, centrée', async ({ page }, info) => {
  test.skip(info.project.name !== 'pc', HORS_PC)
  await simuleLApi(page, 'to_store')
  await page.goto(`/cuisiner/session/${ID}/ranger`)
  const etapes = page.getByRole('navigation', { name: 'Les étapes de la session' })
  await expect(etapes).toBeVisible()
  await verifieLaPage(page)

  const colonne = await boite(etapes.locator('xpath=ancestor::header/..'))
  expect(colonne.largeur, 'une colonne').toBeLessThanOrEqual(720)
  expect(Math.abs(colonne.gauche - ((await boite(popoteColumn(page))).gauche - colonne.droite)), 'centrée à gauche de Popote').toBeLessThan(2)
  await capture(page, info, 'cuisiner-ranger-pc.png')
})
