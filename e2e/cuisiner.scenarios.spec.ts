import type { Locator, Page } from '@playwright/test'
import { http } from 'msw'
import {
  API,
  connect,
  household,
  LEA,
  loosely,
  menuItem,
  menus,
  problem,
  proposal,
  recipeId,
  retained,
  SAM,
  session,
  sessionId,
  shopping,
  titleOf,
} from './aides/cuisiner.ts'
import { dressingAndStoring } from './aides/dresser-et-ranger.ts'
import {
  alarm,
  box,
  bubbleSaying,
  cardSaying,
  check,
  containerWeights,
  dressingCard,
  EXAMPLE,
  HOB_TIMER,
  inKitchen,
  kitchenOf,
  lineRow,
  OVEN_TIMER,
  ring,
  secondPhone,
  storingOf,
  sum,
  swipe,
  timers,
  toStore,
} from './aides/ecrans-cuisiner.ts'
import { COOK, kitchen, network, plan, STEPS } from './aides/plan-et-cuisine.ts'
import { expect, expectNoHorizontalScroll, test } from './garde.ts'

// Les scénarios au clic du monde Cuisiner (spec § 20, critères 1 à 20), joués de bout en bout dans le navigateur contre la fausse API de
// `aides/cuisiner.ts`, aux réponses fixées. Les critères 3 (« Le dire ») et 5 à 7 (photo, texte collé, « avec mon frigo ») attendent leurs
// routes dans l'API : leurs écrans ne sont pas encore livrés.

test.use({ serviceWorkers: 'block' })

test('1. « Nouvelle session » ouvre la session à « Combien de parts ? »', async ({ page }) => {
  const unexpected: string[] = []
  await connect(page, SAM, household([]).handlers, unexpected)
  await page.goto('/cuisiner')
  await page.getByRole('button', { name: 'Nouvelle session' }).click()

  await expect(page).toHaveURL('/cuisiner/nouvelle')
  await expect(page.getByRole('group', { name: 'Combien de parts ?' })).toBeVisible()
  await expect(page.getByRole('button', { name: '10', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(unexpected).toEqual([])
})

test('« Combien de parts ? » au clavier, un menu déjà ouvert : « Propose-moi » ou « Je choisis » remplacé, le focus va à « Je le reprends »', async ({ page, problemes }) => {
  const unexpected: string[] = []
  const menuOpen = http.post(`${API}/cooking-sessions`, () => problem(409, 'session_au_menu_existe', { id: sessionId(1) }))
  await connect(page, SAM, [menuOpen, ...household([session(1)]).handlers], unexpected)

  for (const name of ['Propose-moi', 'Je choisis']) {
    await page.goto('/cuisiner/nouvelle')
    await page.getByRole('button', { name }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('link', { name: 'Je le reprends' }), name).toBeFocused()
  }
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 409/), expect.stringMatching(/status of 409/)])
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

/** Les lignes qu'occupe le texte de l'élément, mesurées dans la page. */
const linesOf = (element: Locator) =>
  element.evaluate((node) => {
    const range = document.createRange()
    range.selectNodeContents(node)
    return new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.bottom))).size
  })

