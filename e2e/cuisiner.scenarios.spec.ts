import type { Browser, Locator, Page, TestInfo } from '@playwright/test'
import {
  connect,
  household,
  LEA,
  loosely,
  menuItem,
  menus,
  proposal,
  recipeId,
  retained,
  SAM,
  session,
  sessionId,
  shopping,
  titleOf,
} from './aides/cuisiner.ts'
import { expect, surveille, test } from './garde.ts'

// Les scénarios au clic du monde Cuisiner (spec § 20, critères 1 à 20), joués de bout en bout dans le navigateur contre la fausse API de
// `aides/cuisiner.ts`, aux réponses fixées. Les critères 3 (« Le dire ») et 5 à 7 (photo, texte collé, « avec mon frigo ») attendent leurs
// routes dans l'API : leurs écrans ne sont pas encore livrés.

test.use({ serviceWorkers: 'block' })

test('1. « Nouvelle session » ouvre la session à « Combien de parts ? »', async ({ page }) => {
  const unexpected: string[] = []
  await connect(page, SAM, household([]).handlers, unexpected)
  await page.goto('/cuisiner')
  await page.getByRole('button', { name: 'Nouvelle session' }).first().click()

  await expect(page).toHaveURL('/cuisiner/nouvelle')
  await expect(page.getByRole('group', { name: 'Combien de parts ?' })).toBeVisible()
  await expect(page.getByRole('button', { name: '10', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(unexpected).toEqual([])
})

const FIRST = proposal(0, [
  menuItem(1, 4, { code: 'with_stock', food_id: 'a90', food_name: 'épinards' }),
  menuItem(2, 4, { code: 'protein', grams: 40 }),
  menuItem(3, 2, { code: 'never_tried', minutes: 10 }),
])
const SECOND = proposal(1, [menuItem(4, 6, { code: 'quick', minutes: 25 }), menuItem(5, 4, { code: 'freezes_well' })])

const proposed = (page: Page) => page.getByRole('list', { name: 'Le menu proposé' }).getByRole('listitem')

test('2. 10 parts puis « Propose-moi » : un menu de 10 parts, une raison par recette, le résumé ; « Autre menu » en donne un autre ; les mêmes entrées, le même', async ({
  page,
}) => {
  const unexpected: string[] = []
  const api = household([])
  await connect(page, SAM, [...api.handlers, ...menus(api, [FIRST, SECOND])], unexpected)
  await page.goto('/cuisiner/nouvelle')
  await page.getByRole('button', { name: 'Propose-moi' }).click()

  await expect(proposed(page)).toHaveText([
    loosely(titleOf(1), '4 parts', 'Avec ce qui reste : épinards'),
    loosely(titleOf(2), '4 parts', '40 g de protéines par part'),
    loosely(titleOf(3), '2 parts', 'Jamais essayée'),
  ])
  await expect(page.getByRole('list', { name: 'Le menu en bref' }).getByRole('listitem')).toHaveText([
    '10 parts',
    loosely('1 h 50'),
    loosely('≈ 62 €'),
  ])

  await page.getByRole('button', { name: 'Autre menu' }).click()
  await expect(proposed(page)).toHaveText([
    loosely(titleOf(4), '6 parts', 'Prête en 25 min'),
    loosely(titleOf(5), '4 parts', 'Se congèle bien'),
  ])

  await page.reload()
  await expect(proposed(page)).toHaveText([loosely(titleOf(1)), loosely(titleOf(2)), loosely(titleOf(3))])
  expect(unexpected).toEqual([])
})

test('4. une fiche écrite pour 4, à 6 parts : les quantités par 1,5 ; retenue à 6 parts, le compteur gagne 6', async ({ page }) => {
  const unexpected: string[] = []
  const api = household([session(1)])
  await connect(page, SAM, api.handlers, unexpected)
  await page.goto(`/recettes/${recipeId(1)}`)
  const ingredients = page.getByRole('list', { name: 'Ingrédients' }).getByRole('listitem')
  await expect(ingredients).toHaveText([loosely('400 g'), loosely('250 g'), loosely('sel')])

  await page.getByRole('button', { name: 'Une part de plus' }).click()
  await page.getByRole('button', { name: 'Une part de plus' }).click()
  await expect(ingredients).toHaveText([loosely('600 g'), loosely('375 g'), loosely('sel')])
  await expect(page.getByRole('list', { name: 'En bref' })).toContainText(loosely('pour 6 parts'))

  await page.goto(`/cuisiner/session/${sessionId(1)}/menu`)
  await expect(page.getByText('0 / 10 parts')).toBeVisible()
  await page.getByRole('button', { name: `Ajouter « ${titleOf(1)} » au menu` }).click()
  await expect(page.getByText('4 / 10 parts')).toBeVisible()
  await page.getByRole('button', { name: `Une part de plus pour « ${titleOf(1)} »` }).click()
  await expect(page.getByText('5 / 10 parts')).toBeVisible()
  await page.getByRole('button', { name: `Une part de plus pour « ${titleOf(1)} »` }).click()
  await expect(page.getByText('6 / 10 parts')).toBeVisible()
  expect(api.find(sessionId(1))?.recipes).toEqual([expect.objectContaining({ recipe_id: recipeId(1), servings: 6, recipe_servings: 4 })])
  expect(unexpected).toEqual([])
})

/** Le téléphone de Léa : un second navigateur, de l'appareil du projet, sous la même garde. */
async function secondPhone(browser: Browser, info: TestInfo) {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, locale, timezoneId, baseURL } = info.project.use
  const context = await browser.newContext({
    viewport,
    userAgent,
    deviceScaleFactor,
    isMobile,
    hasTouch,
    locale,
    timezoneId,
    baseURL,
    serviceWorkers: 'block',
  })
  const page = await context.newPage()
  return { context, page, problems: await surveille(page) }
}

const box = (page: Page, name: string) => page.getByRole('checkbox', { name, exact: true })
const lineRow = (page: Page, name: string) => page.getByRole('listitem').filter({ has: box(page, name) })
const aisle = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const bubbleSaying = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text })

