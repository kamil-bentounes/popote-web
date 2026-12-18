import AxeBuilder from '@axe-core/playwright'
import type { Locator, Page } from '@playwright/test'
import { CONTROLES } from './banc.ts'
import { expect, expectNoHorizontalScroll, surveille, test as guarded } from './garde.ts'
import { installClock } from './horloge.ts'
import { capturesOf, settle } from './parcours/journey.ts'
import { DISHES, LEA, SAM, WeekWorld, type WeekWorldOptions } from './parcours/week-world.ts'

/*
 * Les scénarios au clic de « Semaine et frigo » (spec § 17, critères 1 à 11, puis 31, 34, 37 à 40, 42, 53 à 57, 59 et 65 à 69), contre le monde simulé de
 * `parcours/week-world.ts` : un état que partagent les navigateurs de Sam et de Léa. Ce que seul le serveur décide est prouvé par
 * popote-api : le placement ne touche ni un repas prévu ni « pas là » et se rejoue à l'identique (2), une part jamais mangée ou « je ne
 * sais plus » redevient libre à la fin du lendemain (7, 57), un jour est jugé contre l'objectif de ce jour-là (10, 54), la série, les
 * relances, la phrase du bilan, les midis cochés de Léa et ce que Popote reçoit d'elle (37, 42, 53, 55, 56), ce que l'assistant écrit d'un
 * « Autre chose », la part jetée comptée au bilan, aucune question pour une part encore congelée et une part qui attend sa réponse jamais
 * libérée par la règle 2 (39, 40, 65). Ici, l'écran montre ce que le serveur rend, n'écrit que ce que la personne valide, et le dit.
 * L'horloge du serveur est celle du monde ; celle de l'appareil la suit, pour que les captures se comparent à leurs références.
 */

const DIMANCHE_SOIR: WeekWorldOptions = { today: '2026-11-15', serverNow: '2026-11-15T16:30:00Z' }
const MERCREDI_MIDI: WeekWorldOptions = { today: '2026-11-18', serverNow: '2026-11-18T11:00:00Z' }
const LUNDI_MATIN: WeekWorldOptions = { today: '2026-11-16', serverNow: '2026-11-16T07:00:00Z' }
const MARDI_MIDI: WeekWorldOptions = { today: '2026-11-17', serverNow: '2026-11-17T10:30:00Z' }
const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** Le navigateur de Léa : sa page, et ce que la garde y relève. */
interface LeaBrowser {
  page: Page
  problems: string[]
}

const test = guarded.extend<{ at: WeekWorldOptions; world: WeekWorld; sam: void; lea: LeaBrowser }>({
  at: [DIMANCHE_SOIR, { option: true }],
  serviceWorkers: 'block',
  world: async ({ at }, provide) => provide(new WeekWorld(at)),
  sam: [
    async ({ world, context, page }, provide) => {
      await world.connect(context, SAM)
      await installClock(page, new Date(world.serverNow))
      await provide()
    },
    { auto: true },
  ],
  lea: async ({ world, browser }, provide, info) => {
    const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, locale, timezoneId, baseURL } = info.project.use
    const context = await browser.newContext({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, locale, timezoneId, baseURL, serviceWorkers: 'block' })
    await world.connect(context, LEA)
    const page = await context.newPage()
    await installClock(page, new Date(world.serverNow))
    const problems = await surveille(page)
    await provide({ page, problems })
    await context.close()
    expect(problems, 'violations de CSP, erreurs de console ou exceptions du navigateur de Léa').toEqual([])
  },
})

const capture = capturesOf('semaine-frigo', { '07-semaine': '68-pc' })

// Une case à cocher se touche par son étiquette, qui l'enveloppe : c'est elle qu'on mesure (comme dans placement.spec.ts).
async function tooSmall(page: Page) {
  return page.locator(`${CONTROLES}, label:has(> input[type=checkbox])`).evaluateAll((elements) =>
    elements
      .filter((element) => !(element instanceof HTMLInputElement && element.type === 'checkbox'))
      .map((element) => ({ name: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName, box: element.getBoundingClientRect() }))
      .filter(({ name, box }) => name !== 'Aller au contenu' && box.width > 0 && (box.height < 44 || box.width < 44))
      .map(({ name, box }) => `${name} ${Math.round(box.width)}×${Math.round(box.height)}`),
  )
}

/** Chaque morceau de texte d'un élément : le nombre de lignes qu'il prend à l'écran (un mot coupé en prend deux), son haut et son bas. */
async function textLines(element: Locator) {
  return element.evaluate((root) => {
    const pieces: Record<string, { lines: number; top: number; bottom: number }> = {}
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const text = node.textContent?.trim()
      if (!text) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      const rects = [...range.getClientRects()]
      pieces[text] = {
        lines: new Set(rects.map(({ top }) => Math.round(top))).size,
        top: Math.min(...rects.map(({ top }) => top)),
        bottom: Math.max(...rects.map(({ bottom }) => bottom)),
      }
    }
    return pieces
  })
}

/** Ce que chaque écran doit tenir : des cibles de 44 px, aucun défilement horizontal, aucune violation axe. */
async function accessible(page: Page) {
  await settle(page)
  expect(await tooSmall(page)).toEqual([])
  await expectNoHorizontalScroll(page)
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
}

const meals = (page: Page) => page.getByRole('region', { name: 'Les repas' })
/** Le retour du détail d'un jour : un lien sur sa page au téléphone, le bouton de son panneau sur PC. */
const backToWeek = (page: Page) => page.getByRole('link', { name: 'Retour à la semaine' }).or(page.getByRole('button', { name: 'Retour à la semaine' }))
const bubble = (page: Page) => page.locator('.bulle')

/** La semaine de référence (capture 07) : les dîners de dimanche à jeudi pris à deux, le passé noté. */
function referenceWeek(world: WeekWorld) {
  world.stock('lasagnes', 4, 'fridge', world.day(2))
  world.stock('gratin', 2, 'fridge', world.day(3))
  world.stock('curry', 4, 'freezer', '2027-02-13')
  world.stock('chili', 12, 'freezer', '2027-01-08')
  world.noteThePast()
}

function plannedWeek(world: WeekWorld) {
  referenceWeek(world)
  for (const [offset, dish] of [
    [0, 'lasagnes'],
    [1, 'lasagnes'],
    [2, 'gratin'],
    [3, 'curry'],
    [4, 'curry'],
  ] as const) {
    world.plan(world.day(offset), 'dinner', dish)
  }
}

