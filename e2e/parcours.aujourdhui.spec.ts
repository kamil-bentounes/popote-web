import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { bubble, capture, expect, mealRow, recordBubble, spaced, test, tile } from './parcours/today-journey.ts'

/*
 * Les scénarios du parcours « Aujourd'hui » (spec § 13), au clic, sur l'API simulée de `today-world.ts`. Le numéro de chaque test est
 * celui de son critère. Le dessert du critère 3 et les critères 5 à 9 et 14, qui parlent à Popote, attendent ses réponses
 * (popote-api #782, #886).
 */

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const TAKE_OUT = 'Sors 2 parts de chili pour demain midi.'
const DISCARD = 'Une part de chili décongelée depuis le 5 novembre : à jeter.'

const gauges = (page: Page, energy: string, protein: string) =>
  Promise.all([
    expect(page.getByRole('progressbar', { name: spaced(`Énergie : ${energy} kcal`) })).toBeVisible(),
    expect(page.getByRole('progressbar', { name: spaced(`Protéines : ${protein} g`) })).toBeVisible(),
  ])

/** La personne touche « Mangé » ; le tampon se pose. */
async function eat(page: Page) {
  await mealRow(page).getByRole('button', { name: 'Mangé', exact: true }).click()
  await expect(mealRow(page).getByText('Mangé !')).toBeVisible()
}

/** Un appui au doigt, ou à la souris qu'on écarte aussitôt : un pointeur resté sur « Annuler » en retiendrait le délai. */
async function press(page: Page, name: string, hasTouch: boolean) {
  const button = page.getByRole('button', { name, exact: true })
  if (hasTouch) return button.tap()
  await button.click()
  await page.mouse.move(0, 0)
}

/** Les lignes que le navigateur journalise d'une requête coupée : les seules admises après une panne voulue. */
function expectOnlyCutRequests(problems: string[]) {
  const logged = problems.splice(0)
  expect(logged).toEqual(logged.map(() => expect.stringMatching(/Failed to load resource|ERR_INTERNET_DISCONNECTED|status of 500/)))
}

test('1. un soir de semaine : la salutation, puis la chose à faire ; le plat, les jauges, la série et les quatre tuiles disent le foyer', async ({ page }) => {
  const said = await recordBubble(page)
  await page.goto('/')
  await expect(bubble(page)).toHaveText(TAKE_OUT)
  expect(await said()).toEqual(['Bonsoir Sam ! Ce soir, c’est lasagnes.', TAKE_OUT])
  await expect(mealRow(page)).toContainText('Lasagnes aux légumes')
  await gauges(page, '1 240 sur 2 000', '68 sur 120')
  await expect(page.getByText('Série : 7 jours')).toBeAttached()
  await expect(tile(page, 'Semaine')).toHaveAccessibleName('Semaine : Demain : chili, puis curry')
  await expect(tile(page, 'Frigo')).toHaveAccessibleName('Frigo : 18 parts, 2 à sortir')
  // La phrase de la tuile est celle de la spec du Budget (§ 13), venue après celle-ci (« restent en novembre »).
  await expect(tile(page, 'Budget')).toHaveAccessibleName(spaced('Budget : 1 150 € pour finir novembre'))
  await expect(tile(page, 'Cuisiner')).toHaveAccessibleName('Cuisiner : Nouvelle session')
  await capture(page, '09-soir-mission')
  expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([])
})

test('2 et 3. « Mangé » : le tampon, les jauges, une part de moins, « + Dessert », et la même chose au rechargement ; « Annuler » rend tout', async ({ page, world }) => {
  await page.goto('/')
  await eat(page)
  await gauges(page, '1 720 sur 2 000', '99 sur 120')
  await expect(bubble(page)).toHaveText('Bien joué ! Encore 21 g de protéines et l’objectif tombe.')
  await expect(tile(page, 'Frigo')).toHaveAccessibleName('Frigo : 17 parts, 2 à sortir')
  await expect(mealRow(page).getByRole('button', { name: '+ Dessert' })).toBeVisible()
  // Sam avait noté son midi : la série avait déjà son jour.
  await expect(page.getByText('Série : 7 jours')).toBeAttached()
  await capture(page, '11-mange-note')

  await page.reload()
  await expect(mealRow(page).getByText('Mangé !')).toBeVisible()
  await gauges(page, '1 720 sur 2 000', '99 sur 120')
  await expect(tile(page, 'Frigo')).toHaveAccessibleName('Frigo : 17 parts, 2 à sortir')

  await mealRow(page).getByRole('button', { name: 'Annuler le repas' }).click()
  await expect(mealRow(page).getByRole('button', { name: 'Mangé', exact: true })).toBeVisible()
  await gauges(page, '1 240 sur 2 000', '68 sur 120')
  await expect(tile(page, 'Frigo')).toHaveAccessibleName('Frigo : 18 parts, 2 à sortir')
  await expect(page.getByText('Série : 7 jours')).toBeAttached()
  expect(world.entriesOf(world.sam)).toEqual([expect.objectContaining({ cancelled: true })])
})