/** Glisser la ligne au doigt, de `dx` pixels : le geste du téléphone, que la souris ne fait pas. */
async function swipe(row: Locator, dx: number) {
  const { x, y, width, height } = (await row.boundingBox())!
  const at = (clientX: number) => ({ pointerType: 'touch', pointerId: 1, isPrimary: true, clientX, clientY: y + height / 2 })
  await row.dispatchEvent('pointerdown', at(x + width / 2))
  await row.dispatchEvent('pointermove', at(x + width / 2 + dx))
  await row.dispatchEvent('pointerup', at(x + width / 2 + dx))
}

test('8. un menu validé : la liste existe sans autre geste, le placard dans « Déjà chez toi » ; retirer une recette retire ses articles pas encore pris', async ({
  page,
}) => {
  const unexpected: string[] = []
  const api = household([])
  await connect(page, SAM, [...api.handlers, ...menus(api, [FIRST]), ...shopping(api)], unexpected)
  await page.goto('/cuisiner/nouvelle')
  await page.getByRole('button', { name: 'Propose-moi' }).click()
  await page.getByRole('button', { name: 'Ça me va' }).click()

  await expect(page).toHaveURL('/courses')
  const both = `${titleOf(1)} + ${titleOf(2)}`
  await expect(aisle(page, 'Fruits et légumes').getByRole('listitem')).toHaveText([
    loosely('Épinards', '600 g', both),
    loosely('Courge butternut', '800 g', titleOf(3)),
  ])
  await expect(aisle(page, 'Frais').getByRole('listitem')).toHaveText([loosely('Ricotta', '250 g', titleOf(1))])
  await expect(aisle(page, 'Épicerie salée').getByRole('listitem')).toHaveText([
    loosely('Pâtes à lasagnes'),
    loosely('Pois chiches'),
    loosely('Muscade'),
  ])
  const atHome = page.getByRole('region', { name: '1 ingrédient déjà chez toi' })
  await atHome.getByRole('button', { name: 'Voir' }).click()
  await expect(atHome.getByRole('listitem')).toHaveText([loosely('Lait de coco', 'tu en as 40 cl')])

  await box(page, 'Pâtes à lasagnes').click()
  await expect(box(page, 'Pâtes à lasagnes')).toBeChecked()
  await swipe(lineRow(page, 'Ricotta'), 120)
  const question = page.getByRole('dialog', { name: `Sans ricotta, pas de ${titleOf(1).toLowerCase()}.` })
  await expect(question).toContainText('Je les enlève du menu ?')
  await question.getByRole('button', { name: 'Oui' }).click()

  await expect(box(page, 'Ricotta')).toHaveCount(0)
  await expect(aisle(page, 'Fruits et légumes').getByRole('listitem')).toHaveText([
    loosely('Épinards', '200 g', titleOf(2)),
    loosely('Courge butternut'),
  ])
  await expect(box(page, 'Pâtes à lasagnes')).toBeChecked()
  expect(api.all()[0]?.recipes.map((recipe) => recipe.recipe_id)).toEqual([recipeId(2), recipeId(3)])
  expect(unexpected).toEqual([])
})

