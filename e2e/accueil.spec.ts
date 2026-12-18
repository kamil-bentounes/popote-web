import AxeBuilder from '@axe-core/playwright'
import type { BrowserContext, Route } from '@playwright/test'
import { test, expect, expectNoHorizontalScroll } from './garde.ts'
import { AUJOURDHUI } from './aides/aujourdhui.ts'
import { FRIGO as FRIGO_DE_SAM } from './aides/frigo.ts'
import { QUIET_POPOTE } from './aides/popote.ts'
import { anneauAuClavier, HALO_JAUNE, TRAIT_D_ENCRE } from './aides/anneau.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const MOI = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
// Plus aucun repas prévu (§ 4.8) : Cuisiner est mise en avant et son icône s'agite.
const RIEN_DE_PREVU = {
  ...AUJOURDHUI,
  worlds: { ...AUJOURDHUI.worlds, week: { state: 'nothing_planned' }, kitchen: { state: 'new_session', highlight: true, suggested_day: '2026-11-15' } },
}

// Le frigo, que « Qu’as-tu mangé ? » lit pour ses raccourcis : les lasagnes prévues, et un autre plat, le chili.
const FRIGO = {
  ...FRIGO_DE_SAM,
  places: {
    ...FRIGO_DE_SAM.places,
    fridge: {
      dishes: FRIGO_DE_SAM.places.fridge.dishes.filter(({ short_name }) => short_name === 'lasagnes' || short_name === 'chili'),
      products: [],
    },
  },
}

test.use({ serviceWorkers: 'block' })

async function simuleLApi(context: BrowserContext, today: object = AUJOURDHUI, ecrit?: (route: Route) => Promise<void>) {
  await context.route('**/api/**', (route) => {
    const chemin = new URL(route.request().url()).pathname
    if (chemin === '/api/v1/me') return route.fulfill({ json: MOI })
    if (chemin === '/api/v1/me/today') return route.fulfill({ json: today })
    if (chemin === '/api/v1/cooking/state') return route.fulfill({ json: { bubble: { situation: 'nothing' }, ringing: [], sessions: [] } })
    if (chemin === '/api/v1/recipes/recent') return route.fulfill({ json: { items: [] } })
    if (chemin in QUIET_POPOTE) return route.fulfill({ json: QUIET_POPOTE[chemin] })
    if (chemin === '/api/v1/me/fridge') return route.fulfill({ json: FRIGO })
    const ecriture = chemin.startsWith('/api/v1/me/meal-entries') || chemin.startsWith('/api/v1/me/chore-resolutions')
    if (ecriture && route.request().method() === 'POST' && ecrit) return ecrit(route)
    return route.fulfill({ status: 404, contentType: 'application/problem+json', json: { title: 'x', code: 'introuvable' } })
  })
}

const TUILES = [/^Semaine : /, /^Frigo : /, /^Budget : /, /^Cuisiner : /]

test('au clavier, les quatre tuiles et « Réglages » portent l’anneau du système : trait d’encre de 4 px, halo jaune de 11 px', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'pc', 'le focus au clavier se mesure au projet pc')
  await simuleLApi(context)
  // Le focus d'un lien fait lire d'avance son écran (préchargement « intent ») : la semaine, le budget, le foyer des réglages. Ce test
  // ne mesure que l'anneau : ces lectures restent sans réponse, comme sur un réseau lent, plutôt que de tomber sur le 404 de la simulation.
  await context.route(/\/api\/v1\/(me\/week|me\/budget|household)$/, () => {})
  await page.goto('/')
  await expect(page.getByRole('progressbar')).toHaveCount(2)
  for (const [nom, lien] of [...TUILES.map((name) => [String(name), page.getByRole('link', { name })] as const), ['Réglages', page.getByRole('link', { name: 'Réglages' })] as const]) {
    const anneau = await anneauAuClavier(lien)
    expect(anneau.trait, nom).toBe(TRAIT_D_ENCRE)
    expect(anneau.halo, nom).toContain(HALO_JAUNE)
  }
})