test.describe('les parts à sortir, chez Sam et chez Léa', () => {
  test.use({ options: { askEaten: true } })

  test('4. « Je les sors » : la tuile ne dit plus « à sortir », la bulle passe à la suite ; chez Léa, la chose part dans la minute', async ({ page, lea, world, hasTouch }) => {
    await lea.page.clock.install()
    await lea.page.goto('/')
    await expect(bubble(lea.page)).toHaveText(TAKE_OUT)
    await page.goto('/')
    await expect(bubble(page)).toHaveText(TAKE_OUT)

    await press(page, 'Je les sors', hasTouch)
    await expect(bubble(page)).toHaveText('2 parts sorties ! Prêtes pour demain midi.')
    await expect(tile(page, 'Frigo')).toHaveAccessibleName('Frigo : 18 parts, 2 plats')
    await capture(page, '22-sortir')
    await expect(bubble(page)).toHaveText(/^Tu l’as mangée .* Ta part de chili est à jeter\.$/)
    expect(world.writes()).toEqual([expect.objectContaining({ path: '/me/chore-resolutions', body: expect.objectContaining({ kind: 'take_out' }) })])

    // Léa n'a rien touché : sa page relit l'accueil chaque minute.
    await expect(bubble(lea.page)).toHaveText(TAKE_OUT)
    await lea.page.clock.fastForward(60_000)
    await expect(bubble(lea.page)).toHaveText('Bonsoir Léa ! Ce soir, c’est lasagnes.')
    await expect(tile(lea.page, 'Frigo')).toHaveAccessibleName('Frigo : 18 parts, 2 plats')
  })

  test('4. chez Léa, la chose réglée par Sam part dès qu’elle revient sur l’écran', async ({ page, lea, hasTouch }) => {
    await lea.page.goto('/')
    await expect(bubble(lea.page)).toHaveText(TAKE_OUT)
    await page.goto('/')
    await press(page, 'Je les sors', hasTouch)
    await expect(bubble(page)).toHaveText('2 parts sorties ! Prêtes pour demain midi.')

    await lea.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))
    await expect(bubble(lea.page)).toHaveText('Bonsoir Léa ! Ce soir, c’est lasagnes.')
  })
})

test.describe('Léa, sans objectifs', () => {
  test.use({ options: { leaGoals: false } })

  test('10. la bande « Tes objectifs ? » à la place des jauges, « Mangé » marche, et rien de la journée de Sam', async ({ page, lea }) => {
    await page.goto('/')
    await eat(page)

    const said = await recordBubble(lea.page)
    await lea.page.goto('/')
    await expect(lea.page.getByText('Tes objectifs ? Je doserai tes parts pour toi.')).toBeVisible()
    await expect(lea.page.getByRole('link', { name: 'Régler' })).toHaveAttribute('href', '/reglages/objectifs')
    await expect(lea.page.getByRole('progressbar')).toHaveCount(0)
    await expect(lea.page.getByText('Série : 3 jours')).toBeAttached()
    await expect(tile(lea.page, 'Frigo')).toHaveAccessibleName('Frigo : 17 parts, 2 à sortir')
    await capture(lea.page, '34-elle')

    await eat(lea.page)
    // Son premier repas noté du jour : la série prend un jour.
    await expect(lea.page.getByText('Série : 4 jours')).toBeAttached()
    await expect(tile(lea.page, 'Frigo')).toHaveAccessibleName('Frigo : 16 parts, 2 à sortir')
    await capture(lea.page, '35-elle-mange')
    // De Sam, Popote ne dit que la part qu'il a prise : ni ce qu'il a mangé d'autre, ni ses jauges, ni sa série.
    expect((await said()).filter((text) => text.includes('Sam'))).toEqual(['Bonsoir Léa ! Lasagnes ce soir. Sam a déjà mangé sa part.'])
    await expect(lea.page.locator('body')).not.toContainText(/1\s720|2\s000|99 sur 120|7 jours/)
  })
})