async function center(element: Locator) {
  const box = await element.boundingBox()
  if (box === null) throw new Error('élément hors page')
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/**
 * Le prochain appui ou lâcher de la souris ne passe à l'appli que s'il tombe dans `element` ; tombé à côté, il est arrêté avant elle,
 * avec ce qui le suit (le clic, le geste qui le défait), jusqu'à `lift`. Sur iPhone, WebKit fait défiler la page après coup (il
 * révèle ce qui a pris le focus, rend le défilement qu'axe a emprunté) : entre la mesure et le geste, la page a pu bouger.
 */
const guardNextButton = (element: Locator) =>
  element.evaluateHandle((expected) => {
    const types = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']
    let verdict: 'hit' | 'miss' | null = null
    const judge = (event: Event) => {
      verdict ??= event.target instanceof Node && expected.contains(event.target) ? 'hit' : 'miss'
      if (verdict === 'hit') return
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    for (const type of types) window.addEventListener(type, judge, true)
    return {
      verdict: () => verdict,
      lift: () => {
        for (const type of types) window.removeEventListener(type, judge, true)
      },
    }
  })

const GESTURE_ATTEMPTS = 5

/**
 * Appuie (`down`) ou lâche (`up`) la souris au centre de `element`, et seulement là : le geste tombé à côté est défait sans que l'appli
 * n'en voie rien, puis rejoué. `beforeGesture` se joue la souris au-dessus de l'élément. Rend le point du geste.
 */
async function gestureOn(page: Page, element: Locator, button: 'down' | 'up', beforeGesture: () => Promise<void> = async () => {}) {
  for (let attempt = 1; attempt <= GESTURE_ATTEMPTS; attempt++) {
    const point = await center(element)
    await page.mouse.move(point.x, point.y)
    await beforeGesture()
    const guard = await guardNextButton(element)
    await page.mouse[button]()
    await expect.poll(() => guard.evaluate((judged) => judged.verdict())).not.toBeNull()
    const hit = (await guard.evaluate((judged) => judged.verdict())) === 'hit'
    // Le geste inverse, arrêté lui aussi, rend la souris dans l'état où l'appli la croit encore.
    if (!hit) await (button === 'down' ? page.mouse.up() : page.mouse.down())
    await guard.evaluate((judged) => judged.lift())
    await guard.dispose()
    if (hit) return point
  }
  throw new Error(`la souris tombe à côté de la cible, ${GESTURE_ATTEMPTS} fois de suite`)
}

/**
 * Glisse une carte à la souris sur une cible (qui paraît à la prise de la carte) ; `whileCarried` se joue avant de la lâcher. Carte
 * en main, la page défile jusqu'à la cible, comme sous la molette : au bord de l'écran, elle serait sous la barre du bas.
 */
async function drag(page: Page, card: Locator, target: Locator, whileCarried: () => Promise<void> = async () => {}) {
  await card.scrollIntoViewIfNeeded()
  const start = await gestureOn(page, card, 'down')
  await page.mouse.move(start.x, start.y + 20)
  await expect(target).toBeVisible()
  await target.evaluate((element) => element.scrollIntoView({ block: 'center' }))
  const end = await center(target)
  for (let step = 1; step <= 10; step++) await page.mouse.move(start.x + ((end.x - start.x) * step) / 10, start.y + ((end.y - start.y) * step) / 10)
  await expect(target).toHaveAttribute('data-over')
  await whileCarried()
  // Une capture de la page entière la redimensionne et peut la faire défiler : la carte se lâche là où la cible est alors.
  await gestureOn(page, target, 'up', () => expect(target).toHaveAttribute('data-over'))
}

test.describe('dimanche 15, 17 h 30', () => {
  test('1. Popote place les parts : les soirs de dimanche à jeudi, le frigo avant le congélateur, le chili libre, rien d’écrit avant « Ça me va »', async ({ page, world }) => {
    referenceWeek(world)
    world.fresh = 6
    await page.goto('/semaine')
    await expect(bubble(page)).toContainText('6 parts toutes prêtes ! Je les place dans votre semaine ?')
    await accessible(page)
    await capture(page, '01-placer-vide')

    await page.getByRole('button', { name: 'Oui, place-les' }).click()
    const sheet = page.getByRole('dialog', { name: 'Je remplis quels repas ?' })
    await expect(sheet.getByRole('checkbox', { name: 'Les soirs' })).toBeChecked()
    await expect(sheet.getByRole('checkbox', { name: 'Les midis' })).not.toBeChecked()
    await accessible(page)
    await capture(page, '02-placer-repas')
    await sheet.getByRole('button', { name: 'C’est ça' }).click()

    await expect(bubble(page)).toContainText('Vos dîners jusqu’à jeudi. Le frigo d’abord, le congélateur ensuite. Ça te va ?')
    await expect(page.getByText('Il reste 12 parts de chili au congélateur.')).toBeVisible()
    for (const [day, dish] of [
      ['dimanche 15', 'lasagnes'],
      ['lundi 16', 'lasagnes'],
      ['mardi 17', 'gratin'],
      ['mercredi 18', 'curry'],
      ['jeudi 19', 'curry'],
    ]) {
      await expect(meals(page).getByText(new RegExp(`^${day}, soir\\s: ${dish}, pour Sam et Léa`))).toBeVisible()
    }
    expect(world.sent.map(({ path }) => path), 'rien d’écrit avant « Ça me va », hors le choix des repas').toEqual(['/me/placement-settings'])
    await accessible(page)
    await capture(page, '04-placer-semaine')

    await page.getByRole('button', { name: 'Ça me va' }).click()
    await expect(page.getByText('Semaine prête')).toBeVisible()
    await capture(page, '05-placer-tampon')
    await expect(bubble(page)).toContainText('C’est posé !')
    await expect(meals(page).getByRole('button', { name: /^jeudi 19, soir : curry, pour Sam et Léa/ })).toBeVisible()
    expect(world.sent.map(({ path }) => path)).toEqual(['/me/placement-settings', '/me/placements'])
    expect(world.freePortions('chili')).toHaveLength(12)
    await accessible(page)
    await capture(page, '06-placer-pose')
  })

  test('3. des parts du frigo qu’aucun repas ne prend avant leur date : « Congèle-les » ouvre « Congeler » sur elles, sans rien écrire', async ({ page, world }) => {
    plannedWeek(world)
    world.stock('gratin', 2, 'fridge', world.day(3))
    world.priorityBubble = { kind: 'unplaced_portions', count: 2, dish_id: DISHES.gratin.dish_id, dish_short_name: 'gratin', due_on: world.day(3), freezable: 'yes' }
    await page.goto('/semaine')
    await expect(bubble(page)).toContainText('2 parts de gratin ne sont prévues nulle part avant')
    await expect(page.getByRole('button', { name: 'Place-les' })).toBeVisible()
    await accessible(page)

    await page.getByRole('link', { name: 'Congèle-les' }).click()

    await expect(page).toHaveURL(`/frigo/plat/${DISHES.gratin.dish_id}`)
    const sheet = page.getByRole('dialog')
    await expect(sheet.getByRole('heading', { name: 'Combien ?' })).toBeFocused()
    await expect(sheet.getByRole('button', { name: 'Congeler 2 parts' })).toBeVisible()
    expect(world.sent).toEqual([])
  })

  test('3 bis. un plat à vérifier : « Congèle-les » se lit d’un tenant, « à vérifier » en dessous, sans couper le verbe', async ({ page, world }) => {
    plannedWeek(world)
    world.stock('gratin', 2, 'fridge', world.day(3))
    world.priorityBubble = { kind: 'unplaced_portions', count: 2, dish_id: DISHES.gratin.dish_id, dish_short_name: 'gratin', due_on: world.day(3), freezable: 'check' }
    await page.goto('/semaine')
    const freeze = page.getByRole('link', { name: 'Congèle-les à vérifier' })
    await expect(freeze).toBeVisible()
    await page.evaluate(() => document.fonts.ready)

    const { 'Congèle-les': verb, 'à vérifier': toCheck } = await textLines(freeze)
    expect([verb?.lines, toCheck?.lines], 'chacun sur une ligne').toEqual([1, 1])
    expect(toCheck!.top, '« à vérifier » sous le verbe, pas dans une colonne à côté').toBeGreaterThanOrEqual(verb!.bottom - 1)
  })

  test('4. Sam passe mardi soir à « Sam » seul : la part de Léa redevient libre, la carte ne porte plus que S, Léa le voit', async ({ page, world, lea }) => {
    plannedWeek(world)
    await page.goto('/semaine')
    const tuesday = meals(page).getByRole('button', { name: /^mardi 17, soir : gratin, pour Sam et Léa/ })
    await expect(tuesday).toBeVisible()
    await accessible(page)
    await capture(page, '07-semaine')

    await tuesday.click()
    const sheet = page.getByRole('dialog', { name: 'Mardi soir' })
    const forWhom = sheet.getByRole('group', { name: 'Pour qui ?' })
    await expect(forWhom.getByRole('button', { name: 'Vous deux' })).toHaveAttribute('aria-pressed', 'true')
    await accessible(page)
    await capture(page, '08-semaine-feuille')
    await forWhom.scrollIntoViewIfNeeded()
    await capture(page, '09-semaine-pour-qui')

    await forWhom.getByRole('button', { name: 'Sam' }).click()

    await expect(sheet).toBeHidden()
    await expect(bubble(page)).toContainText('La part de gratin de Léa redevient libre.')
    await expect(meals(page).getByRole('button', { name: /^mardi 17, soir : gratin, pour Sam(,|$)/ })).toBeVisible()
    expect(world.sent).toEqual([
      expect.objectContaining({
        path: '/meal-changes',
        body: expect.objectContaining({
          day: '2026-11-17',
          meal: 'dinner',
          persons: [
            { person_id: SAM, slot_version: 1, plan: { kind: 'portion', dish_id: DISHES.gratin.dish_id } },
            { person_id: LEA, slot_version: 1, plan: { kind: 'empty' } },
          ],
        }),
      }),
    ])
    expect(world.freePortions('gratin')).toHaveLength(1)
    await accessible(page)
    await capture(page, '10-semaine-sam')

    await lea.page.goto('/semaine')
    await expect(meals(lea.page).getByRole('button', { name: /^mardi 17, soir : gratin, pour Sam(,|$)/ })).toBeVisible()
    await expect(meals(lea.page).getByRole('button', { name: /^mardi 17, soir : gratin, pour Sam et Léa/ })).toHaveCount(0)
  })

  test('5. Sam glisse le curry de mercredi soir sur mardi midi : « à sortir demain soir » ; après sa date, les lasagnes sont refusées avec leur phrase', async ({
    page,
    world,
    problemes,
  }) => {
    plannedWeek(world)
    await page.goto('/semaine')
    const curry = meals(page).getByRole('button', { name: /^mercredi 18, soir : curry, pour Sam et Léa/ })
    await expect(curry).toBeVisible()

    await drag(page, curry, meals(page).getByRole('button', { name: 'Mettre ici : mardi 17, midi' }), () => capture(page, '11-semaine-glisse'))

    await expect(bubble(page)).toHaveText('Curry mardi midi. À sortir demain soir, du coup.')
    await expect(meals(page).getByRole('button', { name: /^mardi 17, midi : curry, pour Sam et Léa, à sortir demain soir/ })).toBeVisible()
    expect(world.sent).toEqual([expect.objectContaining({ path: '/meal-moves', body: expect.objectContaining({ from: expect.objectContaining({ day: '2026-11-18', meal: 'dinner' }), to: expect.objectContaining({ day: '2026-11-17', meal: 'lunch' }) }) })])
    await accessible(page)
    await capture(page, '12-semaine-curry')

    const lasagnes = meals(page).getByRole('button', { name: /^lundi 16, soir : lasagnes, pour Sam et Léa/ })
    await drag(page, lasagnes, meals(page).getByRole('button', { name: 'Mettre ici : mercredi 18, soir' }))

    await expect(bubble(page)).toHaveText('Trop tard pour les parts de lasagnes : elles sont à manger avant mardi.')
    await expect(lasagnes).toBeVisible()
    // Le refus du serveur (422) s'inscrit dans la console du navigateur : c'est lui que le scénario attend, et seulement lui.
    expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 422/)])
  })
})