test('à 390 × 844, l’accueil tient sans défiler : les jauges et les quatre tuiles au-dessus de la barre, aucune violation axe', async ({ page, context }) => {
  await simuleLApi(context)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.getByRole('progressbar')).toHaveCount(2)
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)

  const barTop = (await page.getByRole('button', { name: 'Parle-moi, ou écris' }).locator('..').boundingBox())!.y
  for (const name of TUILES) {
    const box = (await page.getByRole('link', { name }).boundingBox())!
    expect(box.y + box.height, String(name)).toBeLessThanOrEqual(barTop)
  }
  expect(await page.evaluate(() => scrollY), 'rien n’a défilé').toBe(0)
  await expectNoHorizontalScroll(page)
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
})

test('à 320 px, le titre de chaque tuile se lit sous son icône, dans la tuile', async ({ page, context }) => {
  await simuleLApi(context)
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/')
  await expect(page.getByRole('link', { name: TUILES[0] })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)

  for (const name of TUILES) {
    const placement = await page.getByRole('link', { name }).evaluate((tuile) => {
      const [icone, titre] = [tuile.querySelector('svg')!.parentElement!, tuile.querySelector('.titre')!].map((element) => element.getBoundingClientRect())
      return { sousLIcone: titre.top >= icone.bottom, dansLaTuile: titre.top >= tuile.getBoundingClientRect().top }
    })
    expect(placement, String(name)).toEqual({ sousLIcone: true, dansLaTuile: true })
  }
})

