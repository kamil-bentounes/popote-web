import AxeBuilder from '@axe-core/playwright'
import type { Locator, Page } from '@playwright/test'
import { CONTROLES } from './banc.ts'
import { capture, expect, expectNoHorizontalScroll, test } from './garde.ts'
import { rapport } from './aides/contraste.ts'
import { QUIET_POPOTE } from './aides/popote.ts'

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
const SESSION = {
  id: ID,
  state: 'cooking',
  recipes: [
    { recipe_id: CURRY, title: 'Curry de pois chiches aux épinards', image_id: null, servings: 4, recipe_servings: 4 },
    { recipe_id: LASAGNES, title: 'Lasagnes', image_id: null, servings: 6, recipe_servings: 4 },
  ],
  target_servings: 10,
  retained_servings: 10,
  day: null,
  created_on: '2026-11-13',
  version: 3,
}
const BULLE = {
  session: {
    id: ID,
    state: 'cooking',
    recipes: SESSION.recipes.map(({ recipe_id, image_id }) => ({ recipe_id, image_id })),
    target_servings: 10,
    retained_servings: 10,
    day: null,
    created_on: '2026-11-13',
    current_step: null,
    ask_still_current: false,
  },
  sessions: [],
}
const ligne = (rank: number, text: string, name: string, quantity: number | null, unit: string | null, food: string | null) => ({
  rank,
  text,
  name,
  quantity,
  unit,
  state: food === null ? 'seasoning' : 'recognized',
  food: food === null ? null : { id: `a${rank}`, name: food, everyday_name: food.split(',')[0] },
})
const FICHE = {
  id: CURRY,
  title: SESSION.recipes[0].title,
  image_id: null,
  provenance: 'added',
  version: 1,
  servings: 4,
  recipe_servings: 4,
  servings_origin: 'written',
  freezable: null,
  preference: { kind: null, version: 0 },
  times: { for_you: null, in_all: null },
  ingredients: [ligne(1, '3 oignons', 'oignons', 3, null, 'oignon, cru'), ligne(2, '400 g de pois chiches', 'pois chiches', 400, 'g', 'pois chiche, cuit'), ligne(3, 'sel', 'sel', null, null, null)],
  steps: [],
  values: null,
  values_unknown: null,
}

/**
 * L'écran de cuisine de Sam : une étape fusionnée, Léa au riz, un minuteur au four et un minuteur à la demande. Aucun ne sonne :
 * l'alarme couvrirait l'écran (`KitchenAlarms`).
 */