test('le menu proposé à 390 px : un long titre tient en deux lignes, les parts en une, la raison en deux au plus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 })
  const unexpected: string[] = []
  const api = household([])
  const long = {
    ...menuItem(1, 4, { code: 'with_stock', food_id: 'a91', food_name: 'Huile ou graisse de coco (coprah), raffinée' }),
    title: 'Poke bowl maison simple au saumon, avocat et riz',
  }
  await connect(page, SAM, [...api.handlers, ...menus(api, [proposal(0, [long, menuItem(2, 3, { code: 'quick', minutes: 25 })])])], unexpected)
  await page.goto('/cuisiner/nouvelle')
  await page.getByRole('button', { name: 'Propose-moi' }).click()

  const card = proposed(page).first()
  await expect(card).toContainText('Avec ce qui reste : huile ou graisse de coco (coprah), raffinée')
  expect(await linesOf(card.getByRole('link', { name: long.title })), 'le titre').toBeLessThanOrEqual(2)
  expect(await linesOf(card.getByText('4 parts', { exact: true })), 'les parts').toBe(1)
  expect(await linesOf(card.getByText(/^Avec ce qui reste/)), 'la raison').toBeLessThanOrEqual(2)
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

test('le menu au clavier : le focus ne tombe jamais sur la page quand « Une part de moins » retire une recette, ni quand « + » la retient', async ({
  page,
}) => {
  const unexpected: string[] = []
  const api = household([session(1, { recipes: [retained(1, 1), retained(2, 1), retained(5, 1)], retained_servings: 3 })])
  await connect(page, SAM, api.handlers, unexpected)
  await page.goto(`/cuisiner/session/${sessionId(1)}/menu`)
  const fewer = (rank: number) => page.getByRole('button', { name: `Une part de moins pour « ${titleOf(rank)} »` })
  const onMenu = page.getByRole('list', { name: 'Au menu' }).getByRole('listitem')
  await expect(onMenu).toHaveCount(3)

  await fewer(2).focus()
  await page.keyboard.press('Enter')
  await expect(onMenu).toHaveCount(2)
  await expect(fewer(5)).toBeFocused()

  await page.keyboard.press('Enter')
  await expect(onMenu).toHaveCount(1)
  await expect(fewer(1)).toBeFocused()

  await page.keyboard.press('Enter')
  await expect(page.getByText('0 / 10 parts')).toBeFocused()

  await page.getByRole('button', { name: `Ajouter « ${titleOf(1)} » au menu` }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('article').filter({ has: page.getByRole('link', { name: titleOf(1) }) }).getByText('Retenue · 4 parts')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: titleOf(2) })).toBeFocused()
  expect(unexpected).toEqual([])
})

const aisle = (page: Page, name: string) => page.getByRole('region', { name, exact: true })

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
  await expect(question).toContainText('Je l’enlève du menu ?')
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