test('à 320 px, un nom de plat d’un seul long mot ne déborde pas de la ligne du repas : il passe à la ligne', async ({ page, context }) => {
  const plat = { ...AUJOURDHUI.meal_row.dish, name: 'Bouillabaisse' }
  await simuleLApi(context, { ...AUJOURDHUI, meal_row: { ...AUJOURDHUI.meal_row, dish: plat } })
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/')
  const nom = page.getByText('Bouillabaisse', { exact: true })
  await expect(nom).toBeVisible()
  await page.evaluate(() => document.fonts.ready)

  expect(await nom.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
})

test('l’icône de la tuile mise en avant s’agite, puis s’arrête avant 5 s (WCAG 2.2.2)', async ({ page, context }) => {
  await simuleLApi(context, RIEN_DE_PREVU)
  await page.goto('/')
  const icon = page.locator('[data-highlight] > span').first()
  await expect(page.getByRole('link', { name: /^Cuisiner : On cuisine dimanche\s\?$/ })).toBeVisible()
  await expect.poll(() => icon.evaluate((element) => getComputedStyle(element).transform), { timeout: 2_000 }).not.toBe('none')
  await page.waitForTimeout(5_000)
  const rest = await icon.evaluate((element) => getComputedStyle(element).transform)
  expect(['none', 'matrix(1, 0, 0, 1, 0, 0)']).toContain(rest)
  await page.waitForTimeout(500)
  expect(await icon.evaluate((element) => getComputedStyle(element).transform)).toBe(rest)
})

test('la tuile Cuisiner mène à l’entrée du monde, qui ramène à l’accueil', async ({ page, context }) => {
  await simuleLApi(context)
  await page.goto('/')
  await page.getByRole('link', { name: /^Cuisiner : / }).click()
  await expect(page).toHaveURL(/\/cuisiner$/)
  await expect(page.getByRole('heading', { name: 'Cuisiner', level: 1 })).toBeVisible()
  await expect(page.getByText('On cuisine quoi ?')).toBeVisible()
  await expect(page).toHaveTitle('Cuisiner · Popote')
  await page.getByRole('link', { name: 'Retour à l’accueil' }).click()
  await expect(page.getByRole('heading', { name: 'Aujourd’hui', level: 1 })).toBeVisible()
})

test('« Mangé » note le plat prévu : une requête avec sa clé, le tampon, les jauges et le Frigo à jour, sans violation axe', async ({ page, context }) => {
  const envois: { cle: string | null; corps: { id: string; day: string; meal: string; items: unknown[] } }[] = []
  // Le serveur garde ce qu'il a noté : la relecture qui suit la réponse rend l'état d'après.
  const etat = structuredClone(AUJOURDHUI)
  await simuleLApi(context, etat, async (route) => {
    const corps = route.request().postDataJSON()
    envois.push({ cle: await route.request().headerValue('Idempotency-Key'), corps })
    const patch = {
      meal_row: { ...AUJOURDHUI.meal_row, state: 'eaten', last_entry: { id: corps.id, version: 1, kind: 'meal', estimated: false } },
      journey: { goals_set: true, energy: { value: 1790, goal: 2000 }, protein: { value: 99, goal: 120 } },
      streak: { days: 8, counts_today: true },
      chore: null,
      worlds: { week: AUJOURDHUI.worlds.week, fridge: { ...AUJOURDHUI.worlds.fridge, portions: 17 } },
      server_now: '2026-11-13T19:30:00Z',
      outcome: 'done',
    }
    Object.assign(etat, { meal_row: patch.meal_row, journey: patch.journey, streak: patch.streak, worlds: { ...etat.worlds, fridge: patch.worlds.fridge } })
    await route.fulfill({
      status: 201,
      json: { entry: { id: corps.id, version: 1, kind: 'meal', day: corps.day, meal: corps.meal }, lines: [{ index: 0, result: 'noted', kcal: 550, protein_g: 31 }], patch },
    })
  })
  await page.goto('/')
  const mange = page.getByRole('button', { name: 'Mangé' })
  await mange.click()

  await expect(page.getByText('Mangé !')).toBeVisible()
  await expect(page.getByRole('button', { name: '+ Dessert' })).toBeFocused()
  await expect(page.getByRole('progressbar', { name: /^Énergie : 1\s790 sur 2\s000 kcal$/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /^Frigo : 17 parts/ })).toBeVisible()
  expect(envois).toHaveLength(1)
  expect(envois[0].cle).toMatch(/^"[0-9a-f-]{36}"$/)
  expect(envois[0].corps).toMatchObject({ day: '2026-11-13', meal: 'dinner', items: [{ type: 'planned_dish', portion_id: AUJOURDHUI.meal_row.dish.portion_id }] })
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
})

test('« Annuler » défait la saisie montrée : une requête sur son identifiant, « C’est annulé. », la ligne et le Frigo d’avant, le focus sur « Mangé »', async ({ page, context }) => {
  const saisie = '00000000-0000-4000-8000-0000000000e1'
  const mange = {
    ...structuredClone(AUJOURDHUI),
    meal_row: { ...AUJOURDHUI.meal_row, state: 'eaten', last_entry: { id: saisie, version: 1, kind: 'meal', estimated: false } },
    worlds: { ...AUJOURDHUI.worlds, fridge: { ...AUJOURDHUI.worlds.fridge, portions: 17 } },
  }
  const envois: { chemin: string; cle: string | null; corps: unknown }[] = []
  await simuleLApi(context, mange, async (route) => {
    envois.push({ chemin: new URL(route.request().url()).pathname, cle: await route.request().headerValue('Idempotency-Key'), corps: route.request().postDataJSON() })
    // Le serveur rétablit l'état d'avant la saisie : la relecture qui suit la réponse le rend aussi.
    Object.assign(mange, structuredClone(AUJOURDHUI))
    const { meal_row, journey, streak, chore, worlds } = AUJOURDHUI
    await route.fulfill({
      json: {
        entry: { id: saisie, version: 2, kind: 'meal', day: '2026-11-13', meal: 'dinner', cancelled: true },
        restored_planned: true,
        lost_meals: [],
        patch: { meal_row, journey, streak, chore, worlds: { week: worlds.week, fridge: worlds.fridge }, server_now: '2026-11-13T19:30:00Z' },
      },
    })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Annuler le repas' }).click()

  await expect(page.locator('.bulle')).toHaveText('C’est annulé.')
  await expect(page.getByRole('button', { name: 'Mangé' })).toBeFocused()
  await expect(page.getByText('Mangé !')).toHaveCount(0)
  await expect(page.getByRole('link', { name: /^Frigo : 18 parts/ })).toBeVisible()
  expect(envois).toEqual([{ chemin: `/api/v1/me/meal-entries/${saisie}/cancellations`, cle: expect.stringMatching(/^"[0-9a-f-]{36}"$/), corps: { entry_version: 1 } }])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
})

test('toute la zone du texte de la ligne ouvre « Qu’as-tu mangé ? », avec les autres plats du frigo', async ({ page, context }) => {
  await simuleLApi(context)
  await page.goto('/')
  // Un clic au milieu du nom, que le lien couvre : Playwright refuserait de cliquer le nom lui-même, caché par lui.
  const nom = (await page.getByText('Lasagnes aux légumes', { exact: true }).boundingBox())!
  await page.mouse.click(nom.x + nom.width / 2, nom.y + nom.height / 2)
  const feuille = page.getByRole('dialog', { name: 'Qu’as-tu mangé ?' })
  await expect(feuille.getByRole('button', { name: 'Chili' })).toBeVisible()
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
})

test('à 390 px, le raccourci d’un plat au nom d’un seul long mot reste dans la marge de la feuille, coupé avec un trait d’union', async ({ page, context }) => {
  const long = 'Anticonstitutionnellementpoêléedelégumes'
  const frigo = structuredClone(FRIGO)
  frigo.places.fridge.dishes.find(({ short_name }) => short_name === 'chili')!.short_name = long
  await simuleLApi(context)
  await context.route('**/api/v1/me/fridge', (route) => route.fulfill({ json: frigo }))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const nom = (await page.getByText('Lasagnes aux légumes', { exact: true }).boundingBox())!
  await page.mouse.click(nom.x + nom.width / 2, nom.y + nom.height / 2)
  const feuille = page.getByRole('dialog', { name: 'Qu’as-tu mangé ?' })
  const raccourci = feuille.getByRole('button', { name: new RegExp(long, 'i') })
  await expect(raccourci).toBeVisible()
  await page.evaluate(() => document.fonts.ready)

  const marges = await raccourci.evaluate((bouton) => {
    const voisin = bouton.parentElement!.getBoundingClientRect()
    const boite = bouton.getBoundingClientRect()
    return { aGauche: Math.round(voisin.left), aDroite: Math.round(innerWidth - boite.right), cesure: getComputedStyle(bouton).hyphens }
  })
  expect(marges.aDroite).toBeGreaterThanOrEqual(marges.aGauche)
  expect(marges.cesure).toBe('auto')
})

test('la dernière part prise par l’autre : « Autre chose ? » ouvre « Qu’as-tu mangé ? », Échap lui rend le focus, « Fermer » rend la salutation', async ({ page, context, problemes }) => {
  const etat = structuredClone(AUJOURDHUI)
  await simuleLApi(context, etat, async (route) => {
    Object.assign(etat, { meal_row: { ...AUJOURDHUI.meal_row, other_ate_planned: { first_name: 'Léa' } } })
    const { meal_row, journey, streak, chore, worlds } = etat
    await route.fulfill({
      status: 409,
      contentType: 'application/problem+json',
      json: {
        type: 'https://notre-popote.fr/problemes/part_plus_disponible',
        title: 'Refusé',
        status: 409,
        code: 'part_plus_disponible',
        today: { meal_row, journey, streak, chore, worlds: { week: worlds.week, fridge: worlds.fridge }, server_now: '2026-11-13T19:30:00Z' },
      },
    })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Mangé' }).click()
  await expect(page.locator('.bulle')).toHaveText('Léa vient de prendre la dernière part.')

  // Celui de la bulle : la ligne garde aussi le sien.
  const autre = page.locator('button:not([data-meal-row] button)', { hasText: 'Autre chose ?' })
  await autre.click()
  await expect(page.getByRole('dialog', { name: 'Qu’as-tu mangé ?' }).getByRole('button', { name: 'Chili' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(autre).toBeFocused()
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])

  await page.getByRole('button', { name: 'Fermer' }).click()
  await expect(page.locator('.bulle')).toHaveText('Bonsoir Sam ! Lasagnes ce soir. Léa a déjà mangé sa part.')

  // Le navigateur journalise lui-même la `409` du refus : c'est le seul message admis ici.
  expect(problemes).toEqual([expect.stringMatching(/status of 409/)])
  problemes.length = 0
})

test('« Jeté » : « Annuler » reste 6 s après un appui au doigt, puis la salutation revient ; la phrase du Frigo rebondit, pas à l’arrivée', async ({ page, context, hasTouch }) => {
  const aJeter = {
    ...structuredClone(AUJOURDHUI),
    chore: {
      kind: 'discard',
      dish_id: '00000000-0000-4000-8000-0000000000d2',
      dish_short_name: 'chili',
      portion_ids: ['00000000-0000-4000-8000-0000000000c1'],
      origin: 'taken_out',
      due_on: '2026-11-07',
      taken_out_on: '2026-11-05',
    },
    worlds: { ...AUJOURDHUI.worlds, fridge: { ...AUJOURDHUI.worlds.fridge, state: 'to_discard', portions: 19, to_discard: 1 } },
  }
  const envois: { chemin: string; corps: unknown }[] = []
  await simuleLApi(context, aJeter, async (route) => {
    envois.push({ chemin: new URL(route.request().url()).pathname, corps: route.request().postDataJSON() })
    // Le serveur garde ce qu'il a réglé : la relecture qui suit la réponse rend l'état d'après.
    Object.assign(aJeter, { chore: null, worlds: { ...aJeter.worlds, fridge: AUJOURDHUI.worlds.fridge } })
    await route.fulfill({
      status: 201,
      json: {
        resolved: 1,
        skipped: 0,
        resolution_id: '00000000-0000-4000-8000-0000000000f1',
        undo_until: '2026-11-13T19:30:30Z',
        patch: { chore: null, worlds: { fridge: AUJOURDHUI.worlds.fridge }, server_now: '2026-11-13T19:30:00Z', outcome: 'done' },
      },
    })
  })
  // La transformation de la phrase du Frigo, relevée à l'instant où elle entre dans la page, avant toute image d'animation.
  await page.addInitScript(() => {
    const releves: { phrase: string; transformation: string }[] = []
    Object.assign(window, { releves })
    new MutationObserver((mutations) => {
      for (const ajout of mutations.flatMap((mutation) => [...mutation.addedNodes])) {
        if (!(ajout instanceof Element)) continue
        for (const phrase of [ajout, ...ajout.querySelectorAll('*')].filter((element) => element.matches('a[href="/frigo"] > span:last-child')))
          releves.push({ phrase: (phrase.textContent ?? '').replace(/\s+/g, ' '), transformation: getComputedStyle(phrase).transform })
      }
    }).observe(document, { childList: true, subtree: true })
  })
  const releves = () => page.evaluate(() => (window as unknown as { releves: { phrase: string; transformation: string }[] }).releves)
  await page.goto('/')

  // Un doigt levé ne survole plus rien ; une souris restée immobile serait sur « Annuler », venu à la place de « Jeté », et le retiendrait.
  const jete = page.getByRole('button', { name: 'Jeté' })
  if (hasTouch) {
    await jete.tap()
  } else {
    await jete.click()
    await page.mouse.move(0, 0)
  }
  const annuler = page.getByRole('button', { name: 'Annuler le jet' })
  await expect(page.locator('.bulle')).toContainText('Merci ! Frigo propre.')
  await expect(annuler).toBeFocused()
  expect(envois).toEqual([{ chemin: '/api/v1/me/chore-resolutions', corps: { kind: 'discard', portion_ids: ['00000000-0000-4000-8000-0000000000c1'], confirmed_not_eaten: false } }])
  expect(await releves()).toEqual([
    { phrase: '19 parts, 1 à jeter', transformation: 'none' },
    { phrase: '18 parts, 2 à sortir', transformation: expect.stringMatching(/^matrix\(0\.9, 0, 0, 0\.9, /) },
  ])

  // Le focus posé par l'écran après un appui au doigt n'est pas celui du clavier : il ne retient pas le délai.
  await page.waitForTimeout(4_500)
  await expect(annuler).toBeVisible()
  await expect(annuler).toHaveCount(0, { timeout: 2_500 })
  await expect(page.locator('.bulle')).toHaveText('Bonsoir Sam ! Ce soir, c’est lasagnes.')
  expect(envois).toHaveLength(1)
})

test('à 390 px, un plat prévu au nom d’un seul long mot passe à la ligne dans la tuile Semaine', async ({ page, context }) => {
  const plat = 'Anticonstitutionnellementpoêléedelégumes'
  const semaine = { state: 'upcoming', next: [{ day: '2026-11-16', meal: 'lunch', kind: 'portion', short_name: plat }] }
  await simuleLApi(context, { ...AUJOURDHUI, worlds: { ...AUJOURDHUI.worlds, week: semaine } })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const phrase = page.getByRole('link', { name: TUILES[0] }).getByText(plat)
  await expect(phrase).toBeVisible()
  await page.evaluate(() => document.fonts.ready)

  expect(await phrase.evaluate((element) => element.scrollWidth <= element.clientWidth), 'la phrase reste dans la tuile').toBe(true)
  await expectNoHorizontalScroll(page)
})