test.describe('mardi 17, midi : « Autre chose : kebab-frites », dit à Popote', () => {
  test.use({ at: MARDI_MIDI })

  const fateQuestion = (dish: string) => `Et ta part de ${dish} ? Tu as mangé autre chose.`
  // Les noms se lisent en entier : sur PC, la suggestion « Reste quoi au congélateur ? » de la colonne de Popote contient « Au congélateur ».

  test('39. « Et ta part de lasagnes ? » : « Au congélateur » offert ; « Au frigo » garde sa date et propose ce soir ; pour le gratin, il est éteint avec sa raison', async ({
    page,
    world,
    lea,
  }) => {
    const [lasagnes] = world.stock('lasagnes', 1, 'fridge', world.day(2))
    world.stock('gratin', 1, 'fridge', world.day(2))
    world.plan(world.today, 'lunch', 'lasagnes', [LEA])
    world.plan(world.today, 'lunch', 'gratin', [SAM])
    world.noteThePast()
    world.ateOther(world.today, 'lunch', LEA, 'kebab-frites')
    world.ateOther(world.today, 'lunch', SAM, 'kebab-frites')

    await lea.page.goto('/frigo')
    await expect(bubble(lea.page)).toContainText(fateQuestion('lasagnes'))
    for (const fate of ['Au frigo', 'Au congélateur', 'À la poubelle']) await expect(lea.page.getByRole('button', { name: fate, exact: true })).toBeEnabled()
    await accessible(lea.page)
    expect(world.sent, 'Popote ne choisit jamais : rien n’est écrit avant la réponse').toEqual([])

    await lea.page.getByRole('button', { name: 'Au frigo' }).click()

    await expect(bubble(lea.page)).toContainText('Je te la mets ce soir ?')
    await expect(lea.page.getByRole('button', { name: 'Non' })).toBeEnabled()
    expect(world.find(lasagnes!).due_on, 'la date limite ne change pas').toBe(world.day(2))
    await accessible(lea.page)
    await lea.page.getByRole('button', { name: 'Oui' }).click()

    await expect(bubble(lea.page)).toContainText('Lasagnes ce soir.')
    expect(world.slot(world.today, 'dinner', LEA).plan).toMatchObject({ kind: 'portion', portion_id: lasagnes })
    expect(world.sent.map(({ path, body }) => ({ path, body }))).toEqual([
      { path: `/parts/${lasagnes}/fates`, body: { id: expect.any(String), fate: 'fridge', version: 1 } },
      { path: '/meal-changes', body: expect.objectContaining({ day: world.today, meal: 'dinner', persons: [expect.objectContaining({ person_id: LEA, plan: expect.objectContaining({ portion_id: lasagnes }) })] }) },
    ])

    await page.goto('/frigo')
    await expect(bubble(page)).toContainText(fateQuestion('gratin'))
    const freezer = page.getByRole('button', { name: 'Au congélateur', exact: true })
    await expect(freezer).toBeDisabled()
    await expect(freezer).toHaveAccessibleDescription('La recette ne se congèle pas.')
    await accessible(page)
  })

  test('40. le curry sorti lundi : « Au congélateur » éteint, « Elle a déjà été décongelée : elle ne se recongèle pas. » ; « À la poubelle » la jette', async ({
    page,
    world,
  }) => {
    const [curry] = world.stock('curry', 1, 'freezer', '2027-02-13')
    world.takeOut(curry!, world.day(-1))
    world.plan(world.today, 'lunch', 'curry', [SAM])
    world.noteThePast()
    world.ateOther(world.today, 'lunch', SAM, 'kebab-frites')

    await page.goto('/frigo')
    await expect(bubble(page)).toContainText(fateQuestion('curry'))
    const freezer = page.getByRole('button', { name: 'Au congélateur', exact: true })
    await expect(freezer).toBeDisabled()
    await expect(freezer).toHaveAccessibleDescription('Elle a déjà été décongelée : elle ne se recongèle pas.')
    await accessible(page)

    await page.getByRole('button', { name: 'À la poubelle' }).click()

    await expect(bubble(page)).not.toContainText(fateQuestion('curry'))
    expect(world.sent.map(({ path, body }) => ({ path, body }))).toEqual([{ path: `/parts/${curry}/fates`, body: { id: expect.any(String), fate: 'trash', version: 1 } }])
  })

  test('65. sans réponse, la part reste liée à mardi midi et la question reste sur l’accueil et dans la bulle du frigo ; « Au congélateur » la congèle', async ({
    page,
    world,
  }) => {
    const [lasagnes] = world.stock('lasagnes', 1, 'fridge', world.day(2))
    world.plan(world.today, 'lunch', 'lasagnes', [SAM])
    world.noteThePast()
    world.ateOther(world.today, 'lunch', SAM, 'kebab-frites')

    await page.goto('/')
    await expect(bubble(page)).toContainText(fateQuestion('lasagnes'))
    await page.goto('/frigo')
    await expect(bubble(page)).toContainText(fateQuestion('lasagnes'))
    await page.reload()
    await expect(bubble(page)).toContainText(fateQuestion('lasagnes'))
    expect(world.freePortions('lasagnes'), 'la part reste liée à mardi midi').toEqual([])
    expect(world.sent, 'Popote ne choisit jamais : rien n’est écrit sans réponse').toEqual([])

    await page.getByRole('button', { name: 'Au congélateur', exact: true }).click()

    await expect(bubble(page)).not.toContainText(fateQuestion('lasagnes'))
    expect(world.sent.map(({ path, body }) => ({ path, body }))).toEqual([{ path: `/parts/${lasagnes}/fates`, body: { id: expect.any(String), fate: 'freezer', version: 1 } }])
    // Au téléphone, le congélateur est un onglet ; sur PC, une colonne déjà ouverte.
    const freezerTab = page.getByRole('tab', { name: 'Congélateur' })
    if (await freezerTab.isVisible()) await freezerTab.click()
    await expect(page.getByRole('tabpanel', { name: 'Congélateur' }).or(page.getByRole('region', { name: 'Congélateur' }))).toContainText('lasagnes')
    await page.goto('/')
    await expect(bubble(page)).not.toContainText('Et ta part')
  })
})

