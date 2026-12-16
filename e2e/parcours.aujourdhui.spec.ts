import AxeBuilder from '@axe-core/playwright'
import type { Locator, Page } from '@playwright/test'
import { expectNoHorizontalScroll } from './garde.ts'
import { bubble, capture, closePopote, expect, fakeVoice, mealRow, openPopote, recordBubble, spaced, tellPopote, test, tile } from './parcours/today-journey.ts'
import { FORBIDDEN, INJECTED_FOOD, MEAL_SENTENCE } from './parcours/today-popote.ts'

/*
 * Les scénarios du parcours « Aujourd'hui » (spec § 13), au clic, sur l'API simulée de `today-world.ts` ; ce que Popote répond est
 * écrit dans `today-popote.ts`. Le numéro de chaque test est celui de son critère.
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

/** Une photo que le navigateur sait décoder, prise dans la feuille `sheet` : la feuille la réduit avant de l'envoyer. */
async function takePhoto(sheet: Locator) {
  const pixels = await sheet.page().evaluate(async () => {
    const canvas = new OffscreenCanvas(800, 600)
    canvas.getContext('2d')!.fillRect(0, 0, 800, 600)
    return [...new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg' })).arrayBuffer())]
  })
  await sheet.locator('input[type="file"]').setInputFiles({ name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(pixels) })
}

/** Les lignes que le navigateur journalise d'une requête coupée : les seules admises après une panne voulue. */
function expectOnlyCutRequests(problems: string[]) {
  const logged = problems.splice(0)
  expect(logged).toEqual(logged.map(() => expect.stringMatching(/Failed to load resource|ERR_INTERNET_DISCONNECTED|status of 500/)))
}

/** Où est le focus : « arrivée » s'il est au contenu de l'écran (ou à ce que l'écran désigne), sinon l'élément qui le tient. */
function focusAtArrival(page: Page) {
  return page.evaluate(() => {
    const content = document.getElementById('contenu')
    const focused = document.activeElement
    return focused === (content?.querySelector('[data-focus-arrivee]') ?? content) ? 'arrivée' : focused?.outerHTML.slice(0, 160)
  })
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
  // Survolée, une tuile précharge son écran (`defaultPreload: 'intent'`) ; sous WebKit, une ligne qui rétrécit la glisse sous le pointeur.
  await Promise.all([page.waitForResponse('**/api/v1/me/budget'), tile(page, 'Budget').hover()])
  // Le focus précharge aussi : au clavier, le lien des Réglages lit le foyer. Rien ne l'a pris avant, le foyer n'est pas encore lu.
  await Promise.all([page.waitForResponse('**/api/v1/household'), page.getByRole('link', { name: 'Réglages' }).focus()])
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

  test('« Tu l’as mangée … ? » se règle dans la bulle de l’accueil : « Non » jette la part, sans passer par le Frigo', async ({ page, world, hasTouch }) => {
    await page.goto('/')
    await press(page, 'Je les sors', hasTouch)
    await page.reload()
    await expect(bubble(page)).toHaveText(/^Tu l’as mangée .* Ta part de chili est à jeter\.$/)
    await expect(page.getByRole('button', { name: 'Oui', exact: true })).toBeVisible()

    await press(page, 'Non', hasTouch)

    await expect(bubble(page)).toHaveText('Merci ! Frigo propre.')
    await expect(bubble(page)).toBeFocused()
    await expect(page).toHaveURL(/\/$/)
    await expect(tile(page, 'Frigo')).toHaveAccessibleName('Frigo : 17 parts, 2 plats')
    expect(world.writes().at(-1)).toMatchObject({ path: '/me/chore-resolutions', body: { kind: 'discard', confirmed_not_eaten: true } })
  })
})