test.describe('plus rien de prévu', () => {
  test.use({ options: { nothingPlanned: true, toDiscard: true } })

  test('11. « Rien de prévu », la tuile Cuisiner mise en avant, qui ouvre la nouvelle session', async ({ page, hasTouch }) => {
    await page.goto('/')
    await expect(bubble(page)).toHaveText(DISCARD)
    await expect(mealRow(page)).toContainText('Rien de prévu')
    await expect(mealRow(page).getByRole('button', { name: 'Noter' })).toBeVisible()
    await expect(tile(page, 'Semaine')).toHaveAccessibleName('Semaine : Rien de prévu')
    await expect(tile(page, 'Frigo')).toHaveAccessibleName('Frigo : 12 parts de chili, 1 à jeter')
    await expect(tile(page, 'Cuisiner')).toHaveAccessibleName(spaced('Cuisiner : On cuisine dimanche ?'))
    await expect(tile(page, 'Cuisiner')).toHaveAttribute('data-highlight')
    await capture(page, '02-vide-mission')

    await press(page, 'Jeté', hasTouch)
    await expect(bubble(page)).toHaveText('Merci ! Frigo propre.')
    await capture(page, '03-perime')
    await expect(bubble(page)).toHaveText('On cuisine dimanche ? Touche « Cuisiner », ou dis-le-moi.', { timeout: 8_000 })

    await tile(page, 'Cuisiner').click()
    await expect(page).toHaveURL(/\/cuisiner$/)
    await expect(page.getByText('On cuisine quoi ?')).toBeVisible()
  })
})

test('11. la semaine pleine, « Nouvelle session » s’ouvre aussi', async ({ page }) => {
  await page.goto('/')
  await expect(tile(page, 'Cuisiner')).not.toHaveAttribute('data-highlight')
  await tile(page, 'Cuisiner').click()
  await expect(page).toHaveURL(/\/cuisiner$/)
  await expect(page.getByText('On cuisine quoi ?')).toBeVisible()
})

