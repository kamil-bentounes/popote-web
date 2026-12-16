import AxeBuilder from '@axe-core/playwright'
import type { Locator, Page } from '@playwright/test'
import { CONTROLES } from './banc.ts'
import { test, expect, expectNoHorizontalScroll } from './garde.ts'
import { simuleLesRepas } from './aides/semaine.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

async function tropPetits(page: Page) {
  return page.locator(CONTROLES).evaluateAll((elements) =>
    elements
      .map((element) => ({ nom: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName, boite: element.getBoundingClientRect() }))
      .filter(({ nom, boite }) => nom !== 'Aller au contenu' && boite.width > 0 && (boite.height < 44 || boite.width < 44))
      .map(({ nom, boite }) => `${nom} ${Math.round(boite.width)}×${Math.round(boite.height)}`),
  )
}

const sansMouvement = (page: Page) => page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)
const sansViolation = async (page: Page) => expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])

test.use({ serviceWorkers: 'block' })

test('changer un repas : sa feuille, un autre plat, un seul envoi ; Popote dit quand sortir, le focus au repas changé', async ({ page, context, browserName }, testInfo) => {
  const envois = await simuleLesRepas(context)
  // Sous WebKit, une capture glisse un `<style>` que la CSP refuse (voir semaine.spec.ts) : les autres navigateurs la donnent.
  const capture = async (nom: string) => {
    if (browserName !== 'webkit') await page.screenshot({ path: testInfo.outputPath(nom) })
  }
  await page.goto('/semaine')
  await expect(page.getByRole('region', { name: 'mar. 17' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const jours = page.getByRole('region', { name: 'Les repas' })
  await expect(jours.getByRole('button', { name: /^samedi 14/ })).toHaveCount(0)
  await sansMouvement(page)
  expect(await tropPetits(page)).toEqual([])

  const ligne = jours.getByRole('button', { name: /^mardi 17, soir : Gratin, pour Sam et Léa/ })
  await ligne.click()
  const feuille = page.getByRole('dialog', { name: 'Mardi soir' })
  await expect(feuille.getByRole('group', { name: 'Pour qui ?' })).toBeVisible()
  await sansMouvement(page)
  expect(await tropPetits(page)).toEqual([])
  await sansViolation(page)
  await capture('repas-feuille.png')
  await page.keyboard.press('Escape')
  await expect(feuille).toBeHidden()
  await expect(ligne).toBeFocused()

  await ligne.click()
  await feuille.getByRole('button', { name: 'Autre chose' }).click()
  await expect(feuille.getByRole('textbox', { name: 'Un mot' })).toBeVisible()
  expect(await tropPetits(page)).toEqual([])
  await sansViolation(page)
  await capture('repas-autre-chose.png')
  await feuille.getByRole('button', { name: 'Retour' }).click()

  await feuille.getByRole('button', { name: 'Un autre plat' }).click()
  const curry = feuille.getByRole('button', { name: /^Curry .*, à sortir demain soir, 4 parts$/ })
  await expect(curry).toBeVisible()
  await expectNoHorizontalScroll(page)
  expect(await tropPetits(page)).toEqual([])
  await sansViolation(page)
  await capture('repas-plats.png')
  await curry.dblclick()

  const bulle = page.getByRole('status').filter({ hasText: 'Curry mardi soir.' })
  await expect(bulle).toHaveText('Curry mardi soir. À sortir demain soir, du coup.')
  await expect(feuille).toBeHidden()
  // § 12 : un choix dans la feuille d'un repas rend le focus à la carte de ce repas ; la bulle dit la suite sans le prendre.
  await expect(jours.getByRole('button', { name: /^mardi 17, soir : Curry, pour Sam et Léa/ })).toBeFocused()
  expect(envois).toHaveLength(1)
  expect(envois[0]?.chemin).toBe('/meal-changes')
  expect(envois[0]?.cle).toMatch(/^"[0-9a-f-]{36}"$/)
  expect(envois[0]?.corps).toMatchObject({ day: '2026-11-17', meal: 'dinner', persons: [{ plan: { kind: 'portion', dish_id: '00000000-0000-4000-8000-0000000000d3' } }, {}] })
  await sansMouvement(page)
  await sansViolation(page)
  await capture('repas-change.png')
})

/** La feuille de mardi soir, ouverte au clavier depuis sa ligne. */
async function ouvreMardiSoir(page: Page) {
  await page.goto('/semaine')
  await page.getByRole('region', { name: 'Les repas' }).getByRole('button', { name: /^mardi 17, soir : Gratin, pour Sam et Léa/ }).press('Enter')
  return page.getByRole('dialog', { name: 'Mardi soir' })
}

test('la feuille d’un repas au clavier : « Un autre plat » et « Autre chose » posent le focus sur « Retour », qui le rend au bouton touché', async ({ page, context }) => {
  await simuleLesRepas(context)
  const feuille = await ouvreMardiSoir(page)
  const retour = feuille.getByRole('button', { name: 'Retour' })

  for (const nom of ['Un autre plat', 'Autre chose']) {
    const choix = feuille.getByRole('button', { name: nom, exact: true })
    await choix.press('Enter')
    await expect(retour).toBeFocused()
    await retour.press('Enter')
    await expect(choix).toBeFocused()
  }
})

test('« Un autre plat » quand les plats ne se lisent pas : le focus est sur « Retour », au-dessus de la phrase qui le dit', async ({ page, context, problemes }) => {
  await simuleLesRepas(context)
  await context.route('**/api/v1/meal-choices**', (route) =>
    route.fulfill({ status: 503, contentType: 'application/problem+json', json: { title: 'x', code: 'service_indisponible' } }),
  )
  const feuille = await ouvreMardiSoir(page)

  await feuille.getByRole('button', { name: 'Un autre plat' }).press('Enter')
  await expect(feuille.getByText('Je n’ai pas pu lire les plats.')).toBeVisible()
  await expect(feuille.getByRole('button', { name: 'Retour' })).toBeFocused()
  // Une lecture et ses reprises : rien d'autre que ces 503 dans la console.
  const echecs = problemes.splice(0)
  expect(echecs.length).toBeGreaterThan(0)
  expect(echecs).toEqual(echecs.map(() => expect.stringMatching(/status of 503/)))
})

test('déplacer un repas au clavier : « Déplacer », Échap rend la ligne, « Mettre ici » pose la carte ; Popote le dit', async ({ page, context, browserName }, testInfo) => {
  const envois = await simuleLesRepas(context)
  await page.goto('/semaine')
  await expect(page.getByRole('region', { name: 'mar. 17' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const jours = page.getByRole('region', { name: 'Les repas' })
  const ligne = jours.getByRole('button', { name: /^mardi 17, soir : Gratin, pour Sam et Léa/ })
  const feuille = page.getByRole('dialog', { name: 'Mardi soir' })
  const bulle = page.locator('.bulle')
  const cibles = jours.getByRole('button', { name: /^Mettre ici/ })
  const deplace = async () => {
    await ligne.focus()
    await page.keyboard.press('Enter')
    await feuille.getByRole('button', { name: 'Déplacer' }).focus()
    await page.keyboard.press('Enter')
    await expect(feuille).toBeHidden()
    await expect(bulle).toHaveText('Gratin va où ? Touche le repas visé.')
    await expect(bulle).toBeFocused()
  }

  await deplace()
  await expect(cibles).toHaveCount(12)
  await sansMouvement(page)
  expect(await tropPetits(page)).toEqual([])
  await expectNoHorizontalScroll(page)
  await sansViolation(page)
  if (browserName !== 'webkit') await page.screenshot({ path: testInfo.outputPath('repas-deplacer.png'), fullPage: true })
  await page.keyboard.press('Escape')
  await expect(cibles).toHaveCount(0)
  await expect(ligne).toBeFocused()

  await deplace()
  await jours.getByRole('button', { name: 'Mettre ici : mercredi 18, midi' }).focus()
  await page.keyboard.press('Enter')

  await expect(bulle).toHaveText('Gratin mercredi midi.')
  await expect(bulle).toBeFocused()
  await expect(cibles).toHaveCount(0)
  await expect(jours.getByRole('button', { name: /^mercredi 18, midi : Gratin, pour Sam et Léa/ })).toBeVisible()
  expect(envois).toHaveLength(1)
  expect(envois[0]?.chemin).toBe('/meal-moves')
  expect(envois[0]?.corps).toMatchObject({ from: { day: '2026-11-17', meal: 'dinner' }, to: { day: '2026-11-18', meal: 'lunch' } })
  await sansViolation(page)
})

test('glisser une carte : au doigt après un appui long (la page ne défile pas), à la souris dès qu’elle bouge', async ({ page, context, browserName, isMobile }, testInfo) => {
  const envois = await simuleLesRepas(context)
  await page.goto('/semaine')
  await expect(page.getByRole('region', { name: 'mar. 17' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const jours = page.getByRole('region', { name: 'Les repas' })
  const ligne = jours.getByRole('button', { name: /^mardi 17, soir : Gratin, pour Sam et Léa/ })
  const cible = jours.getByRole('button', { name: 'Mettre ici : mercredi 18, midi' })
  const emportee = page.locator('[data-carried]')
  // Du milieu de l'écran : la page ne défile pas pendant le geste, et une cible au bas de l'écran serait sous la barre.
  await ligne.evaluate((element) => element.scrollIntoView({ block: 'center' }))
  await sansMouvement(page)
  const depart = await centre(ligne)
  const defilement = await page.evaluate(() => scrollY)
  // La cible paraît à la prise de la carte : on la vise là où elle est alors.
  const versLaCible = async (bouge: (point: { x: number; y: number }) => Promise<unknown>) => {
    await expect(cible).toBeVisible()
    const arrivee = await centre(cible)
    for (let pas = 1; pas <= 10; pas++) await bouge({ x: depart.x + ((arrivee.x - depart.x) * pas) / 10, y: depart.y + ((arrivee.y - depart.y) * pas) / 10 })
    return arrivee
  }

  if (isMobile && browserName === 'chromium') {
    // Un vrai doigt (Chromium seul l'envoie) : posé, tenu, puis glissé ; la page ne doit pas défiler sous lui.
    const session = await context.newCDPSession(page)
    const doigt = (type: 'touchStart' | 'touchMove' | 'touchEnd', point?: { x: number; y: number }) =>
      session.send('Input.dispatchTouchEvent', { type, touchPoints: point === undefined ? [] : [{ ...point, id: 1 }] })
    await doigt('touchStart', depart)
    const doigtPose = await versLaCible((point) => doigt('touchMove', point))
    await expect(emportee).toBeVisible()
    // Le doigt cacherait la carte : elle se tient au-dessus de lui (à l'inclinaison près).
    const carte = await emportee.locator('span').first().boundingBox()
    expect(carte!.y + carte!.height).toBeLessThanOrEqual(doigtPose.y + 4)
    await expect(cible).toHaveAttribute('data-over')
    expect(await page.evaluate(() => scrollY)).toBe(defilement)
    await page.screenshot({ path: testInfo.outputPath('repas-glisser.png') })
    await doigt('touchEnd')
  } else {
    await page.mouse.move(depart.x, depart.y)
    await page.mouse.down()
    await page.mouse.move(depart.x, depart.y + 20)
    await versLaCible(({ x, y }) => page.mouse.move(x, y))
    await expect(emportee).toBeVisible()
    await expect(cible).toHaveAttribute('data-over')
    if (browserName !== 'webkit') await page.screenshot({ path: testInfo.outputPath('repas-glisser.png') })
    await page.mouse.up()
  }

  await expect(page.locator('.bulle')).toHaveText('Gratin mercredi midi.')
  await expect(emportee).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(jours.getByRole('button', { name: /^mercredi 18, midi : Gratin, pour Sam et Léa/ })).toBeVisible()
  expect(envois).toHaveLength(1)
  expect(envois[0]?.corps).toMatchObject({ from: { day: '2026-11-17', meal: 'dinner' }, to: { day: '2026-11-18', meal: 'lunch' } })
})

async function centre(element: Locator) {
  const boite = await element.boundingBox()
  if (boite === null) throw new Error('élément hors page')
  return { x: boite.x + boite.width / 2, y: boite.y + boite.height / 2 }
}