test('9. le téléphone de Sam à l’heure du 1er janvier 2027 dit quand même « Léa est au rayon frais » : le quart d’heure se compte à l’heure du serveur', async ({
  page,
  browser,
}, info) => {
  const unexpected: string[] = []
  const api = inShopping([1, 4])
  const list = shopping(api)
  const lea = await secondPhone(browser, info)
  await connect(page, SAM, [...api.handlers, ...list], unexpected)
  await connect(lea.page, LEA, [...api.handlers, ...list], unexpected)
  await page.clock.setFixedTime(new Date('2027-01-01T10:00:00Z'))
  await page.goto('/courses')
  await lea.page.goto('/courses')

  await box(lea.page, 'Ricotta').click()
  await expect(box(lea.page, 'Ricotta')).toBeChecked()

  await expect(box(page, 'Ricotta')).toBeChecked({ timeout: 20_000 })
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

test('11. « J’ai fini » avec un article mineur non pris, puis « On l’enlève » : il quitte la liste, la session est prête', async ({
  page,
}) => {
  const unexpected: string[] = []
  const api = inShopping(...CURRY_AND_GRATIN)
  await connect(page, SAM, [...api.handlers, ...shopping(api)], unexpected)
  await page.goto('/courses')

  await check(page, 'Épinards', 'Courge butternut', 'Pois chiches')
  await finish(page, 'Il en reste 1 : muscade.', 'On l’enlève')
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
  await expect(question).toContainText('Je l’enlève du menu ?')
  await expect(box(page, 'Muscade')).toHaveCount(0)
  expect(api.find(sessionId(1))?.state).toBe('shopping')

  await question.getByRole('button', { name: 'Non, j’en ai' }).click()
  await expect(bubbleSaying(page, 'Tout est là !')).toBeVisible()
  await expect(page.getByRole('region', { name: '2 ingrédients déjà chez toi' })).toBeVisible()
  await expectSessionState(page, 'Prête')
  expect(unexpected).toEqual([])
})

const cooks = (page: Page) => page.getByRole('region', { name: 'Les cuisiniers' })

test('à 390 px, un invité au prénom de 40 lettres sans espace (la limite du champ) : sa pastille passe à la ligne et tient dans sa section, « × » compris', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const unexpected: string[] = []
  const api = household([session(1, { state: 'ready', recipes: EXAMPLE })])
  await connect(page, SAM, [...api.handlers, ...plan(api, sessionId(1)).handlers], unexpected)
  await page.goto(`/cuisiner/session/${sessionId(1)}/plan`)
  const name = 'Anastasia'.repeat(5).slice(0, 40)

  await cooks(page).getByRole('button', { name: 'Quelqu’un d’autre' }).click()
  const sheet = page.getByRole('dialog', { name: 'Quelqu’un d’autre' })
  await sheet.getByRole('textbox', { name: 'Son prénom' }).fill(name)
  await sheet.getByRole('button', { name: 'Ajouter' }).click()
  await expect(sheet).toBeHidden()

  const pill = cooks(page).getByRole('button', { name: `Retirer ${name}` })
  const right = async (target: Locator) => {
    const edges = await target.boundingBox()
    return edges!.x + edges!.width
  }
  expect(await right(pill), 'la pastille').toBeLessThanOrEqual(await right(cooks(page)))
  expect(await right(pill.locator('svg')), 'le « × »').toBeLessThanOrEqual(await right(pill))
  await expectNoHorizontalScroll(page)
  expect(unexpected).toEqual([])
})

test('12 et 13. le plan de l’exemple : plus court que l’une après l’autre, sa frise ; Léa éteinte, il est refait pour un cuisinier, plus long ; rallumée, le même plan qu’avant', async ({ page }) => {
  const unexpected: string[] = []
  const api = household([session(1, { state: 'ready', recipes: EXAMPLE })])
  const planned = plan(api, sessionId(1))
  await connect(page, SAM, [...api.handlers, ...planned.handlers], unexpected)
  await page.goto(`/cuisiner/session/${sessionId(1)}/plan`)
  await page.getByRole('button', { name: 'Préparer le plan' }).click()

  await expect(bubbleSaying(page, 'à deux')).toHaveText(loosely('1 h 10 à deux, au lieu de 2 h 15 l’une après l’autre.'))
  const bricks = page.getByRole('list', { name: 'Les étapes, dans l’ordre' }).getByRole('button')
  await expect(bricks).toHaveCount(7)
  // Le numéro de chaque brique, et de sa copie sur la ligne d'un appareil, se lit en entier, ni coupé, ni caché par une autre
  // brique : c'est lui qui les distingue. La frise défile quand il le faut : chaque numéro est d'abord amené sous les yeux.
  const shownBricks = page.getByRole('region', { name: 'La frise' }).locator('ol > li > button, [aria-hidden="true"] > div > button')
  const hiddenRanks = () =>
    shownBricks.evaluateAll((all) =>
      all
        .filter((brick) => {
          brick.firstElementChild!.scrollIntoView({ block: 'center', inline: 'center' })
          const rank = brick.firstElementChild!.getBoundingClientRect()
          const middle = rank.top + rank.height / 2
          const inside = rank.right <= brick.getBoundingClientRect().right - brick.clientLeft
          return !inside || [rank.left + 1, rank.right - 1].some((x) => !brick.contains(document.elementFromPoint(x, middle)))
        })
        .map((brick) => brick.textContent),
    )
  await expect.poll(hiddenRanks).toEqual([])
  const [together] = planned.versions()

  await cooks(page).getByRole('button', { name: 'Léa' }).click()
  await expect(bubbleSaying(page, 'Seul')).toHaveText(loosely('Seul : 1 h 45, au lieu de 2 h 15 l’une après l’autre.'))
  await expect(cooks(page).getByRole('button', { name: 'Léa' })).toHaveAttribute('aria-pressed', 'false')

  await cooks(page).getByRole('button', { name: 'Léa' }).click()
  await expect(bubbleSaying(page, 'à deux')).toHaveText(loosely('1 h 10 à deux, au lieu de 2 h 15 l’une après l’autre.'))
  expect(planned.versions()).toEqual([together, expect.not.stringMatching(together!)])
  expect(unexpected).toEqual([])
})

test('14. « Fait » : la carte suivante arrive et l’anneau avance ; « Annuler » dans les 10 secondes remet l’étape', async ({ page }) => {
  const unexpected: string[] = []
  const api = inKitchen()
  const cooking = kitchen(sessionId(1), { [COOK.sam]: [STEPS.onions, STEPS.spices], [COOK.lea]: [STEPS.assemble] })
  await connect(page, SAM, [...api.handlers, ...cooking.handlers], unexpected)
  await page.goto(kitchenOf(sessionId(1)))
  await expect(cardSaying(page, STEPS.onions.text)).toBeVisible()
  await expect(ring(page, 0, 3)).toBeAttached()

  await page.getByRole('button', { name: 'Fait', exact: true }).click()
  await expect(cardSaying(page, STEPS.spices.text)).toBeVisible()
  await expect(ring(page, 1, 3)).toBeAttached()

  await page.getByRole('button', { name: 'Annuler', exact: true }).click()
  await expect(bubbleSaying(page, 'annulé')).toHaveText('Ton « Fait » est annulé.')
  await expect(cardSaying(page, STEPS.onions.text)).toBeVisible()
  await expect(ring(page, 0, 3)).toBeAttached()
  expect(unexpected).toEqual([])
})

test('15. Sam finit « Enfourne les lasagnes » : un minuteur de 35 minutes sur les deux téléphones ; à zéro il sonne sur les deux ; « Sorti » sur l’un l’arrête sur l’autre', async ({
  page,
  browser,
}, info) => {
  const unexpected: string[] = []
  const api = inKitchen()
  // Les 35 minutes passent d'un coup sur l'horloge simulée des deux navigateurs, et du même coup pour la fausse API : sa lecture suivante
  // (une `200` entière sous WebKit, qui ne voit pas la `304`) dit l'heure d'après.
  let skipped = 0
  const cooking = kitchen(
    sessionId(1),
    { [COOK.sam]: [STEPS.bake, STEPS.onions], [COOK.lea]: [STEPS.assemble] },
    { now: () => Date.now() + skipped },
  )
  const lea = await secondPhone(browser, info)
  await connect(page, SAM, [...api.handlers, ...cooking.handlers], unexpected)
  await connect(lea.page, LEA, [...api.handlers, ...cooking.handlers], unexpected)
  await page.clock.install()
  await lea.page.clock.install()
  await page.goto(kitchenOf(sessionId(1)))
  await lea.page.goto(kitchenOf(sessionId(1)))

  await page.getByRole('button', { name: 'Fait', exact: true }).click()
  for (const phone of [page, lea.page]) {
    await expect(timers(phone)).toHaveCount(1)
    await expect(timers(phone)).toContainText(OVEN_TIMER)
    await expect(timers(phone)).toContainText(/3[45]:\d\d/)
  }

  skipped += 35 * 60_000
  await page.clock.fastForward('35:00')
  await lea.page.clock.fastForward('35:00')
  await expect(alarm(page)).toContainText(`Sors « ${titleOf(1)} » du four.`)
  await expect(alarm(lea.page)).toContainText(`Sors « ${titleOf(1)} » du four.`)

  await alarm(page)
    .getByRole('button', { name: `Sorti, ${OVEN_TIMER}` })
    .click()
  await expect(alarm(page)).toBeHidden()
  await expect(alarm(lea.page)).toBeHidden()
  await expect(timers(lea.page)).toHaveCount(0)
  await lea.context.close()
  expect(lea.problems).toEqual([])
  expect(unexpected).toEqual([])
})

test('16. Léa s’en va : le plan est refait pour Sam seul, l’heure de fin est redite, l’étape commencée ne bouge pas', async ({ page }) => {
  const unexpected: string[] = []
  const api = inKitchen()
  const cooking = kitchen(sessionId(1), { [COOK.sam]: [STEPS.onions, STEPS.spices], [COOK.lea]: [STEPS.assemble, STEPS.parmesan] })
  await connect(page, SAM, [...api.handlers, ...cooking.handlers, ...plan(api, sessionId(1)).handlers], unexpected)
  await page.goto(kitchenOf(sessionId(1)))
  await expect(page.getByText('Fin vers 11 h 35', { exact: true })).toBeVisible()
  // Ce que fait Léa : une ligne au téléphone, sa carte sur un grand écran (et non sa phrase pour le lecteur d'écran, « À Léa : … »).
  await expect(page.getByText(/^(Léa\s: )?Monte les lasagnes\.$/)).toBeVisible()

  await page.getByRole('button', { name: 'Plus d’actions' }).click()
  await page.getByRole('dialog', { name: 'En cuisine' }).getByRole('button', { name: 'Léa s’en va' }).click()
  await expect(bubbleSaying(page, 'Léa s’en va ?')).toHaveText('Léa s’en va ? Je refais le plan pour toi seul. Fin vers 12 h 10.')
  await expect(page.getByText('Fin vers 12 h 10', { exact: true })).toBeVisible()
  await expect(cardSaying(page, STEPS.onions.text)).toBeVisible()
  await expect(page.getByText(STEPS.assemble.text)).toHaveCount(0)
  expect(unexpected).toEqual([])
})

test('17. Sam et Léa touchent la même étape : Léa l’obtient, Sam lit « Léa l’a déjà prise. »', async ({
  page,
  browser,
  problemes,
}, info) => {
  const unexpected: string[] = []
  const api = inKitchen()
  const cooking = kitchen(sessionId(1), { [COOK.sam]: [STEPS.onions], [COOK.lea]: [STEPS.assemble, STEPS.parmesan] })
  const lea = await secondPhone(browser, info)
  await connect(page, SAM, [...api.handlers, ...cooking.handlers], unexpected)
  await connect(lea.page, LEA, [...api.handlers, ...cooking.handlers], unexpected)
  await page.goto(kitchenOf(sessionId(1)))
  await lea.page.goto(kitchenOf(sessionId(1)))
  // La prise de Sam part au même instant que le « Fait » de Léa, et arrive après lui.
  let arrive = () => {}
  const arrived = new Promise<void>((resolve) => (arrive = resolve))
  await page.route('**/claims', async (route) => {
    await arrived
    await route.fallback()
  })

  await page.getByRole('button', { name: 'Aider Léa' }).click()
  await page.getByRole('dialog', { name: 'Aider Léa' }).getByRole('button', { name: STEPS.parmesan.text }).click()
  await lea.page.getByRole('button', { name: 'Fait', exact: true }).click()
  await expect(cardSaying(lea.page, STEPS.parmesan.text)).toBeVisible()
  arrive()

  await expect(bubbleSaying(page, 'déjà prise')).toHaveText('Léa l’a déjà prise.')
  await expect(cardSaying(page, STEPS.onions.text)).toBeVisible()
  await expect(cardSaying(lea.page, STEPS.parmesan.text)).toBeVisible()
  await lea.context.close()
  expect(lea.problems).toEqual([])
  expect(unexpected).toEqual([])
  // Le navigateur journalise lui-même le `409 etape_deja_prise` de la prise arrivée trop tard : c'est le seul message admis.
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 409/)])
})

