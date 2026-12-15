import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { expectNoHorizontalScroll } from './garde.ts'
import { expect, settle, test } from './parcours/journey.ts'

/*
 * Les preuves « Largeur 320 px » et « Zoom 200 % » de F25, sur les écrans de la fondation et de l'entrée que les autres essais ne jouent
 * qu'à 390 et 1440 px : la porte, l'accueil, « Mon compte », « Notre foyer » et la page introuvable (la semaine, le frigo, Cuisiner,
 * Aujourd'hui, les réglages et la barre le sont dans leurs propres essais). Le zoom du navigateur à 200 % sur l'écran du PC (1440 × 900)
 * laisse à la page une fenêtre de 720 × 450 px CSS ; le texte seul à 200 % (WCAG 1.4.4) se joue, comme ailleurs, sur 640 px.
 */

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

async function readable(page: Page, what: string) {
  await settle(page)
  await expectNoHorizontalScroll(page, `${what} : aucun défilement horizontal`)
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations, `${what} : aucune violation axe`).toEqual([])
}

const SCREENS: { screen: string; path: string; title: string; signedIn: boolean }[] = [
  { screen: 'la porte', path: '/entrer', title: 'Popote', signedIn: false },
  { screen: 'l’accueil', path: '/', title: 'Aujourd’hui', signedIn: true },
  { screen: '« Mon compte »', path: '/compte', title: 'Mon compte', signedIn: true },
  { screen: '« Notre foyer »', path: '/foyer', title: 'Notre foyer', signedIn: true },
  { screen: 'la page introuvable', path: '/nulle-part', title: 'Page introuvable', signedIn: true },
]

for (const { screen, path, title, signedIn } of SCREENS) {
  test.describe(screen, () => {
    test.beforeEach(({ world, phone }) => {
      if (signedIn) world.signIn(phone, world.addOwner('Sam', 'sam@exemple.fr'))
    })

    test('à 320 px de large, rien ne déborde, aucune violation axe', async ({ page }, info) => {
      test.skip(info.project.name === 'pc', 'un écran de 320 px est celui d’un téléphone')
      await page.setViewportSize({ width: 320, height: 568 })
      await page.goto(path)
      await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible()
      await readable(page, '320 px')
    })

    test('zoomé à 200 % sur le PC, puis le texte seul à 200 % : rien ne déborde, aucune violation axe', async ({ page }, info) => {
      test.skip(info.project.name !== 'pc', 'le zoom du navigateur se joue sur l’écran du PC')
      await page.setViewportSize({ width: 720, height: 450 })
      await page.goto(path)
      await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible()
      await readable(page, 'zoom 200 %')

      await page.setViewportSize({ width: 640, height: 900 })
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '200%'
      })
      await readable(page, 'texte à 200 %')
    })
  })
}
