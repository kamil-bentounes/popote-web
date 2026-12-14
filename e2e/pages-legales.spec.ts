import AxeBuilder from '@axe-core/playwright'
import { test, expect } from './garde.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

// Le service worker ferait passer les appels hors de `context.route` : sans lui, toute requête vers l'API se voit.
test.use({ serviceWorkers: 'block' })

/*
 * Les deux adresses sont déclarées chez des tiers (Enable Banking) : elles s'ouvrent telles quelles, sans session ni API (une API endormie
 * ne doit pas les cacher derrière l'écran de réveil).
 */
for (const { adresse, titre } of [
  { adresse: '/confidentialite', titre: 'Confidentialité' },
  { adresse: '/conditions', titre: 'Conditions d’utilisation' },
]) {
  test(`${adresse} s'ouvre sans session ni API, sans violation axe ni défilement de côté`, async ({ page, context }) => {
    const appels: string[] = []
    await context.route('**/api/**', (route) => (appels.push(route.request().url()), route.abort()))
    await page.goto(adresse)
    await expect(page.getByRole('heading', { name: titre, level: 1 })).toBeVisible()
    await expect(page).toHaveTitle(`${titre} · Popote`)
    await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)
    const axe = await new AxeBuilder({ page }).withTags(BALISES).analyze()
    expect(axe.violations.map((violation) => violation.id)).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'aucun défilement horizontal').toBe(true)
    expect(appels).toEqual([])
  })
}