test('18. sans réseau, les minuteurs restent et l’alarme s’affiche ; « Retiré » et « + 5 min » partent au retour du réseau à l’heure de l’appui, et le minuteur rallongé finit à l’heure affichée', async ({
  page,
}) => {
  const unexpected: string[] = []
  const api = inKitchen()
  // Le temps passe d'un coup dans le navigateur, et du même coup pour la fausse API.
  let skipped = 0
  const pass = async (minutes: number) => {
    skipped += minutes * 60_000
    await page.clock.fastForward(minutes * 60_000)
  }
  const cooking = kitchen(
    sessionId(1),
    { [COOK.sam]: [STEPS.bake, STEPS.simmer, STEPS.onions], [COOK.lea]: [STEPS.assemble] },
    { now: () => Date.now() + skipped },
  )
  await connect(page, SAM, [...api.handlers, ...cooking.handlers], unexpected)
  const line = await network(page)
  await page.clock.install()
  await page.goto(kitchenOf(sessionId(1)))
  await page.getByRole('button', { name: 'Fait', exact: true }).click()
  await expect(cardSaying(page, STEPS.simmer.text)).toBeVisible()
  await page.getByRole('button', { name: 'Fait', exact: true }).click()
  await expect(cardSaying(page, STEPS.onions.text)).toBeVisible()
  await expect(timers(page)).toHaveCount(2)

  await line.cut()
  await expect(page.getByRole('status').filter({ hasText: 'Pas de réseau.' })).toContainText(
    'Écran verrouillé, aucune alarme ne sonne sans réseau.',
  )
  await expect(cardSaying(page, STEPS.onions.text)).toBeVisible()
  await expect(timers(page)).toHaveCount(2)
  await pass(25)
  await expect(alarm(page)).toContainText(`Retire « ${titleOf(2)} » du feu.`)
  await alarm(page)
    .getByRole('button', { name: `Retiré, ${HOB_TIMER}` })
    .click()
  await expect(alarm(page)).toBeHidden()
  await expect(timers(page).filter({ hasText: HOB_TIMER })).toContainText('En attente.')

  await pass(10)
  await alarm(page)
    .getByRole('button', { name: `+ 5 min, ${OVEN_TIMER}` })
    .click()
  await expect(alarm(page)).toBeHidden()
  const oven = timers(page).filter({ hasText: OVEN_TIMER })
  await expect(oven).toContainText('En attente.')
  await expect(oven.locator('time')).toHaveText(/^[45]:\d\d$/)
  expect(cooking.received.map(({ kind }) => kind)).toEqual(['done', 'done'])

  await line.restore()
  await expect(timers(page)).toHaveCount(1)
  await expect(oven).not.toContainText('En attente.')
  await expect(oven.locator('time')).toHaveText(/^[45]:\d\d$/)
  const [out, plus5] = cooking.received.slice(2)
  expect(out).toMatchObject({ kind: 'out', target: `t-${STEPS.simmer.id}` })
  expect(plus5).toMatchObject({ kind: 'plus5', target: `t-${STEPS.bake.id}` })
  // « Retiré » a été touché 10 minutes avant « + 5 min » : l'API reçoit les deux au retour, chacun à l'heure de son appui.
  expect(plus5!.pressedAt - out!.pressedAt).toBeGreaterThanOrEqual(10 * 60_000)
  expect(out!.receivedAt - out!.pressedAt).toBeGreaterThanOrEqual(10 * 60_000)
  expect(unexpected).toEqual([])
})