test.describe('12. hors ligne, ou sans réponse', () => {
  test('hors ligne, « Mangé » attend, puis part seul au retour du réseau, une fois', async ({ page, context, world }) => {
    await page.goto('/')
    await expect(bubble(page)).toHaveText(TAKE_OUT)
    await context.setOffline(true)
    await mealRow(page).getByRole('button', { name: 'Mangé', exact: true }).click()
    await expect(mealRow(page)).toContainText('En attente.')
    await expect(bubble(page)).toHaveText('Part dès que le réseau revient. Je le garde d’ici là.')
    await capture(page, '38-hors-ligne-attente')
    expect(world.writes()).toEqual([])

    await context.setOffline(false)
    await expect(mealRow(page).getByText('Mangé !')).toBeVisible()
    await gauges(page, '1 720 sur 2 000', '99 sur 120')
    expect(world.writes()).toHaveLength(1)
    expect(world.entriesOf(world.sam)).toHaveLength(1)
  })

  test('hors ligne, « Annuler » retire la saisie en attente : rien ne part au retour du réseau', async ({ page, context, world }) => {
    await page.goto('/')
    await expect(bubble(page)).toHaveText(TAKE_OUT)
    await context.setOffline(true)
    await mealRow(page).getByRole('button', { name: 'Mangé', exact: true }).click()
    await mealRow(page).getByRole('button', { name: 'Annuler le repas' }).click()
    await expect(mealRow(page).getByRole('button', { name: 'Mangé', exact: true })).toBeVisible()

    await context.setOffline(false)
    // Une saisie restée en attente repartirait aussitôt : la relecture de l'accueil au retour du réseau passe avant elle.
    await expect.poll(() => world.requests.filter(({ path }) => path === '/me/today').length).toBeGreaterThan(1)
    await page.waitForTimeout(500)
    expect(world.writes()).toEqual([])
    await expect(mealRow(page)).not.toContainText('En attente.')
  })

  test('la réponse se perd et l’accueil ne répond plus : ni « noté » ni « pas noté » ; « Vérifier » relit sans écrire et montre « Mangé »', async ({ page, world, problemes }) => {
    await page.goto('/')
    await expect(bubble(page)).toHaveText(TAKE_OUT)
    world.faults.writes = 'unanswered'
    world.faults.reads = 'dropped'
    await mealRow(page).getByRole('button', { name: 'Mangé', exact: true }).click()
    await expect(mealRow(page)).toContainText('Je vérifie…', { timeout: 6_000 })
    await expect(mealRow(page)).toContainText('Pas sûr que ce soit noté.', { timeout: 10_000 })
    await expect(bubble(page)).toHaveText('Pas sûr que ce soit noté. Je n’arrive pas à joindre la cuisine.')
    await expect(page.getByText(/Pas noté|Mangé !/)).toHaveCount(0)
    await capture(page, '39-reponse-perdue')
    // Le premier envoi et ses deux reprises, avec la même saisie et la même clé ; le serveur n'en a noté qu'une.
    const sent = world.writes()
    expect(sent).toHaveLength(3)
    expect(new Set(sent.map(({ key }) => key)).size).toBe(1)
    expect(new Set(sent.map(({ body }) => (body as { id: string }).id)).size).toBe(1)
    expect(world.entriesOf(world.sam)).toHaveLength(1)

    world.faults.writes = null
    world.faults.reads = null
    await mealRow(page).getByRole('button', { name: 'Vérifier' }).click()
    await expect(mealRow(page).getByText('Mangé !')).toBeVisible()
    await gauges(page, '1 720 sur 2 000', '99 sur 120')
    expect(world.writes()).toHaveLength(3)
    expectOnlyCutRequests(problemes)
  })

  test('l’envoi n’arrive pas : « Pas sûr que ce soit noté. », et « Réessayer » rejoue la même saisie, avec la même clé', async ({ page, world, problemes }) => {
    await page.goto('/')
    await expect(bubble(page)).toHaveText(TAKE_OUT)
    world.faults.writes = 'dropped'
    await mealRow(page).getByRole('button', { name: 'Mangé', exact: true }).click()
    await expect(mealRow(page)).toContainText('Pas sûr que ce soit noté.', { timeout: 10_000 })
    await expect(bubble(page)).toHaveText('Pas sûr que ce soit noté.')
    expect(world.entriesOf(world.sam)).toEqual([])

    world.faults.writes = null
    await mealRow(page).getByRole('button', { name: 'Réessayer' }).click()
    await expect(mealRow(page).getByText('Mangé !')).toBeVisible()
    const sent = world.writes()
    expect(sent).toHaveLength(4)
    expect(new Set(sent.map(({ key }) => key)).size).toBe(1)
    expect(new Set(sent.map(({ body }) => (body as { id: string }).id)).size).toBe(1)
    expect(world.entriesOf(world.sam)).toHaveLength(1)
    expectOnlyCutRequests(problemes)
  })

  test('« Pas noté. » seulement sur une erreur rendue par le serveur ; « Réessayer » note alors, une fois', async ({ page, world, problemes }) => {
    await page.goto('/')
    await expect(bubble(page)).toHaveText(TAKE_OUT)
    world.faults.writes = 500
    await mealRow(page).getByRole('button', { name: 'Mangé', exact: true }).click()
    await expect(mealRow(page)).toContainText('Pas noté.')
    await expect(bubble(page)).toHaveText('Oups, pas noté. Réessaie.')
    expect(world.writes()).toHaveLength(1)

    world.faults.writes = null
    await mealRow(page).getByRole('button', { name: 'Réessayer' }).click()
    await expect(mealRow(page).getByText('Mangé !')).toBeVisible()
    expect(world.entriesOf(world.sam)).toHaveLength(1)
    expectOnlyCutRequests(problemes)
  })
})

test.describe('Popote au repos', () => {
  test.use({ options: { resting: true } })

  test('13. la feuille dit l’heure du retour ; « Mangé », les tuiles et les choses à faire marchent', async ({ page, isMobile, hasTouch }) => {
    await page.goto('/')
    if (isMobile) await page.getByRole('button', { name: 'Parle-moi, ou écris' }).click()
    await expect(page.getByText('Je me repose')).toBeVisible()
    await expect(page.getByText('De retour demain à 6 h.').first()).toBeVisible()
    await expect(page.getByText('Tout le reste de l’appli marche.')).toBeVisible()
    await capture(page, '36-quota')
    if (isMobile) await page.getByRole('button', { name: 'Fermer' }).click()

    await eat(page)
    await press(page, 'Je les sors', hasTouch)
    await expect(bubble(page)).toHaveText('2 parts sorties ! Prêtes pour demain midi.')
    await tile(page, 'Cuisiner').click()
    await expect(page).toHaveURL(/\/cuisiner$/)
  })
})