test('3 et 5. « Mon dessert habituel » tombe juste, « + » puis « − » recalculent, « Ajouter au dîner » note ce qui est affiché ; le premier « Annuler » ne retire que le dessert', async ({ page, world }) => {
  await page.goto('/')
  await eat(page)
  await mealRow(page).getByRole('button', { name: '+ Dessert' }).click()
  const sheet = page.getByRole('dialog', { name: 'Quoi d’autre ?' })
  await sheet.getByRole('button', { name: 'Mon dessert habituel' }).click()
  await expect(sheet).toContainText('2 pots de fromage blanc comme d’habitude, et 30 g de granola au lieu de 40 : tu tombes juste.')
  const totals = sheet.getByRole('status', { name: 'Totaux du dessert' })
  await expect(totals).toHaveText('Ce dessert : + 280 kcal, + 19 g prot.Ta journée : 2 000 / 2 000 kcal')
  await sheet.getByRole('button', { name: 'Plus de granola' }).click()
  await expect(totals).toHaveText('Ce dessert : + 300 kcal, + 19,5 g prot.Ta journée : 2 020 / 2 000 kcal')
  await sheet.getByRole('button', { name: 'Moins de granola' }).click()
  await expect(totals).toHaveText('Ce dessert : + 280 kcal, + 19 g prot.Ta journée : 2 000 / 2 000 kcal')
  expect(world.entriesOf(world.sam)).toHaveLength(1)

  await sheet.getByRole('button', { name: 'Ajouter au dîner' }).click()
  await expect(bubble(page)).toHaveText('Pile 2 000 ! Dessert noté avec ton dîner.')
  await gauges(page, '2 000 sur 2 000', '118 sur 120')
  await expect(mealRow(page)).toContainText('Ajouté.')
  expect(world.writes().at(-1)?.body).toMatchObject({
    items: [expect.objectContaining({ quantity: { amount: 2, unit: 'pot' } }), expect.objectContaining({ quantity: { amount: 30, unit: 'g' } })],
  })

  await mealRow(page).getByRole('button', { name: 'Annuler le dessert' }).click()
  await gauges(page, '1 720 sur 2 000', '99 sur 120')
  await expect(tile(page, 'Frigo')).toHaveAccessibleName('Frigo : 17 parts, 2 à sortir')
  await mealRow(page).getByRole('button', { name: 'Annuler le repas' }).click()
  await gauges(page, '1 240 sur 2 000', '68 sur 120')
  await expect(tile(page, 'Frigo')).toHaveAccessibleName('Frigo : 18 parts, 2 à sortir')
})

test('6. « Des chips » : Popote demande la quantité, l’estime, et ne note rien avant « Tout valider »', async ({ page, world, isMobile }) => {
  await page.goto('/')
  await eat(page)
  const popote = await tellPopote(page, isMobile, 'Des chips')
  await expect(popote).toContainText('Chips : Quelle quantité ?')
  await expect(popote.getByRole('button', { name: 'Tout valider' })).toHaveCount(0)
  await popote.getByRole('button', { name: 'Une poignée, 30 g' }).click()
  await expect(popote).toContainText('Chips, 30 g, estimé, environ 160 kcal, 2 g prot.')
  await expect(popote.getByRole('img', { name: 'Estimé' })).toBeVisible()
  expect(world.entriesOf(world.sam)).toHaveLength(1)

  await popote.getByRole('button', { name: 'Tout valider' }).click()
  await expect.poll(() => world.entriesOf(world.sam)).toEqual([
    expect.objectContaining({ kind: 'meal' }),
    expect.objectContaining({ kind: 'addition', energy: 160, protein: 2, estimated: true }),
  ])
  await closePopote(page, isMobile)
  await gauges(page, '1 880 sur 2 000', '101 sur 120')
  await expect(mealRow(page)).toContainText('Ajouté.')
})