test.describe('mercredi 18, midi', () => {
  test.use({ at: MERCREDI_MIDI })

  test('6. deux repas d’hier pas notés : « Oui, mangé », puis « Rien » ; « Et ta part de gratin ? » « Au frigo » ; hier est complet, « Je te la mets ce soir ? »', async ({
    page,
    world,
  }) => {
    world.stock('curry', 2, 'fridge', world.day(1))
    world.stock('gratin', 2, 'fridge', world.day(1))
    world.plan(world.day(-1), 'lunch', 'curry', [SAM])
    world.plan(world.day(-1), 'dinner', 'gratin', [SAM])
    world.noteThePast()
    await page.goto('/semaine')
    await expect(bubble(page)).toContainText('Hier, 2 repas pas notés. On les rattrape ?')
    await accessible(page)
    await capture(page, '19-hier')

    await page.getByRole('button', { name: 'Oui', exact: true }).click()
    const sheet = page.getByRole('dialog', { name: 'Les repas pas notés' })
    await expect(sheet.getByRole('heading', { name: 'Hier midi : tu avais prévu une part de curry : mangée ?' })).toBeVisible()
    await accessible(page)
    await capture(page, '20-hier-midi')
    await sheet.getByRole('button', { name: 'Oui, mangé' }).click()

    await expect(sheet.getByRole('heading', { name: 'Hier soir : tu avais prévu une part de gratin : mangée ?' })).toBeVisible()
    await capture(page, '22-hier-soir')
    // « Autre chose » ouvre la saisie d'« Aujourd'hui », visée sur ce repas ; fermée sans rien dire, la question revient.
    await sheet.getByRole('button', { name: 'Autre chose' }).click()
    const saying = page.getByRole('dialog', { name: 'Qu’as-tu mangé ?' })
    await expect(saying).toContainText('Hier soir : dis-le-moi, je le note.')
    await accessible(page)
    await saying.getByRole('button', { name: 'Fermer' }).click()
    await expect(saying).toBeHidden()
    await sheet.getByRole('button', { name: 'Rien' }).click()

    await expect(sheet.getByText('Hier soir : rien.')).toBeVisible()
    const fate = sheet.getByRole('group', { name: 'Et ta part de gratin ?' })
    await fate.getByRole('button', { name: 'Au frigo' }).click()
    await expect(fate.getByRole('button', { name: 'Au frigo' })).toHaveAttribute('aria-pressed', 'true')
    await accessible(page)
    await capture(page, '23-hier-recap')
    await sheet.getByRole('button', { name: 'Noter' }).click()

    await expect(sheet.getByText('Mardi est complet.')).toBeVisible()
    await expect(sheet.getByRole('heading', { name: 'Je te la mets ce soir ?' })).toBeVisible()
    expect(world.freePortions('gratin').map(({ due_on }) => due_on)).toEqual(['2026-11-19', '2026-11-19'])
    await accessible(page)
    await capture(page, '25-hier-ce-soir')
    await sheet.getByRole('button', { name: 'Oui', exact: true }).click()

    await expect(meals(page).getByRole('button', { name: /^Ce soir : gratin, pour Sam(,|$)|^mercredi 18, soir : gratin, pour Sam(,|$)/ })).toBeVisible()
    expect(world.sent.map(({ path, body }) => ({ path, body }))).toEqual([
      { path: '/catch-up-answers', body: expect.objectContaining({ day: '2026-11-17', meal: 'lunch', answer: 'eaten_planned' }) },
      { path: '/catch-up-answers', body: expect.objectContaining({ day: '2026-11-17', meal: 'dinner', answer: 'nothing', part_fate: 'fridge' }) },
      { path: '/meal-changes', body: expect.objectContaining({ day: '2026-11-18', meal: 'dinner' }) },
    ])
    await capture(page, '26-hier-complet')
  })

  test('8. Sam passe ses amandes de 30 à 50 g : la ligne et les jauges suivent ; au-delà de 7 jours, rien ne se change', async ({ page, world }) => {
    world.stock('curry', 2, 'fridge', world.day(1))
    world.noteThePast()
    const line = { kind: 'food', provenance: 'known_food', estimated: false, values_unknown: false, entry_id: '00000000-0000-4000-8000-0000000000b1', editable: true } as const
    world.note(world.day(-1), SAM, 'lunch', { ...line, line_id: '00000000-0000-4000-8000-0000000000c1', label: 'salade de lentilles', quantity: { amount: 300, unit: 'g' }, kcal: 1696, protein_g: 90, line_version: 1 })
    world.note(world.day(-1), SAM, 'rest', { ...line, line_id: '00000000-0000-4000-8000-0000000000c2', label: 'amandes', quantity: { amount: 30, unit: 'g' }, kcal: 180, protein_g: 6, line_version: 1 })
    world.note(world.day(-8), SAM, 'rest', { ...line, line_id: '00000000-0000-4000-8000-0000000000c3', label: 'amandes', quantity: { amount: 30, unit: 'g' }, kcal: 180, protein_g: 6, line_version: 1 })
    await page.goto(`/semaine/jour/${world.day(-1)}`)
    const energy = page.getByRole('progressbar', { name: /^Énergie : 1\s876 sur 2\s400 kcal$/ })
    await expect(energy).toBeVisible()
    await accessible(page)
    await capture(page, '27-jour')

    await page.getByRole('button', { name: /^amandes/ }).click()
    const sheet = page.getByRole('dialog', { name: 'amandes' })
    await sheet.getByRole('spinbutton', { name: 'Grammes' }).fill('50')
    await accessible(page)
    await capture(page, '28-jour-amandes')
    await sheet.getByRole('button', { name: 'Enregistrer' }).click()

    await expect(sheet).toBeHidden()
    await expect(page.getByRole('button', { name: /^amandes.*300\skcal/ })).toBeVisible()
    await expect(page.getByRole('progressbar', { name: /^Énergie : 1\s996 sur 2\s400 kcal$/ })).toBeVisible()
    await expect(page.getByRole('progressbar', { name: /^Protéines : 100 sur 160 g$/ })).toBeVisible()
    expect(world.sent).toEqual([{ path: '/meal-lines/00000000-0000-4000-8000-0000000000c2', key: expect.any(String), ifMatch: '"v1"', body: { quantity: { amount: 50, unit: 'g' } } }])

    await page.goto(`/semaine/jour/${world.day(-8)}`)
    await expect(page.getByText(/^amandes/)).toBeVisible()
    await expect(page.getByRole('button', { name: /^amandes/ })).toHaveCount(0)
  })

  test('9. le bilan : un jour où seul un yaourt est noté reste hors des moyennes ; « rien », « rien » et un yaourt font un jour complet à 60 kcal', async ({ page }) => {
    await page.goto('/semaine')
    await page.getByRole('link', { name: 'Le bilan' }).click()
    const table = page.getByRole('table')
    await expect(table).toBeVisible()
    const rows = table.getByRole('row')
    await expect(rows.filter({ hasText: 'jeudi 12 novembre' })).toContainText('incomplet')
    await expect(rows.filter({ hasText: 'vendredi 13 novembre' })).toContainText(/60\skcal.*4\sg.*complet, hors de tes objectifs/)
    await accessible(page)
    await capture(page, '31-bilan')
  })

  test('11. Sam ouvre le frigo : le mot de la porte et la tuile de l’accueil disent le même nombre, sans les parts à jeter', async ({ page }) => {
    await page.goto('/')
    const tile = page.getByRole('link', { name: /^Frigo : / })
    await expect(tile).toHaveAccessibleName('Frigo : 9 parts, 2 à jeter')
    await tile.click()

    await expect(page.getByText('Sur la porte : 9 parts, 2 à jeter')).toBeAttached()
    await page.waitForFunction(() => document.querySelector('[data-door]')?.getAnimations().length === 0)
    await accessible(page)
    await capture(page, '34-frigo-ouvert')
  })
})

// Un essai par écran : les quatre ensemble, avec leurs huit passages d'axe, prenaient 18 s des 30 permises et dépassaient sur un runner lent.
const WEEK_SCREENS: [string, (world: WeekWorld) => string][] = [
  ['la semaine', () => '/semaine'],
  ['le jour d’hier', (world) => `/semaine/jour/${world.day(-1)}`],
  ['le bilan', () => '/semaine/bilan'],
  ['le frigo', () => '/frigo'],
]
for (const [screen, pathIn] of WEEK_SCREENS) {
  test(`${screen}, à 320 px puis le texte à 200 % : rien ne déborde, chaque cible fait 44 px, aucune violation`, async ({ page, world }) => {
    plannedWeek(world)
    await page.setViewportSize({ width: 320, height: 640 })
    await page.goto(pathIn(world))
    await accessible(page)
    await page.setViewportSize({ width: 640, height: 900 })
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%'
    })
    await accessible(page)
  })
}

/** De combien, en px, le texte d'un élément sort de la boîte qui doit le tenir (son plus proche ancêtre `box`) ou de l'écran ; 0 s'il y tient. */
const spill = (text: Locator, box: string) =>
  text.evaluate((element, selector) => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const inner = range.getBoundingClientRect()
    const outer = element.closest(selector)!.getBoundingClientRect()
    return Math.round(Math.max(0, inner.right - Math.min(outer.right, document.documentElement.clientWidth), inner.bottom - outer.bottom))
  }, box)

test('un « autre chose » d’un seul mot de 60 lettres, le plafond de l’API, se coupe dans sa carte de la semaine, dans sa feuille et dans le bloc Soir de son jour', async ({ page, world }) => {
  const word = 'x'.repeat(60)
  referenceWeek(world)
  world.planOther(world.day(1), 'dinner', word)
  await page.goto('/semaine')
  const card = meals(page).getByText(word, { exact: true })
  await expect(card).toBeVisible()
  await settle(page)
  expect(await spill(card, '[aria-hidden="true"]'), 'le nom reste dans sa carte').toBe(0)
  await expectNoHorizontalScroll(page)

  await card.click()
  const inSheet = page.getByRole('dialog').getByText(word, { exact: true })
  await expect(inSheet).toBeVisible()
  await settle(page)
  expect(await spill(inSheet, '.bloc'), 'le nom reste dans le bloc du plat de sa feuille').toBe(0)

  await page.goto(`/semaine/jour/${world.day(1)}`)
  const planned = page.getByText(`Prévu\u202f: ${word}`)
  await expect(planned).toBeVisible()
  await settle(page)
  expect(await spill(planned, 'section'), 'le plat prévu reste dans son bloc').toBe(0)
  await expectNoHorizontalScroll(page)
})

test('le bilan d’un membre au prénom de 30 signes, le plafond du compte : le titre passe à la ligne dans sa pastille et dans l’écran', async ({ page, world }) => {
  const name = 'Marie-Charlotte de Montmorency'
  world.people.find(({ person_id }) => person_id === LEA)!.first_name = name
  world.noteThePast()
  await page.goto('/semaine/bilan')
  await page.getByRole('group', { name: 'Le bilan de' }).getByRole('button', { name }).click()
  const title = page.getByRole('heading', { level: 1, name: `La semaine de ${name}` })
  await expect(title).toBeVisible()
  await settle(page)
  expect(await spill(title, 'h1'), 'le titre reste dans sa pastille').toBe(0)
  await expectNoHorizontalScroll(page)
})