/** Une session en courses pour `recipes` (rang et parts), seule du foyer. */
const inShopping = (...recipes: [number, number][]) =>
  household([session(1, { state: 'shopping', recipes: recipes.map(([rank, servings]) => retained(rank, servings)) })])

test('9. Léa coche un article sur son téléphone : il se coche sur celui de Sam, avec son initiale', async ({ page, browser }, info) => {
  const unexpected: string[] = []
  const api = inShopping([1, 4])
  const list = shopping(api)
  const lea = await secondPhone(browser, info)
  await connect(page, SAM, [...api.handlers, ...list], unexpected)
  await connect(lea.page, LEA, [...api.handlers, ...list], unexpected)
  await page.goto('/courses')
  await lea.page.goto('/courses')
  await expect(box(page, 'Ricotta')).not.toBeChecked()

  await box(lea.page, 'Ricotta').click()
  await expect(box(lea.page, 'Ricotta')).toBeChecked()
  await expect(box(lea.page, 'Ricotta')).not.toHaveAccessibleDescription(/coché par/)

  // Sans un geste de Sam : son téléphone relit la liste toutes les quinze secondes.
  await expect(box(page, 'Ricotta')).toBeChecked({ timeout: 20_000 })
  await expect(box(page, 'Ricotta')).toHaveAccessibleDescription(loosely('coché par Léa'))
  await expect(lineRow(page, 'Ricotta').getByText('L', { exact: true })).toBeVisible()
  await expect(page.getByText('Léa est au rayon frais')).toBeVisible()
  await lea.context.close()
  expect(lea.problems).toEqual([])
  expect(unexpected).toEqual([])
})

test('10. « Épinards » glissé sur « Pas trouvé », « Remplacer » puis « D’accord » : la ligne devient le remplaçant, dans son rayon', async ({
  page,
}) => {
  const unexpected: string[] = []
  const api = inShopping([1, 4])
  await connect(page, SAM, [...api.handlers, ...shopping(api)], unexpected)
  await page.goto('/courses')

  await swipe(lineRow(page, 'Épinards'), -120)
  const notFound = page.getByRole('dialog', { name: 'Pas d’épinards ?' })
  await notFound.getByRole('button', { name: 'Remplacer' }).click()
  await expect(notFound).toContainText(loosely('Épinards surgelés, 400 g : ça marche pareil.'))
  await notFound.getByRole('button', { name: 'D’accord' }).click()

  await expect(aisle(page, 'Surgelés').getByRole('listitem')).toHaveText([loosely('Épinards surgelés', '400 g', titleOf(1))])
  await expect(aisle(page, 'Fruits et légumes')).toHaveCount(0)
  expect(unexpected).toEqual([])
})

const CURRY_AND_GRATIN: [number, number][] = [
  [2, 4],
  [3, 2],
]

/** Coche ces articles, un à un, chacun attendu coché avant le suivant. */
async function check(page: Page, ...names: string[]) {
  for (const name of names) {
    await box(page, name).click()
    await expect(box(page, name)).toBeChecked()
  }
}

/** « J'ai fini » : la feuille dit ce qui reste, la personne choisit. */
async function finish(page: Page, left: string, choice: string) {
  await page.getByRole('button', { name: 'J’ai fini' }).click()
  const sheet = page.getByRole('dialog', { name: left })
  await expect(sheet).toContainText('On en fait quoi ?')
  await sheet.getByRole('button', { name: choice }).click()
}