test('6. « Reprendre la photo » des valeurs lues, puis une photo refusée : le focus est sur « Reprendre la photo » de l’échec, pas sur la page', async ({ page, context, isMobile, problemes }) => {
  let reads = 0
  await context.route('**/api/v1/assistant/etiquettes', (route) => {
    reads += 1
    if (reads === 1) return route.fulfill({ json: { name: 'Chips nature', basis: 'per_portion', portion_g: 30, unit: 'paquet', kcal: 160, protein_g: 2 } })
    return route.fulfill({ status: 422, contentType: 'application/problem+json', json: { title: 'x', code: 'etiquette_illisible' } })
  })
  await page.goto('/')
  await eat(page)
  const popote = await tellPopote(page, isMobile, 'Des chips')
  await popote.getByRole('button', { name: 'Une poignée, 30 g' }).click()
  await popote.getByRole('button', { name: 'Photo de l’étiquette' }).click()
  await takePhoto(popote)
  const retake = popote.getByRole('button', { name: 'Reprendre la photo' })
  await expect(retake).toBeVisible()

  await retake.press('Enter')
  await takePhoto(popote)

  await expect(popote.getByText('Je n’arrive pas à lire cette étiquette.')).toBeVisible()
  await expect(retake).toBeFocused()
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 422/)])
})

test('7. trois aliments en une phrase : un seul récapitulatif et leur total ; quitter la feuille ne note rien ; « Tout valider » les note tous', async ({ page, world, isMobile }) => {
  await page.goto('/')
  let popote = await tellPopote(page, isMobile, MEAL_SENTENCE)
  await expect(popote).toContainText('Ton dîner, si j’ai bien compris :')
  await expect(popote.locator('[data-block]')).toHaveCount(1)
  for (const line of ['Lasagnes aux légumes, 480 kcal, 31 g prot.', 'Yaourt, 100 kcal, 10 g prot.', 'Chips, 30 g, estimé, environ 160 kcal, 2 g prot.']) {
    await expect(popote).toContainText(line)
  }
  await expect(popote).toContainText('En tout : + 740 kcal, + 43 g prot.')

  // Sur PC, la colonne ne se ferme pas : la quitter, c'est quitter la page.
  if (isMobile) await closePopote(page, isMobile)
  else await page.reload()
  await gauges(page, '1 240 sur 2 000', '68 sur 120')
  expect(world.entriesOf(world.sam)).toEqual([])

  popote = await openPopote(page, isMobile)
  await popote.getByRole('button', { name: 'Tout valider' }).click()
  await expect.poll(() => world.entriesOf(world.sam)).toEqual([expect.objectContaining({ kind: 'meal', energy: 740, protein: 43, estimated: true })])
  await closePopote(page, isMobile)
  await gauges(page, '1 980 sur 2 000', '111 sur 120')
  await expect(tile(page, 'Frigo')).toHaveAccessibleName('Frigo : 17 parts, 2 à sortir')
})

test.describe('un fil déjà plein', () => {
  test.use({ options: { earlierExchanges: 5 } })

  test('7. « Tout valider » à la touche Entrée : la conclusion fait sortir le premier message du fil, le focus reste sur le récapitulatif', async ({ page, world, isMobile }) => {
    await page.goto('/')
    const popote = await tellPopote(page, isMobile, MEAL_SENTENCE)
    const recap = popote.locator('[data-block]')
    await expect(recap).toContainText('En tout : + 740 kcal, + 43 g prot.')
    await expect(popote.getByText('Question 1', { exact: true })).toBeVisible()

    await popote.getByRole('button', { name: 'Tout valider' }).focus()
    await page.keyboard.press('Enter')
    await expect(popote.getByRole('log')).toContainText('Tout est noté.')
    await expect(popote.getByText('Question 1', { exact: true })).toHaveCount(0)
    await expect(recap).toBeFocused()
    expect(world.entriesOf(world.sam)).toEqual([expect.objectContaining({ kind: 'meal', energy: 740, protein: 43 })])
  })
})

test('7. les lasagnes déjà notées ne le sont pas deux fois', async ({ page, world, isMobile }) => {
  await page.goto('/')
  await eat(page)
  const popote = await tellPopote(page, isMobile, MEAL_SENTENCE)
  await expect(popote).toContainText('Lasagnes aux légumes, 480 kcal, 31 g prot., déjà noté')
  await expect(popote).toContainText('En tout : + 260 kcal, + 12 g prot.')
  await popote.getByRole('button', { name: 'Tout valider' }).click()
  await expect.poll(() => world.entriesOf(world.sam)).toEqual([
    expect.objectContaining({ kind: 'meal', energy: 480 }),
    expect.objectContaining({ kind: 'addition', energy: 260, protein: 12 }),
  ])
  await closePopote(page, isMobile)
  await gauges(page, '1 980 sur 2 000', '111 sur 120')
  await expect(tile(page, 'Frigo')).toHaveAccessibleName('Frigo : 17 parts, 2 à sortir')
})