test('19. Sam pèse le plat à 1 180 g : les poids des barquettes changent et leur somme fait 1 180 g', async ({ page }) => {
  const unexpected: string[] = []
  const api = toStore()
  const end = dressingAndStoring(api, sessionId(1))
  await connect(page, SAM, [...api.handlers, ...end.handlers], unexpected)
  await page.goto(storingOf(sessionId(1)))
  const lasagna = dressingCard(page, 1)
  await expect(lasagna.getByRole('heading', { level: 2 })).toHaveText(`${titleOf(1)} · 6 barquettes`)
  await expect(lasagna.getByRole('paragraph').first()).toContainText('estimé')
  const estimated = await containerWeights(lasagna)
  expect(estimated).toHaveLength(6)

  await lasagna.getByRole('button', { name: 'Peser le plat' }).click()
  await lasagna.getByRole('textbox', { name: 'cuit, sans son récipient' }).fill('1180')
  await lasagna.getByRole('button', { name: 'C’est pesé' }).click()
  await expect(bubbleSaying(page, 'Pesé !')).toHaveText('Pesé ! Les poids sont justes maintenant.')
  await expect(lasagna.getByRole('paragraph').first()).toContainText('pesé')
  const weighed = await containerWeights(lasagna)
  expect(weighed).toHaveLength(6)
  expect(weighed).not.toEqual(estimated)
  expect(sum(weighed)).toBe(1180)
  expect(unexpected).toEqual([])
})