test('au mouvement réduit, la semaine prête se pose sans confettis ni tampon qui tourne', async ({ page, world }) => {
  referenceWeek(world)
  world.fresh = 6
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/semaine')
  await page.getByRole('button', { name: 'Oui, place-les' }).click()
  await page.getByRole('dialog', { name: 'Je remplis quels repas ?' }).getByRole('button', { name: 'C’est ça' }).click()
  await expect(bubble(page)).toContainText('Ça te va ?')
  // Le calque des confettis ne vit que le temps du jet : on guette son ajout plutôt que sa présence.
  await page.evaluate(() => {
    const watched = window as Window & { confettiThrown?: boolean }
    watched.confettiThrown = false
    new MutationObserver(() => {
      watched.confettiThrown ||= document.querySelector('[data-confettis]') !== null
    }).observe(document.body, { childList: true, subtree: true })
  })
  await page.getByRole('button', { name: 'Ça me va' }).click()
  await expect(bubble(page)).toContainText('C’est posé !')
  const stamp = page.locator('[data-tampon="arrive"]')
  await expect(stamp).toBeVisible()
  // Motion ne pose un `transform` en ligne que pour faire tourner le tampon ; son inclinaison de repos vient de `.tampon`.
  expect(await stamp.evaluate((element) => (element as HTMLElement).style.transform)).toBe('')
  expect(await page.evaluate(() => (window as Window & { confettiThrown?: boolean }).confettiThrown)).toBe(false)
})

/** Une ligne notée à la main dans le détail d'un jour, à son poids. */
const food = (line_id: string, label: string, grams: number, kcal: number, protein_g: number) =>
  ({ kind: 'food', provenance: 'known_food', estimated: false, values_unknown: false, entry_id: line_id, editable: true, line_id, label, quantity: { amount: grams, unit: 'g' }, kcal, protein_g, line_version: 1 }) as const

/** La dernière colonne d'une ligne du tableau du bilan : l'état du jour. */
const reviewState = (page: Page, day: string) => page.getByRole('table').getByRole('row').filter({ hasText: day }).getByRole('cell').last()

test.describe('dimanche 15, 17 h 30, la suite', () => {
  test('56. Léa n’a jamais dit quels repas remplir : quand Sam place, Popote dit « Pour Léa, je remplis ses soirs. »', async ({ page, world }) => {
    referenceWeek(world)
    world.fresh = 6
    world.defaultsFor = [{ person_id: LEA, first_name: 'Léa' }]
    await page.goto('/semaine')
    await page.getByRole('button', { name: 'Oui, place-les' }).click()
    await page.getByRole('dialog', { name: 'Je remplis quels repas ?' }).getByRole('button', { name: 'C’est ça' }).click()

    await expect(bubble(page)).toContainText('Ça te va ?')
    await expect(page.getByText('Pour Léa, je remplis ses soirs.')).toBeVisible()
    await accessible(page)
  })

  test('59. « Resto » demain midi et « pas là » demain soir se montrent prévus, jamais « rien de prévu »', async ({ page, world }) => {
    referenceWeek(world)
    world.planOther(world.day(1), 'lunch', 'Resto')
    world.away(world.day(1), 'dinner', SAM)
    world.away(world.day(1), 'dinner', LEA)
    await page.goto('/semaine')

    await expect(meals(page).getByRole('button', { name: /^lundi 16, midi : Resto, pour Sam et Léa/ })).toBeVisible()
    await expect(meals(page).getByText(/^lundi 16, soir\s: pas là/)).toBeVisible()
    await expect(meals(page).getByText(/^lundi 16, (midi|soir)\s: rien de prévu/)).toHaveCount(0)
    await expect(meals(page).getByText(/^dimanche 15, soir\s: rien de prévu/)).toBeVisible()
    await accessible(page)
  })
})