test.describe('une part à jeter, des parts à sortir, et une chose d’un autre monde', () => {
  test.use({ options: { toDiscard: true, askEaten: true } })

  test('16 et 17. la part à jeter d’abord ; « Annuler » la remet, puis la suite ne vient qu’après les 6 s de « Jeté »', async ({ page, world, hasTouch }) => {
    const said = await recordBubble(page)
    await page.goto('/')
    await expect(bubble(page)).toHaveText(DISCARD)
    await expect(tile(page, 'Frigo')).toHaveAccessibleName('Frigo : 18 parts, 1 à jeter')

    await press(page, 'Jeté', hasTouch)
    await expect(bubble(page)).toHaveText('Merci ! Frigo propre.')
    await expect(tile(page, 'Frigo')).toHaveAccessibleName('Frigo : 18 parts, 2 à sortir')
    await page.getByRole('button', { name: 'Annuler le jet' }).click()
    await expect(bubble(page)).toHaveText(DISCARD)
    await expect(page.getByRole('button', { name: 'Jeté', exact: true })).toBeVisible()
    await expect(tile(page, 'Frigo')).toHaveAccessibleName('Frigo : 18 parts, 1 à jeter')

    await press(page, 'Jeté', hasTouch)
    await expect(page.getByRole('button', { name: 'Annuler le jet' })).toBeVisible()
    await page.waitForTimeout(4_000)
    await expect(page.getByRole('button', { name: 'Annuler le jet' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Annuler le jet' })).toHaveCount(0, { timeout: 3_000 })
    await expect(bubble(page)).toHaveText(TAKE_OUT)
    await press(page, 'Je les sors', hasTouch)
    await expect(bubble(page)).toHaveText(/^Tu l’as mangée .* Ta part de chili est à jeter\.$/, { timeout: 5_000 })

    // Ni les parts à sortir, ni la chose de l'autre monde ne sont venues tant qu'une part restait à jeter.
    const shown = await said()
    const lastDiscard = shown.lastIndexOf(DISCARD)
    expect(shown.slice(0, lastDiscard).filter((text) => text === TAKE_OUT || text.startsWith('Tu l’as mangée'))).toEqual([])
    expect(shown.indexOf(TAKE_OUT)).toBeGreaterThan(shown.lastIndexOf('Merci ! Frigo propre.'))
    expect(world.writes().map(({ path }) => path)).toEqual([
      '/me/chore-resolutions',
      expect.stringMatching(/^\/me\/chore-resolutions\/.+\/cancellations$/),
      '/me/chore-resolutions',
      '/me/chore-resolutions',
    ])
  })

  test('17. hors ligne, « Annuler » retire le « Jeté » en attente, sans délai : rien ne part au retour du réseau', async ({ page, context, world }) => {
    await page.goto('/')
    await expect(bubble(page)).toHaveText(DISCARD)
    await context.setOffline(true)
    await page.getByRole('button', { name: 'Jeté', exact: true }).click()
    await expect(bubble(page)).toHaveText('Part dès que le réseau revient. Je le garde d’ici là.')
    await page.getByRole('button', { name: 'Annuler le jet' }).click()
    await expect(bubble(page)).toHaveText(DISCARD)
    await expect(page.getByRole('button', { name: 'Jeté', exact: true })).toBeVisible()

    await context.setOffline(false)
    await expect.poll(() => world.requests.filter(({ path }) => path === '/me/today').length).toBeGreaterThan(1)
    await page.waitForTimeout(500)
    expect(world.writes()).toEqual([])
    await expect(tile(page, 'Frigo')).toHaveAccessibleName('Frigo : 18 parts, 1 à jeter')
  })
})

test('à 320 px, au clavier et sans mouvement : la chose d’abord, « Mangé » à la touche Entrée, rien ne défile de côté, aucune violation axe', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(bubble(page)).toHaveText(TAKE_OUT)
  const eatButton = mealRow(page).getByRole('button', { name: 'Mangé', exact: true })
  for (let presses = 0; presses < 20 && !(await eatButton.evaluate((element) => element === document.activeElement)); presses += 1) await page.keyboard.press('Tab')
  await expect(eatButton).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(mealRow(page).getByText('Mangé !')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'aucun défilement horizontal').toBe(true)
  expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([])
})