test('le partage au clavier : « Une de moins pour Sam » jusqu’à zéro garde le focus, et ne descend pas plus bas', async ({ page }) => {
  const unexpected: string[] = []
  const api = toStore()
  const end = dressingAndStoring(api, sessionId(1))
  await connect(page, SAM, [...api.handlers, ...end.handlers], unexpected)
  await page.goto(storingOf(sessionId(1)))
  await dressingCard(page, 1).getByRole('button', { name: 'Changer le partage' }).click()
  const sheet = page.getByRole('dialog', { name: 'Combien pour chacun\u202f?' })
  const fewer = sheet.getByRole('button', { name: 'Une de moins pour Sam' })
  await fewer.focus()
  for (let pressed = 0; pressed < 6; pressed += 1) await page.keyboard.press('Enter')
  await expect(fewer).toBeFocused()
  await expect(fewer).toHaveAttribute('aria-disabled', 'true')
  const total = await sheet.getByRole('status').textContent()
  await page.keyboard.press('Enter')
  await expect(sheet.getByRole('status')).toHaveText(total!)
  await expect(fewer).toBeFocused()
  expect(unexpected).toEqual([])
})

test('20. Sam touche « Tout ranger » deux fois, et la première réponse se perd : 10 barquettes existent, pas 20 ; le placard a baissé une seule fois', async ({
  page,
  problemes,
  browserName,
}) => {
  const unexpected: string[] = []
  const api = toStore()
  const end = dressingAndStoring(api, sessionId(1), { loseFirstAnswer: true })
  await connect(page, SAM, [...api.handlers, ...end.handlers], unexpected)
  await page.goto(storingOf(sessionId(1)))
  await expect(page.getByText('4 au frigo, 6 au congélateur.')).toBeVisible()

  await page.getByRole('button', { name: 'Tout ranger' }).dblclick()
  await expect(page.getByText('10 parts rangées !')).toBeVisible()
  expect(end.stored()).toHaveLength(10)
  expect(end.pantryWithdrawals()).toBe(1)
  // La réponse perdue se renvoie sous la même clé : l'API rend les barquettes déjà rangées au lieu d'en ranger d'autres.
  expect(end.storages.length).toBeGreaterThan(1)
  expect(new Set(end.storages.map(({ key }) => key)).size).toBe(1)
  expect(new Set(end.storages.map(({ idempotencyKey }) => idempotencyKey)).size).toBe(1)
  // Chromium note la connexion coupée dans la console ; WebKit, rien.
  expect(problemes.splice(0)).toEqual(browserName === 'webkit' ? [] : [expect.stringMatching(/ERR_CONNECTION_RESET/)])
  expect(unexpected).toEqual([])
})