test.describe('mercredi 18, midi, la suite', () => {
  test.use({ at: MERCREDI_MIDI })

  test('70. Sam rattrape le repas d’hier midi de Léa : « Autre chose » le dit à Popote, au nom de Léa, sur sa part prévue', async ({ page, world }) => {
    const [curry] = world.stock('curry', 1, 'fridge', world.day(1))
    world.plan(world.day(-1), 'lunch', 'curry', [LEA])
    world.noteThePast()
    await page.goto(`/semaine/jour/${world.day(-1)}`)
    await page.getByRole('group', { name: 'La journée de' }).getByRole('button', { name: 'Léa' }).click()
    await page.getByRole('region', { name: 'Midi' }).getByRole('button', { name: 'Noter ce repas' }).click()

    const sheet = page.getByRole('dialog', { name: 'Les repas de Léa' })
    await expect(sheet.getByRole('heading', { name: 'Hier midi : Léa avait prévu une part de curry : mangée ?' })).toBeVisible()
    await sheet.getByRole('button', { name: 'Autre chose' }).click()
    const saying = page.getByRole('dialog', { name: 'Qu’as-tu mangé ?' })
    await expect(saying).toContainText('Hier midi, pour Léa : dis-le-moi, je le note.')
    await accessible(page)
    await saying.getByRole('textbox').fill('Une salade niçoise')
    await saying.getByRole('textbox').press('Enter')

    await expect(saying).toContainText('C’est noté.')
    expect(world.sent.filter(({ path }) => path.endsWith('/messages')).map(({ body }) => body)).toEqual([
      expect.objectContaining({ text: 'Une salade niçoise', target: { day: world.day(-1), meal: 'lunch', portion_id: curry, person_id: LEA } }),
    ])
  })

  test('71. Sam donne les vraies valeurs de sa part de tarte estimée, puis ajoute à Popote une pomme dans le reste de sa journée d’hier', async ({ page, world }) => {
    world.noteThePast()
    const TART = '00000000-0000-4000-8000-0000000000c1'
    world.note(world.day(-1), SAM, 'rest', {
      kind: 'free',
      provenance: 'estimate',
      estimated: true,
      values_unknown: false,
      entry_id: TART,
      editable: true,
      line_id: TART,
      label: 'part de tarte',
      quantity: null,
      kcal: 300,
      protein_g: 5,
      line_version: 1,
    })
    await page.goto(`/semaine/jour/${world.day(-1)}`)
    const rest = page.getByRole('region', { name: 'Le reste de la journée' })

    await rest.getByRole('button', { name: 'estimé' }).click()
    const estimate = page.getByRole('dialog', { name: 'C’est une estimation.' })
    await estimate.getByRole('button', { name: 'Je les donne' }).click()
    await expect(estimate.getByRole('heading', { name: 'Les vraies valeurs' })).toBeFocused()
    await accessible(page)
    await estimate.getByRole('textbox', { name: 'Calories (kcal)' }).fill('280')
    await estimate.getByRole('textbox', { name: 'Protéines (g)' }).fill('4,5')
    await estimate.getByRole('button', { name: 'Enregistrer' }).click()

    await expect(estimate).toBeHidden()
    await expect(rest.getByRole('heading', { name: 'Le reste de la journée' })).toBeFocused()
    await expect(rest).toContainText('280 kcal')
    await expect(rest.getByText('estimé')).toHaveCount(0)
    await expect(page.getByRole('progressbar', { name: /^Énergie : 280 sur/ })).toBeVisible()
    expect(world.sent.at(-1)).toEqual({ path: `/meal-lines/${TART}`, key: expect.any(String), ifMatch: '"v1"', body: { values: { kcal: 280, protein_g: 4.5 } } })

    await rest.getByRole('button', { name: '+ Ajouter' }).click()
    const saying = page.getByRole('dialog', { name: 'Qu’as-tu mangé ?' })
    await expect(saying).toContainText('Hier, le reste de la journée : dis-le-moi, je le note.')
    await saying.getByRole('textbox').fill('Une pomme')
    await saying.getByRole('textbox').press('Enter')

    await expect(saying).toContainText('C’est noté.')
    expect(world.sent.filter(({ path }) => path.endsWith('/messages')).map(({ body }) => body)).toEqual([
      expect.objectContaining({ text: 'Une pomme', target: { day: world.day(-1), meal: 'rest', portion_id: null } }),
    ])
  })

  test('31. mardi midi et soir « pas là » et un yaourt : mardi est incomplet ; « tu n’étais pas là : tu as mangé quoi ? », « Rien » deux fois, et il est complet', async ({
    page,
    world,
  }) => {
    world.away(world.day(-1), 'lunch', SAM)
    world.away(world.day(-1), 'dinner', SAM)
    world.noteThePast()
    world.note(world.day(-1), SAM, 'rest', food('00000000-0000-4000-8000-0000000000c1', 'yaourt nature', 125, 60, 4))
    await page.goto(`/semaine/jour/${world.day(-1)}`)
    await expect(page.getByRole('progressbar', { name: 'Énergie : 60 sur 2 400 kcal' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Je ne note pas ce jour' }), 'un jour incomplet se marque').toBeVisible()
    await expect(page.getByRole('button', { name: 'Dire ce que tu as mangé' })).toHaveCount(2)

    await backToWeek(page).click()
    await expect(bubble(page)).toContainText('Hier, 2 repas pas notés.')
    await page.getByRole('button', { name: 'Oui', exact: true }).click()
    const sheet = page.getByRole('dialog', { name: 'Les repas pas notés' })
    await expect(sheet.getByRole('heading', { name: 'Hier midi, tu n’étais pas là : tu as mangé quoi ?' })).toBeVisible()
    await expect(sheet.getByRole('button', { name: 'Oui, mangé' })).toHaveCount(0)
    await accessible(page)
    await sheet.getByRole('button', { name: 'Rien' }).click()
    await expect(sheet.getByRole('heading', { name: 'Hier soir, tu n’étais pas là : tu as mangé quoi ?' })).toBeVisible()
    await sheet.getByRole('button', { name: 'Rien' }).click()

    await expect(sheet.getByText('Mardi est complet.')).toBeVisible()
    expect(world.sent.map(({ path, body }) => ({ path, body }))).toEqual([
      { path: '/catch-up-answers', body: expect.objectContaining({ day: '2026-11-17', meal: 'lunch', answer: 'nothing' }) },
      { path: '/catch-up-answers', body: expect.objectContaining({ day: '2026-11-17', meal: 'dinner', answer: 'nothing' }) },
    ])
    await page.goto(`/semaine/jour/${world.day(-1)}`)
    await expect(page.getByRole('progressbar', { name: 'Énergie : 60 sur 2 400 kcal' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Je ne note pas ce jour' })).toHaveCount(0)
  })

  test('le détail d’un jour au clavier : un repas noté par son rattrapage, la feuille fermée par « Fermer » ou Échap rend le focus au titre de ce repas', async ({
    page,
    world,
  }) => {
    world.away(world.day(-1), 'lunch', SAM)
    world.away(world.day(-1), 'dinner', SAM)
    world.noteThePast()
    await page.goto(`/semaine/jour/${world.day(-1)}`)
    const sheet = page.getByRole('dialog', { name: 'Les repas pas notés' })

    await page.getByRole('button', { name: 'Dire ce que tu as mangé' }).first().click()
    await sheet.getByRole('button', { name: 'Rien' }).click()
    await expect(page.getByRole('button', { name: 'Dire ce que tu as mangé' })).toHaveCount(1)
    await sheet.getByRole('button', { name: 'Fermer' }).click()
    await expect(page.getByRole('heading', { level: 2, name: 'Midi' })).toBeFocused()

    await page.getByRole('button', { name: 'Dire ce que tu as mangé' }).click()
    await sheet.getByRole('button', { name: 'Rien' }).click()
    await expect(page.getByRole('button', { name: 'Dire ce que tu as mangé' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('heading', { level: 2, name: 'Soir' })).toBeFocused()
  })

  test('34. 153 g de protéines sur 160 : la jauge du jour dit « encore 7 g »', async ({ page, world }) => {
    world.noteThePast()
    world.note(world.day(-1), SAM, 'lunch', food('00000000-0000-4000-8000-0000000000c1', 'poulet rôti', 500, 1300, 153))
    await page.goto(`/semaine/jour/${world.day(-1)}`)

    await expect(page.getByRole('progressbar', { name: 'Protéines : 153 sur 160 g' })).toBeVisible()
    await expect(page.getByText('encore 7 g')).toBeVisible()
    await accessible(page)
  })

  test('37. un jour d’il y a 20 jours, deux « pas là », se lit sans rien changer', async ({ page, world }) => {
    world.away(world.day(-20), 'lunch', SAM)
    world.away(world.day(-20), 'dinner', SAM)
    await page.goto(`/semaine/jour/${world.day(-20)}`)

    await expect(page.getByRole('heading', { name: 'Jeudi 29 octobre' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Midi' })).toContainText('Rien de noté.')
    for (const name of ['Dire ce que tu as mangé', '+ Ajouter', '+ Manger autre chose en plus', 'Je ne note pas ce jour']) {
      await expect(page.getByRole('button', { name })).toHaveCount(0)
    }
    await accessible(page)
    expect(world.sent).toEqual([])
  })

  test('37 bis. un jour au-delà des 6 à venir, tapé à la main : la page introuvable ; le 6e jour à venir s’ouvre', async ({ page, world }) => {
    await page.goto(`/semaine/jour/${world.day(7)}`)
    await expect(page.getByRole('heading', { name: 'Page introuvable', level: 1 })).toBeVisible()
    await page.goto('/semaine/jour/2099-12-31')
    await expect(page.getByRole('heading', { name: 'Page introuvable', level: 1 })).toBeVisible()

    await page.goto(`/semaine/jour/${world.day(6)}`)
    await expect(page.getByRole('heading', { name: 'Mardi 24 novembre' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Midi' })).toBeVisible()
  })

  test('42. « Je ne note pas ce jour » sur lundi : ses cartes disparaissent et la bulle ne le compte plus ; « Je le note finalement » rétablit tout ; pas pour Léa', async ({
    page,
    world,
  }) => {
    world.stock('curry', 3, 'fridge', world.day(1))
    world.plan(world.day(-2), 'lunch', 'curry', [SAM])
    world.plan(world.day(-2), 'dinner', 'curry', [SAM])
    world.plan(world.day(-1), 'lunch', 'curry', [SAM])
    world.noteThePast()
    await page.goto('/semaine')
    await expect(bubble(page)).toContainText('Depuis lundi, 3 repas pas notés.')

    await page.getByRole('button', { name: 'Oui', exact: true }).click()
    const sheet = page.getByRole('dialog', { name: 'Les repas pas notés' })
    await expect(sheet.getByRole('heading', { name: 'Lundi midi : tu avais prévu une part de curry : mangée ?' })).toBeVisible()
    await sheet.getByRole('button', { name: 'Je ne note pas ce jour' }).click()

    await expect(sheet.getByText('Lundi : je ne le note pas.')).toBeVisible()
    await expect(sheet.getByRole('heading', { name: 'Hier midi : tu avais prévu une part de curry : mangée ?' })).toBeVisible()
    await accessible(page)
    await page.keyboard.press('Escape')
    await expect(bubble(page)).toContainText('Hier, 1 repas pas noté.')
    await page.getByRole('button', { name: 'Les sept jours d’avant' }).click()
    await expect(meals(page).getByText('je ne note pas ce jour')).toBeVisible()
    expect(world.sent).toEqual([{ path: '/me/day-marks/2026-11-16', key: expect.any(String), ifMatch: null, body: null }])

    await page.goto(`/semaine/jour/${world.day(-2)}`)
    await page.getByRole('group', { name: 'La journée de' }).getByRole('button', { name: 'Léa' }).click()
    await expect(page.getByRole('button', { name: 'Ajouter pour Léa' }).first()).toBeVisible()
    await expect(page.getByRole('button', { name: /^Je ne note pas ce jour$|^Je le note finalement$/ })).toHaveCount(0)
    await page.getByRole('group', { name: 'La journée de' }).getByRole('button', { name: 'Moi' }).click()
    await page.getByRole('button', { name: 'Je le note finalement' }).click()

    await expect(page.getByRole('button', { name: 'Je ne note pas ce jour' })).toBeVisible()
    expect(world.sent.at(-1)).toEqual({ path: '/me/day-marks/2026-11-16', key: null, ifMatch: null, body: null })
    await backToWeek(page).click()
    await expect(bubble(page)).toContainText('Depuis lundi, 3 repas pas notés.')
  })

  test('57. « tu avais prévu des lasagnes : mangées ? » offre « Je ne sais plus » : le repas reste pas noté, et la carte ne revient pas', async ({ page, world }) => {
    world.stock('lasagnes', 1, 'fridge', world.day(1))
    world.plan(world.day(-1), 'lunch', 'lasagnes', [SAM])
    world.noteThePast()
    await page.goto('/semaine')
    await expect(bubble(page)).toContainText('Hier, 1 repas pas noté.')

    await page.getByRole('button', { name: 'Oui', exact: true }).click()
    const sheet = page.getByRole('dialog', { name: 'Les repas pas notés' })
    await expect(sheet.getByRole('heading', { name: 'Hier midi : tu avais prévu une part de lasagnes : mangée ?' })).toBeVisible()
    await sheet.getByRole('button', { name: 'Je ne sais plus' }).click()

    await expect(sheet.getByRole('heading', { name: 'C’est tout rattrapé !' })).toBeVisible()
    expect(world.sent.map(({ path, body }) => ({ path, body }))).toEqual([
      { path: '/catch-up-answers', body: expect.objectContaining({ day: '2026-11-17', meal: 'lunch', answer: 'skip' }) },
    ])
    expect(world.slot(world.day(-1), 'lunch', SAM)).toMatchObject({ state: 'planned', skipped: true })
    await sheet.getByRole('button', { name: 'Fermer' }).click()
    await page.reload()
    await expect(bubble(page)).not.toContainText('pas noté')
  })

  test('55. Sam lit le bilan et les jauges de Léa, avec son objectif, sans pouvoir le changer', async ({ page, world }) => {
    world.goals.set(LEA, { energy_kcal: 2000, protein_g: 120 })
    world.noteThePast()
    world.note(world.day(-1), LEA, 'lunch', food('00000000-0000-4000-8000-0000000000c1', 'salade de lentilles', 300, 1696, 90))
    world.reviews.set(LEA, { in_goals: { days: 4, out_of: 6 }, averages: { energy_kcal: 1890, protein_g: 118, goal: { energy_kcal: 2000, protein_g: 120 }, variable_goal: false } })
    await page.goto('/semaine/bilan')
    await page.getByRole('group', { name: 'Le bilan de' }).getByRole('button', { name: 'Léa' }).click()

    await expect(page.getByRole('heading', { level: 1, name: 'La semaine de Léa' })).toBeVisible()
    await expect(page.getByText('4 jours dans ses objectifs sur 6 jours complets.')).toBeVisible()
    await expect(page.getByText(/^Énergie\s: 1\s890 par jour, objectif 2\s000$/)).toBeVisible()
    await accessible(page)

    await page.goto(`/semaine/jour/${world.day(-1)}`)
    await page.getByRole('group', { name: 'La journée de' }).getByRole('button', { name: 'Léa' }).click()
    await expect(page.getByRole('progressbar', { name: /^Énergie : 1\s696 sur 2\s000 kcal$/ })).toBeVisible()
    await expect(page.getByRole('progressbar', { name: 'Protéines : 90 sur 120 g' })).toBeVisible()
    await expect(page.getByText('salade de lentilles')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Régler' })).toHaveCount(0)
    expect(world.sent).toEqual([])
  })
})

test.describe('lundi 16, 8 h', () => {
  test.use({ at: LUNDI_MATIN })

  test('53. sept jours complets la semaine d’avant : « 7 derniers jours » ne dit pas « Rien à mesurer encore » ; deux sur sept : « Peu de jours complets »', async ({
    page,
    world,
  }) => {
    world.reviews.set(SAM, { phrase: 'great_week', complete_days: 7, in_goals: { days: 7, out_of: 7 } })
    await page.goto('/semaine/bilan')
    await expect(page.getByRole('group', { name: 'La période' }).getByRole('button', { name: '7 derniers jours' })).toHaveAttribute('aria-pressed', 'true')
    await expect(bubble(page)).toHaveText('Belle semaine !')
    await expect(page.getByText('Rien à mesurer encore.')).toHaveCount(0)
    await expect(page.getByText('7 jours dans tes objectifs sur 7 jours complets.')).toBeVisible()

    world.reviews.set(SAM, { phrase: 'few_complete_days', complete_days: 2, in_goals: { days: 1, out_of: 2 } })
    await page.reload()
    await expect(bubble(page)).toHaveText('Peu de jours complets : note tes midis, je verrai mieux.')
    await accessible(page)
  })

  test('54. un objectif réglé mercredi : lundi et mardi, sans objectif, sortent du « sur N », et l’objectif se dit variable', async ({ page, world }) => {
    const free = { goal: null, in_goals: null }
    world.reviews.set(SAM, {
      days: [
        { day: world.day(-7), complete: true, marked: false, energy_kcal: 2600, protein_g: 120, ...free },
        { day: world.day(-6), complete: true, marked: false, energy_kcal: 2100, protein_g: 140, ...free },
        ...[-5, -4, -3, -2, -1].map((offset) => ({
          day: world.day(offset),
          complete: true,
          marked: false,
          energy_kcal: 2300,
          protein_g: 162,
          goal: { energy_kcal: 2400, protein_g: 160 },
          in_goals: offset !== -5,
        })),
      ],
      complete_days: 7,
      in_goals: { days: 4, out_of: 5 },
      averages: { energy_kcal: 2310, protein_g: 150, goal: null, variable_goal: true },
      phrase: 'protein_below',
    })
    await page.goto('/semaine/bilan')

    await expect(page.getByText('4 jours dans tes objectifs sur 5 jours complets.')).toBeVisible()
    await expect(page.getByText(/^Énergie\s: 2\s310 par jour, objectif variable$/)).toBeVisible()
    await expect(reviewState(page, 'lundi 9 novembre')).toHaveText('complet, sans objectif')
    await expect(reviewState(page, 'mardi 10 novembre')).toHaveText('complet, sans objectif')
    await expect(reviewState(page, 'mercredi 11 novembre')).toHaveText('complet, hors de tes objectifs')
    await expect(reviewState(page, 'jeudi 12 novembre')).toHaveText('complet, dans tes objectifs')
    await accessible(page)
  })

  test('les 4 semaines : un jour complet sans objectif a son signe neutre, que la légende dit « complet, sans objectif », sans le juger', async ({ page, world }) => {
    const goal = { energy_kcal: 2400, protein_g: 160 }
    world.reviews.set(SAM, {
      period: 'last_28_days',
      days: Array.from({ length: 28 }, (_, index) => {
        const offset = index - 28
        const free = offset === -7 || offset === -6
        return { day: world.day(offset), complete: true, marked: false, energy_kcal: 2300, protein_g: 162, goal: free ? null : goal, in_goals: free ? null : offset !== -5 }
      }),
      complete_days: 28,
      in_goals: { days: 25, out_of: 26 },
    })
    await page.goto('/semaine/bilan')
    await page.getByRole('group', { name: 'La période' }).getByRole('button', { name: '4 semaines' }).click()

    await expect(page.getByRole('list', { name: 'Légende' }).getByRole('listitem')).toHaveText([
      '✓ complet, dans tes objectifs',
      '• complet, hors de tes objectifs',
      '○ complet, sans objectif',
      '? incomplet',
    ])
    await expect(page.getByText('○', { exact: true })).toHaveCount(2)
    await expect(page.getByText('•', { exact: true })).toHaveCount(1)
    await expect(reviewState(page, 'lundi 9 novembre')).toHaveText('complet, sans objectif')
    await accessible(page)
  })
})

/** « Manger en plus » ouvert depuis un bloc du jour : la feuille, nommée par son repas (« Ce soir »), une fois le frigo lu. */
async function eatMoreFrom(page: Page, block: string, title: string) {
  await page.getByRole('region', { name: block }).getByRole('button', { name: '+ Manger autre chose en plus' }).click()
  const sheet = page.getByRole('dialog', { name: title })
  await expect(sheet.getByRole('heading', { name: 'Tu as mangé quoi en plus ?' })).toBeVisible()
  return sheet
}

/** Une part de plus d'un plat d'une étagère, une fois ses parts lues : le compteur ne compte que des parts qui se mangent. */
async function onePartMore(sheet: Locator, shelf: 'Au frigo' | 'Au congélateur', dish: string) {
  const more = sheet.getByRole('list', { name: shelf }).getByRole('button', { name: `Une part de ${dish} en plus` })
  await expect(more).not.toHaveAttribute('aria-disabled')
  await more.click()
}

const mealEntries = (world: WeekWorld) => world.sent.filter(({ path }) => path === '/me/meal-entries')

test.describe('dimanche 15, 17 h 30, manger en plus', () => {
  test('66. Sam mange 2 parts de gratin en plus ce soir : il voit 900 kcal avant de noter ; son repas prévu ne bouge pas, ses jauges montent, le frigo a 2 parts de moins', async ({
    page,
    world,
  }) => {
    world.stock('gratin', 4, 'fridge', world.day(3))
    world.plan(world.day(0), 'dinner', 'gratin', [SAM])
    await page.goto('/semaine')
    await meals(page).getByRole('button', { name: /^dimanche 15, soir : gratin, pour Sam/ }).click()
    const sheet = page.getByRole('dialog', { name: 'Ce soir' })
    await sheet.getByRole('button', { name: '+ Manger autre chose en plus' }).click()
    await onePartMore(sheet, 'Au frigo', 'gratin')
    await onePartMore(sheet, 'Au frigo', 'gratin')
    await accessible(page)
    await sheet.getByRole('button', { name: 'C’est tout' }).click()

    await expect(sheet.getByText('Si j’ai bien compris : 2 parts de gratin, ≈ 900 kcal, 50 g de protéines.')).toBeVisible()
    await expect(sheet.getByText(/manquera/)).toHaveCount(0)
    await accessible(page)
    await sheet.getByRole('button', { name: 'Noter' }).click()

    await expect(bubble(page)).toContainText('C’est noté.')
    await expect(meals(page).getByRole('button', { name: /^dimanche 15, soir : gratin, pour Sam/ })).toBeVisible()
    expect(mealEntries(world)).toEqual([
      expect.objectContaining({ body: expect.objectContaining({ day: world.day(0), meal: 'dinner', items: [expect.anything(), expect.anything()] }) }),
    ])
    await page.goto(`/semaine/jour/${world.day(0)}`)
    await expect(page.getByRole('progressbar', { name: /^Énergie : 900 sur / })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Soir' }).getByRole('button', { name: /^gratin/ })).toHaveCount(2)
    await page.goto('/frigo')
    await expect(page.getByRole('link', { name: /^gratin, 2 parts/ })).toBeVisible()
  })

  test('au clavier, « Retour » de « Manger autre chose en plus » rend le focus au bouton qui l’avait ouvert', async ({ page, world }) => {
    world.stock('gratin', 4, 'fridge', world.day(3))
    world.plan(world.day(0), 'dinner', 'gratin', [SAM])
    await page.goto('/semaine')
    await meals(page).getByRole('button', { name: /^dimanche 15, soir : gratin, pour Sam/ }).press('Enter')
    const sheet = page.getByRole('dialog', { name: 'Ce soir' })
    const eatMore = sheet.getByRole('button', { name: '+ Manger autre chose en plus' })

    await eatMore.press('Enter')
    await sheet.getByRole('button', { name: 'Retour' }).press('Enter')

    await expect(eatMore).toBeFocused()
  })

  test('67. une part bonne et une « à jeter » : le compteur s’arrête à une, rien ne s’écrit avant « Noter », la ligne dit ses valeurs', async ({ page, world }) => {
    world.stock('lasagnes', 1, 'fridge', world.day(1))
    world.stock('lasagnes', 1, 'fridge', world.day(-1))
    await page.goto(`/semaine/jour/${world.day(0)}`)
    const sheet = await eatMoreFrom(page, 'Soir', 'Ce soir')
    await onePartMore(sheet, 'Au frigo', 'lasagnes')
    await expect(sheet.getByRole('button', { name: 'Une part de lasagnes en plus' })).toHaveAttribute('aria-disabled', 'true')
    await sheet.getByRole('button', { name: 'Une part de lasagnes en plus' }).click({ force: true })
    await sheet.getByRole('button', { name: 'C’est tout' }).click()

    await expect(sheet.getByText('Si j’ai bien compris : 1 part de lasagnes, ≈ 450 kcal, 25 g de protéines.')).toBeVisible()
    expect(mealEntries(world), 'rien ne s’écrit avant « Noter »').toEqual([])
    await sheet.getByRole('button', { name: 'Noter' }).click()

    await expect(sheet).toBeHidden()
    expect(mealEntries(world)).toHaveLength(1)
    await expect(page.getByRole('region', { name: 'Soir' }).getByRole('button', { name: /^lasagnes/ })).toContainText(/450\skcal · 25\sg de protéines/)
  })

  test('68. Sam mange en plus les parts de gratin prévues pour Léa lundi et pour lui mardi : il le sait avant de noter ; Léa l’apprend par sa bulle, qui lui propose des lasagnes', async ({
    page,
    world,
    lea,
  }) => {
    world.stock('gratin', 2, 'fridge', world.day(3))
    world.stock('lasagnes', 4, 'fridge', world.day(3))
    world.plan(world.day(0), 'dinner', 'lasagnes')
    world.plan(world.day(1), 'dinner', 'gratin', [LEA])
    world.plan(world.day(2), 'dinner', 'gratin', [SAM])
    await page.goto('/semaine')
    await meals(page).getByRole('button', { name: /^dimanche 15, soir : lasagnes, pour Sam et Léa/ }).click()
    const sheet = page.getByRole('dialog', { name: 'Ce soir' })
    await sheet.getByRole('button', { name: '+ Manger autre chose en plus' }).click()
    await onePartMore(sheet, 'Au frigo', 'gratin')
    await onePartMore(sheet, 'Au frigo', 'gratin')
    await sheet.getByRole('button', { name: 'C’est tout' }).click()

    await expect(sheet.getByText('Il en manquera une à Léa demain soir.')).toBeVisible()
    await expect(sheet.getByText('Il t’en manquera une mardi soir.')).toBeVisible()
    await accessible(page)
    await sheet.getByRole('button', { name: 'Noter' }).click()
    await expect(sheet.getByRole('heading', { name: 'Je te mets une part de lasagnes mardi soir ?' })).toBeVisible()
    await sheet.getByRole('button', { name: 'Je verrai' }).click()
    await expect(bubble(page)).toContainText('C’est noté.')
    await expect(meals(page).getByText(/^mardi 17, soir\s: rien de prévu/)).toBeVisible()

    await lea.page.goto('/semaine')
    await expect(bubble(lea.page)).toContainText('Sam a mangé ta part de gratin. Je te mets une part de lasagnes demain soir ?')
    await expect(meals(lea.page).getByText(/^lundi 16, soir\s: rien de prévu/)).toBeVisible()
    await expect(lea.page.getByRole('button', { name: 'Je verrai' })).toBeVisible()
    await accessible(lea.page)
    await lea.page.getByRole('button', { name: 'Oui', exact: true }).click()

    await expect(bubble(lea.page)).toContainText('Lasagnes demain soir.')
    await expect(meals(lea.page).getByRole('button', { name: /^lundi 16, soir : lasagnes/ })).toBeVisible()
    await expect(lea.page.getByRole('button', { name: 'Je verrai' })).toHaveCount(0)
  })
})

test.describe('mardi 17, midi, manger en plus', () => {
  test.use({ at: MARDI_MIDI })

  test('38. à midi, Sam mange les 2 parts de gratin prévues ce soir : il voit les deux manques, ses lignes se notent ; Léa voit son soir vide et sa bulle le dit', async ({
    page,
    world,
    lea,
  }) => {
    world.stock('gratin', 2, 'fridge', world.day(2))
    world.plan(world.day(0), 'dinner', 'gratin')
    await page.goto(`/semaine/jour/${world.day(0)}`)
    const sheet = await eatMoreFrom(page, 'Midi', 'Ce midi')
    await onePartMore(sheet, 'Au frigo', 'gratin')
    await onePartMore(sheet, 'Au frigo', 'gratin')
    await sheet.getByRole('button', { name: 'C’est tout' }).click()

    await expect(sheet.getByText('Il t’en manquera une ce soir.')).toBeVisible()
    await expect(sheet.getByText('Il en manquera une à Léa ce soir.')).toBeVisible()
    await sheet.getByRole('button', { name: 'Noter' }).click()

    await expect(page.getByText('C’est noté.')).toBeVisible()
    await expect(page.getByRole('region', { name: 'Midi' }).getByRole('button', { name: /^gratin.*450\skcal · 25\sg de protéines/ })).toHaveCount(2)
    await expect(page.getByRole('progressbar', { name: /^Énergie : 900 sur / })).toBeVisible()

    await lea.page.goto('/semaine')
    await expect(bubble(lea.page)).toContainText('Sam a mangé ta part de gratin. Ton repas de ce soir est à remplir.')
    await expect(meals(lea.page).getByText(/^mardi 17, soir\s: rien de prévu/)).toBeVisible()
    await accessible(lea.page)
    await lea.page.getByRole('button', { name: 'Je regarde' }).click()

    await expect(bubble(lea.page)).not.toContainText('a mangé ta part')
    expect(world.sent.filter(({ path }) => path === '/me/taken-notices/reads')).toEqual([
      expect.objectContaining({ key: expect.any(String), body: { ids: [expect.any(String)] } }),
    ])
  })
})

test.describe('mercredi 18, midi, manger en plus', () => {
  test.use({ at: MERCREDI_MIDI })

  test('69. une part du congélateur se mange en plus « à décongeler » et se retire : elle reste sortie ; retirée après son dernier jour, Popote demande si elle est jetée', async ({
    page,
    world,
  }) => {
    // Cuisiné jeudi 12 : dimanche 15, il est déjà au congélateur.
    world.stock('curry', 2, 'freezer', '2027-02-13', world.day(-6))
    await page.goto(`/semaine/jour/${world.day(0)}`)
    let sheet = await eatMoreFrom(page, 'Midi', 'Ce midi')
    await expect(sheet.getByRole('list', { name: 'Au congélateur' })).toContainText('à décongeler')
    await onePartMore(sheet, 'Au congélateur', 'curry')
    await sheet.getByRole('button', { name: 'C’est tout' }).click()
    await expect(sheet.getByText('Si j’ai bien compris : 1 part de curry (à décongeler), ≈ 450 kcal, 25 g de protéines.')).toBeVisible()
    await sheet.getByRole('button', { name: 'Noter' }).click()
    await expect(sheet).toBeHidden()

    await page.getByRole('region', { name: 'Midi' }).getByRole('button', { name: /^curry/ }).click()
    const restored = page.getByRole('dialog', { name: 'curry' })
    await restored.getByRole('button', { name: 'Retirer' }).click()
    await expect(restored).toBeHidden()
    await expect(page.getByText('Retiré : curry. La part reste sortie, à manger demain.')).toBeVisible()
    await expect(page.getByRole('region', { name: 'Midi' }).getByRole('button', { name: /^curry/ })).toHaveCount(0)

    await page.goto(`/semaine/jour/${world.day(-3)}`)
    sheet = await eatMoreFrom(page, 'Soir', 'Dimanche soir')
    await onePartMore(sheet, 'Au congélateur', 'curry')
    await sheet.getByRole('button', { name: 'C’est tout' }).click()
    await sheet.getByRole('button', { name: 'Noter' }).click()
    await expect(sheet).toBeHidden()
    await page.getByRole('region', { name: 'Soir' }).getByRole('button', { name: /^curry/ }).click()
    const line = page.getByRole('dialog', { name: 'curry' })
    await line.getByRole('button', { name: 'Retirer' }).click()

    await expect(line.getByText('Tu l’as jetée ?')).toBeVisible()
    await accessible(page)
    const written = world.sent.length
    await line.getByRole('button', { name: 'Non, je l’ai encore' }).click()
    await expect(line).toBeHidden()
    expect(world.sent, '« je l’ai encore » n’écrit rien').toHaveLength(written)
    expect(world.sent.filter(({ path }) => path.endsWith('/removals'))).toHaveLength(2)
  })
})