type Ingredient = { food: { id: string; name: string; everyday_name: string } | null; quantity: number | null; unit: string | null; recipe_id: string; text: string; name: string }
const cuisine = ({ state = 'cooking', finishIn = 80, ingredients = [] as Ingredient[] } = {}) => {
  const now = Date.now()
  return {
    session_state: state,
    current: {
      step_id: `${CURRY}:2`,
      nature: 'hands',
      label_code: null,
      text: 'Émince finement les oignons et fais-les revenir dans l’huile bien chaude.',
      duration_min: 4,
      appliance: 'plaques',
      temperature: null,
      recipe_ids: [CURRY, LASAGNES],
      passable: true,
      ingredients,
      given_at: new Date(now).toISOString(),
    },
    waiting_for: [],
    ahead: [],
    progress: { done: 7, total: 31 },
    finish_at: new Date(now + finishIn * 60_000).toISOString(),
    others: [{ cook_id: 'c2', person_id: 'p2', display_name: null, name: null, current: { step_id: `${CURRY}:3`, label_code: null, text: 'Rince le riz.' } }],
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

// « Il me manque un ingrédient » : un remplaçant, et les lasagnes à retirer sans lui (§ 9.4).
const MANQUE = {
  outcome: 'options',
  food_id: 'a2',
  step_id: `${CURRY}:2`,
  recipe_ids: [LASAGNES],
  replacement: { food_id: 'a9', name: 'Pois chiches secs', quantities: [{ amount: 160, unit: 'g' }] },
  can_continue_without: false,
  can_drop_recipe: true,
  allergies_known: false,
  state: 'cooking',
  finished: null,
}

// Ce que « … » lit à son ouverture : les appareils qu'on peut dire pris.
const EQUIPAGE = {
  version: 3,
  source: 'session',
  cooks: [
    { person_id: 'p1', name: null },
    { person_id: 'p2', name: null },
  ],
  appliances: [{ code: 'four', places: 2, available: true }],
}

/** L'API de ces essais n'existe pas (le relais rend sa `502`) : elle répond ici. `ecran` rend l'écran de cuisine à chaque lecture. */
async function simuleLApi(page: Page, ecran: () => ReturnType<typeof cuisine> = cuisine) {
  await page.route('**/api/**', async (route) => {
    const { pathname, searchParams } = new URL(route.request().url())
    if (pathname === '/api/v1/me') return route.fulfill({ json: SAM })
    if (pathname === '/api/v1/household') return route.fulfill({ json: FOYER })
    if (pathname === '/api/v1/cooking/state') return route.fulfill({ json: BULLE })
    if (pathname === `/api/v1/cooking-sessions/${ID}`) return route.fulfill({ json: SESSION })
    if (pathname === `/api/v1/cooking-sessions/${ID}/kitchen`) {
      const json = searchParams.get('cook_id') === 'c2' ? cuisineDeLea(ecran()) : ecran()
      return route.fulfill({ json, headers: { ETag: `"k${Date.now()}"` } })
    }
    if (pathname === `/api/v1/cooking-sessions/${ID}/gestures`) return route.fulfill({ json: { step_id: `${CURRY}:2`, done_at: new Date().toISOString() } })
    if (pathname === `/api/v1/cooking-sessions/${ID}/crew`) return route.fulfill({ json: EQUIPAGE })
    if (pathname === `/api/v1/cooking-sessions/${ID}/problems`) return route.fulfill({ json: MANQUE })
    if (pathname === `/api/v1/cooking-sessions/${ID}/stop-preview`)
      return route.fulfill({ json: { recipes: [{ recipe_id: CURRY, started: true }], pantry: { items: [], uncountable: [] } } })
    if (pathname === `/api/v1/recipes/${CURRY}`) return route.fulfill({ json: FICHE })
    if (pathname === `/api/v1/recipes/${LASAGNES}`) return route.fulfill({ json: { ...FICHE, id: LASAGNES, title: 'Lasagnes', servings: 6 } })
    if (pathname === '/api/v1/push-config') return route.fulfill({ json: { enabled: false, public_key: null } })
    if (pathname === '/api/v1/me/preferences') return route.fulfill({ json: { person: { speak_replies: false }, device: { hands_free: false } } })
    if (pathname in QUIET_POPOTE) return route.fulfill({ json: QUIET_POPOTE[pathname] })
    return route.fulfill({ status: 404, contentType: PROBLEME, json: { title: 'x', code: 'introuvable' } })
  })
}

async function pose(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)
}

/** Une page posée : aucune violation axe (le contraste de la nuit compris), aucun défilement horizontal, des zones de 44 px au moins. */
async function verifieLaPage(page: Page) {
  await pose(page)
  const { violations } = await new AxeBuilder({ page }).withTags(BALISES).analyze()
  expect(violations).toEqual([])
  await expectNoHorizontalScroll(page)
  const tropPetits = await page.locator(CONTROLES).evaluateAll((elements) =>
    elements
      .map((element) => ({ nom: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName, boite: element.getBoundingClientRect() }))
      .filter(({ nom, boite }) => nom !== 'Aller au contenu' && boite.width > 0 && (boite.height < 44 || boite.width < 44))
      .map(({ nom, boite }) => `${nom} ${Math.round(boite.width)}×${Math.round(boite.height)}`),
  )
  expect(tropPetits).toEqual([])
}

/**
 * Chaque bulle montrée tient 4,5:1 sur son propre fond. Axe ne la mesure pas : la pointe de la bulle (`::before`) lui fait classer le
 * contraste « à vérifier », sans violation ; posée sur la nuit, une bulle qui hérite du papier de l'écran passait blanc sur blanc.
 */
async function bullesLisibles(page: Page) {
  const bulles = await page.locator('.bulle:not(.sr-seul)').evaluateAll((elements) =>
    elements.map((element) => ({ texte: element.textContent ?? '', couleur: getComputedStyle(element).color, fond: getComputedStyle(element).backgroundColor })),
  )
  expect(bulles.length, 'une bulle au moins est montrée').toBeGreaterThan(0)
  for (const { texte, couleur, fond } of bulles) expect(rapport(couleur, fond), `« ${texte} » se lit sur sa bulle`).toBeGreaterThanOrEqual(4.5)
}

/**
 * Une feuille de la cuisine s'aère comme celles du reste de Popote : le halo de focus de ce qui prend le focus (11 px pour un bouton)
 * ne mange pas ce qui est au-dessus, et l'ombre dure d'un bouton (7 px) ne touche pas le suivant. Posés bout à bout, le premier bouton
 * focalisé recouvrait le bas du titre. Deux boutons côte à côte ne se comparent pas : seul compte ce qui est au-dessus.
 */
async function feuilleAeree(feuille: Locator) {
  const serres = await feuille.evaluate((dialogue) => {
    const boites = [...dialogue.querySelectorAll('h2, p, button')].map((element) => ({
      bouton: element.tagName === 'BUTTON',
      focalisable: element.tagName === 'BUTTON' || element.hasAttribute('tabindex'),
      nom: element.textContent?.trim() ?? '',
      boite: element.getBoundingClientRect(),
    }))
    return boites.flatMap(({ focalisable, nom, boite }) => {
      const dessus = boites
        .filter((autre) => autre.boite.top < boite.top && autre.boite.left < boite.right && boite.left < autre.boite.right)
        .sort((a, b) => b.boite.bottom - a.boite.bottom)[0]
      if (!focalisable || dessus === undefined) return []
      const ecart = Math.round(boite.top - dessus.boite.bottom)
      const voulu = dessus.bouton ? 10 : 12
      return ecart < voulu ? [`« ${nom} » à ${ecart} px de « ${dessus.nom} »`] : []
    })
  })
  expect(serres).toEqual([])
}

/** Le geste de la carte tient dans sa carte, et la carte dans l'écran : rien ne déborde, rien ne se coupe au milieu d'un mot. */
async function carteLisible(page: Page) {
  const carte = page.getByRole('article').filter({ has: page.getByRole('heading', { level: 2 }) }).first()
  await expect(carte).toBeVisible()
  const { deborde, dehors } = await carte.evaluate(
    (article, largeur) => {
      const geste = article.querySelector('h2')!
      const boite = article.getBoundingClientRect()
      return { deborde: geste.scrollWidth > geste.clientWidth, dehors: boite.left < 0 || boite.right > largeur }
    },
    page.viewportSize()!.width,
  )
  expect(deborde, 'le geste ne déborde pas de sa carte').toBe(false)
  expect(dehors, 'la carte tient dans l’écran').toBe(false)
}

/** Les quatre étapes du haut se lisent en entier : un mot qui sort de sa case ne fait pas toujours défiler la page. */
async function etapesLisibles(page: Page) {
  const etapes = page.getByRole('navigation', { name: 'Les étapes de la session' }).getByRole('listitem')
  await expect(etapes).toHaveCount(4)
  for (const etape of await etapes.all()) {
    const { deborde, nom } = await etape.locator(':scope > *').evaluate((element) => ({ deborde: element.scrollWidth > element.clientWidth, nom: element.textContent }))
    expect(deborde, `l’étape « ${nom} » tient dans sa case`).toBe(false)
  }
}

test.use({ serviceWorkers: 'block' })

test('l’écran de cuisine : la nuit, l’anneau, la carte et son dos, « Pendant ce temps » ; axe, 44 px', async ({ page }, info) => {
  test.skip(info.project.name === 'pc', 'sur PC, l’écran est déjà partagé : cuisiner-pc.spec.ts')
  await simuleLApi(page)
  await page.goto(`/cuisiner/session/${ID}/cuisine`)
  await expect(page.getByRole('heading', { level: 2, name: /Émince finement les oignons/ })).toBeVisible()
  await expect(page.getByText('Léa : Rince le riz.')).toBeVisible()
  await expect(page.getByRole('list', { name: 'Pendant ce temps' }).getByRole('listitem')).toHaveCount(2)
  await verifieLaPage(page)
  await carteLisible(page)
  await capture(page, info, 'cuisine.png')

  await page.getByRole('button', { name: 'Retourner la carte' }).click()
  // L'étape nomme les oignons : le dos ne montre que leur ligne, par le nom de l'aliment et la seule quantité des parts de la session.
  const dos = page.getByRole('list', { name: /Les ingrédients de « Curry/ }).getByRole('listitem')
  await expect(dos).toHaveCount(1)
  await expect(dos.getByText('Oignon', { exact: true })).toBeVisible()
  await expect(dos.locator('strong')).toHaveText('3')
  await expect(dos).not.toContainText('3 oignons')
  await verifieLaPage(page)
  await capture(page, info, 'cuisine-dos.png')

  await page.getByRole('button', { name: 'Plus d’actions' }).click()
  await feuilleAeree(page.getByRole('dialog', { name: 'En cuisine' }))
  await page.getByRole('button', { name: 'On partage cet écran' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Rince le riz.' })).toBeVisible()
  await verifieLaPage(page)
  await capture(page, info, 'cuisine-partagee.png')
})

test('« Un souci » : « C’est raté », puis sa question, aérés sous le titre ; axe', async ({ page }, info) => {
  test.skip(info.project.name === 'pc', 'sur PC, l’écran est déjà partagé : cuisiner-pc.spec.ts')
  await simuleLApi(page)
  await page.goto(`/cuisiner/session/${ID}/cuisine`)
  await page.getByRole('button', { name: /^Un souci/ }).click()
  const feuille = page.getByRole('dialog', { name: 'Un souci' })
  await expect(feuille.getByRole('button', { name: 'C’est raté' })).toBeVisible()
  await feuilleAeree(feuille)
  await verifieLaPage(page)

  await feuille.getByRole('button', { name: 'C’est raté' }).click()
  await expect(feuille.getByRole('button', { name: 'Je la refais' })).toBeFocused()
  await feuilleAeree(feuille)
  await verifieLaPage(page)
  await capture(page, info, 'cuisine-souci.png')
})

test('« Un souci » : « Il me manque un ingrédient », lequel, puis ce qu’on peut faire, aérés sous le titre ; axe', async ({ page }, info) => {
  test.skip(info.project.name === 'pc', 'sur PC, l’écran est déjà partagé : cuisiner-pc.spec.ts')
  const pois = { food: { id: 'a2', name: 'Pois chiche, appertisé, égoutté', everyday_name: 'pois chiches' }, quantity: 400, unit: 'g', recipe_id: CURRY, text: '400 g de pois chiches', name: 'pois chiches' }
  await simuleLApi(page, () => cuisine({ ingredients: [pois] }))
  await page.goto(`/cuisiner/session/${ID}/cuisine`)
  await page.getByRole('button', { name: /^Un souci/ }).click()
  const feuille = page.getByRole('dialog', { name: 'Un souci' })
  await feuille.getByRole('button', { name: 'Il me manque un ingrédient' }).click()
  await expect(feuille.getByRole('button', { name: 'Pois chiches' })).toBeFocused()
  await feuilleAeree(feuille)
  await verifieLaPage(page)

  await feuille.getByRole('button', { name: 'Pois chiches' }).click()
  await expect(feuille.getByRole('button', { name: 'D’accord' })).toBeFocused()
  await expect(feuille.getByRole('button', { name: 'Enlever du menu' })).toBeVisible()
  await feuilleAeree(feuille)
  await verifieLaPage(page)
  await capture(page, info, 'cuisine-manque.png')
})

test('« Arrêter la session » : sa question, focalisée, aérée sous le titre ; axe', async ({ page }, info) => {
  test.skip(info.project.name === 'pc', 'sur PC, l’écran est déjà partagé : cuisiner-pc.spec.ts')
  await simuleLApi(page)
  await page.goto(`/cuisiner/session/${ID}/cuisine`)
  await page.getByRole('button', { name: 'Plus d’actions' }).click()
  await page.getByRole('dialog', { name: 'En cuisine' }).getByRole('button', { name: 'Arrêter la session' }).click()
  const feuille = page.getByRole('dialog', { name: 'Arrêter la session' })
  await expect(feuille.getByText(/c’est cuit/)).toBeFocused()
  await feuilleAeree(feuille)
  await verifieLaPage(page)
  await capture(page, info, 'cuisine-arret.png')
})

/** L'élément est dans l'écran et rien ne le couvre en son centre (la barre de Popote, fixe, passe au-dessus du contenu). */
async function aDecouvert(element: Locator, nom: string) {
  await expect(element).toBeInViewport({ ratio: 1 })
  const decouvert = await element.evaluate((cible) => {
    const { left, top, width, height } = cible.getBoundingClientRect()
    return cible.contains(document.elementFromPoint(left + width / 2, top + height / 2))
  })
  expect(decouvert, `« ${nom} » n'est couvert de rien en son centre`).toBe(true)
}

const faitATouche = (page: Page, nom: string) => aDecouvert(page.getByRole('button', { name: nom, exact: true }), nom)

test('sur un iPhone 14 (390×664), chaque « Fait » se touche sans défiler sous sa carte, au-dessus de la barre « Parle-moi »', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'pc', 'un petit téléphone')
  await simuleLApi(page)
  // Noé, sans compte, cuisine sur ce téléphone : deux cartes, deux « Fait », l'un sous l'autre.
  const noe = { cook_id: 'c3', person_id: null, display_name: 'Noé', name: 'Noé', current: { step_id: `${LASAGNES}:1`, label_code: null, text: 'Râpe le fromage.' } }
  await page.route(`**/api/v1/cooking-sessions/${ID}/kitchen*`, (route) => {
    const mine = cuisine()
    const forNoe = new URL(route.request().url()).searchParams.get('cook_id') === 'c3'
    const current = forNoe ? { ...mine.current, step_id: noe.current.step_id, text: noe.current.text, recipe_ids: [LASAGNES] } : mine.current
    return route.fulfill({ json: { ...mine, current, others: [...mine.others, noe] }, headers: { ETag: forNoe ? '"k3"' : '"k1"' } })
  })
  await page.setViewportSize({ width: 390, height: 664 })
  await page.goto(`/cuisiner/session/${ID}/cuisine`)
  await expect(page.getByRole('heading', { level: 2, name: /Émince finement les oignons/ })).toBeVisible()
  await pose(page)
  await faitATouche(page, 'Fait')

  await page.getByRole('heading', { level: 2, name: 'Râpe le fromage.' }).scrollIntoViewIfNeeded()
  await faitATouche(page, 'Fait, pour Noé')
})

test('sur un iPhone 14 (390×664), avec deux minuteurs, la bulle de Popote se lit sans défiler, et reste en haut quand on descend', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'pc', 'un petit téléphone')
  let ecran = cuisine()
  await simuleLApi(page, () => ecran)
  await page.setViewportSize({ width: 390, height: 664 })
  await page.goto(`/cuisiner/session/${ID}/cuisine`)
  await expect(page.getByRole('list', { name: 'Pendant ce temps' }).getByRole('listitem')).toHaveCount(2)
  await pose(page)

  ecran = cuisine({ finishIn: 110 })
  await page.getByRole('button', { name: 'Fait', exact: true }).click()
  const bulle = page.getByRole('status', { name: 'Popote' })
  await expect(bulle).toHaveText(/^Fin vers .+ maintenant\.$/)
  await aDecouvert(bulle, 'la bulle de Popote')

  // Descendu jusqu'aux minuteurs (un geste sur l'un d'eux fait parler Popote), la bulle reste en haut de l'écran.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await aDecouvert(bulle, 'la bulle de Popote, descendu aux minuteurs')
  // Ce qui revient à l'écran en remontant (le focus sur la nouvelle carte) s'arrête sous la bulle, pas derrière elle.
  const carte = page.getByRole('heading', { level: 2, name: /Émince finement les oignons/ })
  await carte.evaluate((titre) => titre.scrollIntoView({ block: 'start' }))
  const [titre, sousLaBulle] = await Promise.all([carte.boundingBox(), bulle.boundingBox()])
  expect(titre!.y, 'le titre de la carte commence sous la bulle').toBeGreaterThanOrEqual(sousLaBulle!.y + sousLaBulle!.height)
})