test('« Cuit le » : chaque jour tient sur une ligne, sans sortir de sa rangée, à 390 px comme à 320 px', async ({ page }) => {
  const unexpected: string[] = []
  const api = toStore()
  const end = dressingAndStoring(api, sessionId(1))
  await connect(page, SAM, [...api.handlers, ...end.handlers], unexpected)
  await page.goto(storingOf(sessionId(1)))
  const days = page.getByRole('group', { name: 'Cuit le' }).locator('label')
  await expect(days).toHaveText(['Aujourd’hui', 'Hier', 'Avant-\u2060hier', /^\p{Lu}\p{Ll}+$/u])

  // Les lignes du texte de chaque pastille (une par hauteur de ses boîtes), et si elle sort de sa rangée.
  const layout = () =>
    days.evaluateAll((labels) =>
      labels.map((label) => {
        const range = document.createRange()
        range.selectNodeContents(label.lastChild!)
        const row = label.parentElement!.getBoundingClientRect()
        const box = label.getBoundingClientRect()
        return {
          lines: new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size,
          inside: box.left >= row.left - 0.5 && box.right <= row.right + 0.5,
        }
      }),
    )
  expect(await layout()).toEqual(Array(4).fill({ lines: 1, inside: true }))
  await page.setViewportSize({ width: 320, height: 640 })
  expect(await layout()).toEqual(Array(4).fill({ lines: 1, inside: true }))
  expect(unexpected).toEqual([])
})
