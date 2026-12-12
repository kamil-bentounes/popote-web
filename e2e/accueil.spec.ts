import AxeBuilder from '@axe-core/playwright'
import type { BrowserContext, Route } from '@playwright/test'
import { test, expect } from './garde.ts'
import { AUJOURDHUI } from './aides/aujourdhui.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const MOI = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
// Plus aucun repas prévu (§ 4.8) : Cuisiner est mise en avant et son icône s'agite.
const RIEN_DE_PREVU = {
  ...AUJOURDHUI,
  worlds: { ...AUJOURDHUI.worlds, week: { state: 'nothing_planned' }, kitchen: { state: 'suggest', highlight: true, suggested_day: '2026-11-15' } },
}

test.use({ serviceWorkers: 'block' })

async function simuleLApi(context: BrowserContext, today: object = AUJOURDHUI, ecrit?: (route: Route) => Promise<void>) {
  await context.route('**/api/**', (route) => {
    const chemin = new URL(route.request().url()).pathname
    if (chemin === '/api/v1/me') return route.fulfill({ json: MOI })
    if (chemin === '/api/v1/me/today') return route.fulfill({ json: today })
    if (chemin === '/api/v1/me/meal-entries' && route.request().method() === 'POST' && ecrit) return ecrit(route)
    return route.fulfill({ status: 404, contentType: 'application/problem+json', json: { title: 'x', code: 'introuvable' } })
  })
}

const TUILES = [/^Semaine : /, /^Frigo : /, /^Budget : /, /^Cuisiner : /]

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
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'aucun défilement horizontal').toBe(true)
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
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

test('une tuile d’un monde pas encore construit mène à « Bientôt », qui ramène à l’accueil', async ({ page, context }) => {
  await simuleLApi(context)
  await page.goto('/')
  await page.getByRole('link', { name: /^Cuisiner : / }).click()
  await expect(page).toHaveURL(/\/cuisiner$/)
  await expect(page.getByRole('heading', { name: 'Bientôt', level: 1 })).toBeVisible()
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