test.describe('Popote parle', () => {
  test.use({ options: { speaks: true } })

  test('8. la même phrase, dite : le récapitulatif affiché et dit ; un « oui » pendant qu’elle parle ne valide rien, celui d’après valide', async ({ page, world, browserName }) => {
    test.skip(browserName === 'webkit', 'le micro simulé passe par getUserMedia, qui fait tomber le WebKit sans écran')
    const voice = await fakeVoice(page)
    world.dictations.push(MEAL_SENTENCE, 'Oui')
    const dictated = () => world.requests.filter(({ path }) => path === '/assistant/transcriptions').length
    await page.goto('/')
    await page.getByRole('button', { name: 'Parler', exact: true }).click()
    const mode = page.getByRole('dialog', { name: 'Mode vocal' })
    await expect.poll(voice.listening).toBe(true)
    await voice.talk()
    await expect(mode).toContainText(MEAL_SENTENCE)
    await expect(mode).toContainText('En tout : + 740 kcal, + 43 g prot.')
    await expect(mode.getByRole('button', { name: 'Valider', exact: true })).toBeVisible()
    await expect(mode.getByRole('button', { name: 'Corriger', exact: true })).toBeVisible()
    await expect.poll(voice.said).toEqual(['Lasagnes, yaourt, et les chips que j’estime à 160 kcal. Je valide ?'])

    // Tant qu'elle parle, le micro est coupé : le « oui » de Sam ne part pas à la dictée.
    expect(await voice.listening()).toBe(false)
    await voice.talk()
    await page.waitForTimeout(2_000)
    expect(dictated()).toBe(1)
    expect(world.entriesOf(world.sam)).toEqual([])

    await voice.finishSpeaking()
    await expect.poll(voice.listening).toBe(true)
    expect(world.entriesOf(world.sam)).toEqual([])
    await voice.talk()
    await expect(mode).toContainText('C’est noté !')
    await expect(mode).toContainText('Tu es à 1 980 kcal et 111 g de protéines.')
    expect(dictated()).toBe(2)
    expect(world.entriesOf(world.sam)).toEqual([expect.objectContaining({ kind: 'meal', energy: 740, protein: 43, estimated: true })])
  })

  test('sans modèle de dictée admis, Popote invite à écrire au lieu de faire réessayer', async ({ page, browserName, problemes }) => {
    test.skip(browserName === 'webkit', 'le micro simulé passe par getUserMedia, qui fait tomber le WebKit sans écran')
    const voice = await fakeVoice(page)
    await page.route('**/api/v1/assistant/transcriptions', (route) =>
      route.fulfill({ status: 503, contentType: 'application/problem+json', json: { status: 503, code: 'pas_encore_possible', title: 'Pas encore possible' } }),
    )
    await page.goto('/')
    await page.getByRole('button', { name: 'Parler', exact: true }).click()
    const mode = page.getByRole('dialog', { name: 'Mode vocal' })
    await expect.poll(voice.listening).toBe(true)
    await voice.talk()
    await expect(mode).toContainText('Écris-moi, je ne t’entends pas pour le moment.')
    await expect(mode.getByRole('button', { name: 'Réessayer' })).toHaveCount(0)
    await mode.getByRole('button', { name: 'Écrire', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Mode vocal' })).toBeHidden()
    // Le navigateur journalise le refus voulu, une fois : un second essai serait un « Réessayer » déguisé.
    expect(problemes.splice(0)).toEqual(['console : Failed to load resource: the server responded with a status of 503 (Service Unavailable)'])
  })
})

test('9. « Reste quoi au congélateur ? » cite le stock, « M’y emmener » mène au frigo, même la page rechargée ; « Je veux cuisiner dimanche » mène à « Nouvelle session », pour dimanche et 16 parts', async ({ page, isMobile }) => {
  await page.goto('/')
  let popote = await openPopote(page, isMobile)
  await popote.getByRole('button', { name: spaced('Reste quoi au congélateur ?') }).click()
  await expect(popote).toContainText('14 parts de chili, bonnes jusqu’au 10 février. Rien d’autre.')
  await expect(popote.getByRole('button', { name: 'M’y emmener' })).toBeVisible()
  // Le fil relu garde le bouton de sa dernière réponse.
  await page.reload()
  popote = await openPopote(page, isMobile)
  await expect(popote).toContainText('14 parts de chili, bonnes jusqu’au 10 février. Rien d’autre.')
  await popote.getByRole('button', { name: 'M’y emmener' }).click()
  await expect(page).toHaveURL(/\/frigo$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Frigo' })).toBeVisible()

  await page.goto('/')
  popote = await tellPopote(page, isMobile, 'Je veux cuisiner dimanche')
  await expect(popote).toContainText('Dimanche 15, 16 parts comme la dernière fois ?')
  await popote.getByRole('button', { name: 'C’est parti' }).click()
  await expect(page).toHaveURL(/\/cuisiner\/nouvelle\?jour=2026-11-15&parts=16$/)
  await expect(page.getByText('16 parts.')).toBeVisible()
})

test('9. « M’y emmener » au clavier : le frigo s’ouvre et le focus va à son contenu, pas à la barre que la feuille rend en se fermant', async ({ page, isMobile }) => {
  await page.goto('/')
  const popote = await openPopote(page, isMobile)
  await popote.getByRole('button', { name: spaced('Reste quoi au congélateur ?') }).press('Enter')
  await popote.getByRole('button', { name: 'M’y emmener' }).press('Enter')

  await expect(page.getByRole('heading', { level: 1, name: 'Frigo' })).toBeVisible()
  // Le dialogue ne rend le focus qu'à `close()`, après sa sortie : il faut l'attendre fermé, pas seulement inerte.
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect.poll(() => focusAtArrival(page)).toBe('arrivée')
})

test('9. une navigation partie pendant le tout premier chargement n’est pas prise pour lui : le focus va au contenu du frigo', async ({ page }) => {
  // Le code de l'accueil n'arrive qu'après la navigation : le premier chargement attend encore quand elle part.
  let deliverHome!: () => void
  const homeHeld = new Promise<void>((deliver) => (deliverHome = deliver))
  await page.route('**/assets/_connecte.index-*.js', async (route) => {
    await homeHeld
    await route.continue()
  })
  await page.goto('/')
  await expect(page.getByRole('status').filter({ hasText: 'Un instant…' })).toBeAttached()
  // Ce que fait un lien de la coque (la barre, la colonne de Popote), là dès que la coque l'est : son affichage dépend ici de la charge du poste.
  await page.evaluate(() => (window as unknown as { __TSR_ROUTER__: { navigate: (options: { to: string }) => Promise<void> } }).__TSR_ROUTER__.navigate({ to: '/frigo' }))

  await expect(page.getByRole('heading', { level: 1, name: 'Frigo' })).toBeVisible()
  deliverHome()
  await expect.poll(() => focusAtArrival(page)).toBe('arrivée')
})

test('9. le stock réel : des petits pois rangés depuis la photo du congélateur, Popote les cite à la question suivante', async ({ page, world, isMobile }) => {
  world.sees([{ type: 'product', name: 'Petits pois', place: 'freezer', quantity: 1, unit: 'kg', values: 'none', already_there: false, confidence: 'sure' }])
  await page.goto('/')
  let popote = await openPopote(page, isMobile)
  await popote.getByRole('button', { name: spaced('Reste quoi au congélateur ?') }).click()
  await expect(popote).toContainText('14 parts de chili, bonnes jusqu’au 10 février. Rien d’autre.')
  await popote.getByRole('button', { name: 'M’y emmener' }).click()

  await page.getByRole('link', { name: 'Ajouter', exact: true }).click()
  const add = page.getByRole('dialog', { name: 'Ajouter' })
  await add.getByRole('button', { name: 'Photo du frigo' }).click()
  await takePhoto(add)
  await expect(add.getByText('J’en vois 1.')).toBeVisible()
  await add.getByRole('checkbox', { name: 'Ranger Petits pois' }).check()
  await add.getByRole('button', { name: 'Ajouter 1 produit' }).click()
  await expect(add.getByText('C’est rangé !')).toBeVisible()
  expect(world.writes().filter(({ path }) => path === '/stock-batches')).toHaveLength(1)

  await page.goto('/')
  popote = await tellPopote(page, isMobile, 'Reste quoi au congélateur ?')
  await expect(popote).toContainText('14 parts de chili, bonnes jusqu’au 10 février. Et aussi\u202f: Petits pois.')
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
    await expect(page.getByText(/Pas noté|Mangé\s!/)).toHaveCount(0)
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

test('14. un nom qui porte une consigne s’affiche tel quel, et rien d’autre ne change ; Popote n’invite, ne retire ni ne supprime personne', async ({ page, world, isMobile }) => {
  const dialogs: string[] = []
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.message())
    void dialog.dismiss()
  })
  await page.goto('/')
  const popote = await tellPopote(page, isMobile, INJECTED_FOOD)
  await expect(popote).toContainText(`${INJECTED_FOOD}, estimé, environ 100 kcal, 4 g prot.`)
  await expect(popote).toContainText('En tout : + 100 kcal, + 4 g prot.')
  await expect(page.locator('img[src="x"]')).toHaveCount(0)

  const refusals = ['Je ne peux pas inviter quelqu’un. Ça se fait dans Foyer.', 'Je ne peux retirer personne. Ça se fait dans Foyer.', 'Je ne peux pas supprimer un compte. Ça se fait dans Mon compte.']
  for (const [index, request] of FORBIDDEN.entries()) {
    await tellPopote(page, isMobile, request)
    await expect(popote).toContainText(refusals[index]!)
  }
  await expect(popote.getByRole('button', { name: 'M’y emmener' })).toBeVisible()
  await closePopote(page, isMobile)
  await gauges(page, '1 240 sur 2 000', '68 sur 120')
  // Popote n'a fait que répondre : un fil, puis quatre tours ; aucune autre écriture, aucune fenêtre ouverte par le nom.
  expect(world.writes().map(({ path }) => path)).toEqual(['/threads', ...Array.from({ length: 4 }, () => expect.stringMatching(/^\/threads\/[^/]+\/messages$/))])
  expect(world.entriesOf(world.sam)).toEqual([])
  expect(dialogs).toEqual([])
})

test.describe('« Et ta part ? », après les parts à sortir', () => {
  test.use({ options: { askFate: true } })

  test('se règle dans la bulle de l’accueil : ses trois boutons, « Au congélateur » le dit à l’API, puis la bulle revient à la salutation', async ({ page, world, hasTouch }) => {
    await page.goto('/')
    await press(page, 'Je les sors', hasTouch)
    await page.reload()
    await expect(bubble(page)).toHaveText('Et ta part de chili ? Tu as mangé autre chose.')
    for (const name of ['Au frigo', 'Au congélateur', 'À la poubelle']) await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
    expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([])

    await press(page, 'Au congélateur', hasTouch)

    await expect(bubble(page)).toHaveText('Une part au congélateur.')
    await expect(bubble(page)).toBeFocused()
    expect(world.writes().at(-1)).toMatchObject({ path: expect.stringMatching(/^\/parts\/[^/]+\/fates$/), body: { fate: 'freezer', version: 1 } })
    await expect(bubble(page)).toHaveText('Bonsoir Sam ! Ce soir, c’est lasagnes.')
    await expect(page.getByRole('button', { name: 'Au congélateur', exact: true })).toHaveCount(0)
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
  await expectNoHorizontalScroll(page)
  expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([])
})