test('à 320 px, puis le texte à 200 % sur 640 px : la carte reste lisible, rien ne déborde', async ({ page }, info) => {
  await simuleLApi(page)
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto(`/cuisiner/session/${ID}/cuisine`)
  await expect(page.getByRole('heading', { level: 2, name: /Émince finement les oignons/ })).toBeVisible()
  await verifieLaPage(page)
  await etapesLisibles(page)
  await carteLisible(page)
  await capture(page, info, 'cuisine-320.png')

  await page.setViewportSize({ width: 640, height: 900 })
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%'
  })
  await verifieLaPage(page)
  await etapesLisibles(page)
  await carteLisible(page)
  await capture(page, info, 'cuisine-200.png')
})

test('la bulle de Popote se lit sur la nuit : la fin qui bouge après un « Fait », puis la pause ; axe', async ({ page }, info) => {
  test.skip(info.project.name === 'pc', 'sur PC, l’écran est déjà partagé : cuisiner-pc.spec.ts')
  let ecran = cuisine()
  await simuleLApi(page, () => ecran)
  await page.goto(`/cuisiner/session/${ID}/cuisine`)
  await expect(page.getByRole('heading', { level: 2, name: /Émince finement les oignons/ })).toBeVisible()

  ecran = cuisine({ finishIn: 110 })
  await page.getByRole('button', { name: 'Fait', exact: true }).click()
  await expect(page.getByRole('status', { name: 'Popote' })).toHaveText(/^Fin vers .+ maintenant\.$/)
  await verifieLaPage(page)
  await bullesLisibles(page)
  await capture(page, info, 'cuisine-bulle.png')

  ecran = cuisine({ state: 'paused' })
  await page.reload()
  await expect(page.getByRole('button', { name: 'Reprendre' })).toBeVisible()
  await verifieLaPage(page)
  await bullesLisibles(page)
  await capture(page, info, 'cuisine-pause.png')
})