/** La carte de la session à l'accueil du monde Cuisiner dit son état. */
async function expectSessionState(page: Page, state: string) {
  await page.goto('/cuisiner')
  await expect(page.getByRole('list', { name: 'Les sessions ouvertes' }).getByRole('listitem')).toContainText([state])
}

test('11. le dernier article coché : la session est prête', async ({ page }) => {
  const unexpected: string[] = []
  const api = inShopping(...CURRY_AND_GRATIN)
  await connect(page, SAM, [...api.handlers, ...shopping(api)], unexpected)
  await page.goto('/courses')

  await check(page, 'Épinards', 'Courge butternut', 'Pois chiches')
  expect(api.find(sessionId(1))?.state).toBe('shopping')
  await check(page, 'Muscade')
  await expect(bubbleSaying(page, 'Tout est là !')).toHaveText('Tout est là ! On cuisine quand tu veux.')
  await expectSessionState(page, 'Prête')
  expect(unexpected).toEqual([])
})

test('11. « J’ai fini » puis « Je repasserai » : la session est prête, les articles restants restent sur la liste', async ({ page }) => {
  const unexpected: string[] = []
  const api = inShopping(...CURRY_AND_GRATIN)
  await connect(page, SAM, [...api.handlers, ...shopping(api)], unexpected)
  await page.goto('/courses')

  await check(page, 'Épinards', 'Pois chiches')
  await finish(page, 'Il en reste 2.', 'Je repasserai')
  await expect(bubbleSaying(page, 'On peut cuisiner !')).toHaveText('On peut cuisiner ! 2 articles restent sur ta liste.')
  await expect(box(page, 'Courge butternut')).toHaveAccessibleDescription(loosely('à reprendre'))
  await expect(box(page, 'Muscade')).toHaveAccessibleDescription(loosely('à reprendre'))
  expect(api.find(sessionId(1))?.state).toBe('ready')
  await page.reload()
  await expect(box(page, 'Courge butternut')).not.toBeChecked()
  await expect(box(page, 'Muscade')).not.toBeChecked()
  await expectSessionState(page, 'Prête')
  expect(unexpected).toEqual([])
})

test('11. « J’ai fini » avec un article mineur non pris, puis « Enlève-les » : il quitte la liste, la session est prête', async ({
  page,
}) => {
  const unexpected: string[] = []
  const api = inShopping(...CURRY_AND_GRATIN)
  await connect(page, SAM, [...api.handlers, ...shopping(api)], unexpected)
  await page.goto('/courses')

  await check(page, 'Épinards', 'Courge butternut', 'Pois chiches')
  await finish(page, 'Il en reste 1 : muscade.', 'Enlève-les')
  await expect(bubbleSaying(page, 'On peut cuisiner !')).toHaveText('On peut cuisiner !')
  await expect(box(page, 'Muscade')).toHaveCount(0)
  await expectSessionState(page, 'Prête')
  expect(unexpected).toEqual([])
})

test('11. « J’ai fini » avec un ingrédient qui compte, puis « Enlève-les » : la question du § 9.4 est posée avant', async ({ page }) => {
  const unexpected: string[] = []
  const api = inShopping(...CURRY_AND_GRATIN)
  await connect(page, SAM, [...api.handlers, ...shopping(api)], unexpected)
  await page.goto('/courses')

  await check(page, 'Épinards', 'Pois chiches')
  await finish(page, 'Il en reste 2.', 'Enlève-les')
  const question = page.getByRole('dialog', { name: `Sans courge butternut, pas de ${titleOf(3).toLowerCase()}.` })
  await expect(question).toContainText('Je les enlève du menu ?')
  await expect(box(page, 'Muscade')).toHaveCount(0)
  expect(api.find(sessionId(1))?.state).toBe('shopping')

  await question.getByRole('button', { name: 'Non, j’en ai' }).click()
  await expect(bubbleSaying(page, 'Tout est là !')).toBeVisible()
  await expect(page.getByRole('region', { name: '2 ingrédients déjà chez toi' })).toBeVisible()
  await expectSessionState(page, 'Prête')
  expect(unexpected).toEqual([])
})
