import type { Page } from '@playwright/test'
import { capture, enableNotifications, expect, test } from './parcours/settings-journey.ts'
import { TODAY } from './parcours/settings-world.ts'

/*
 * Les critères d'acceptation de « Foyer et réglages » (spec § 16) que le front prouve : au clic, contre le monde simulé de
 * `parcours/settings-world.ts`, à deux navigateurs quand le critère en a deux. Les écrans passés sont capturés à côté de leur référence
 * (critère 20). Ce que seule l'API prouve (rappels, plage de silence, archive, compteur de Popote…) est éprouvé dans popote-api ; la
 * demande de fusion qui livre ces scénarios en tient la liste.
 */

const TOMORROW = '2026-11-21'
/** Les espaces des nombres français sont fines et insécables : les phrases attendues les lisent comme des espaces. */
const spaced = (text: string) => new RegExp(text.replace(/ (?=\d{3}\b)/g, '\\s'))

const energyField = (page: Page) => page.getByRole('textbox', { name: /^Énergie/ })
const proteinField = (page: Page) => page.getByRole('textbox', { name: /^Protéines/ })
const bubble = (page: Page) => page.getByTestId('bulle-objectifs')

/** Une valeur tapée dans le champ d'une jauge, validée par Entrée. */
async function type(field: ReturnType<typeof energyField>, value: string) {
  await field.fill(value)
  await field.press('Enter')
}

/** « Enregistrer », la question, puis « Oui » : la marmite dit « Réglé ! ». */
async function saveGoals(page: Page, question: string) {
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(bubble(page)).toContainText(spaced(question))
  await page.getByRole('button', { name: 'Oui' }).click()
  await expect(bubble(page)).toHaveText('Réglé !')
}

/** « Aide-moi à choisir », ses trois réponses, puis « Proposer ». */
async function askForHelp(page: Page, aim: string, activity: string, weight: number) {
  await page.getByRole('button', { name: 'Aide-moi à choisir' }).click()
  await page.getByRole('button', { name: aim }).click()
  await page.getByRole('button', { name: activity, exact: true }).click()
  await page.getByRole('textbox', { name: /^Ton poids/ }).fill(String(weight))
  await page.getByRole('button', { name: 'Proposer' }).click()
}

const goalWrites = (requests: { method: string; url: string }[]) => requests.filter(({ method, url }) => method === 'POST' && url.endsWith('/me/goal-changes'))

test.describe('les réglages et les objectifs', () => {
  test('1. L’avatar de l’accueil ouvre les réglages, et chaque carte dit son état', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('img', { name: 'Sam' })).toBeVisible()
    await capture(page, '01-accueil')
    await page.getByRole('link', { name: 'Réglages' }).click()
    await expect(page).toHaveURL(/\/reglages$/)
    for (const [card, line] of [
      ['Mes objectifs', spaced('2 400 kcal · 160 g')],
      ['Notifications', 'Coupées'],
      ['La cuisine', 'Four, plaques'],
      ['Notre foyer', 'Vous êtes deux'],
      ['Aide et bugs', 'Tout va bien'],
    ] as const) {
      await expect(page.getByRole('link', { name: new RegExp(`^${card}`) })).toContainText(line)
    }
    await capture(page, '04-hub-six-cartes')
  })

  test('2. 2 400 → 2 200 vaut à partir de demain ; aujourd’hui reste jugé contre 2 400', async ({ page, world }) => {
    await page.goto('/reglages/objectifs')
    await capture(page, '06-objectifs')
    await type(energyField(page), '2200')
    await expect(page.getByRole('slider', { name: 'Énergie' })).toHaveValue('2200')
    await page.getByRole('button', { name: 'Enregistrer' }).click()
    await expect(bubble(page)).toContainText(spaced('2 200 kcal et 160 g, à partir de demain ?'))
    await expect(bubble(page)).toContainText('Les jours passés gardent l’ancien objectif.')
    await capture(page, '09-objectifs-recap')
    await page.getByRole('button', { name: 'Oui' }).click()
    await expect(bubble(page)).toHaveText('Réglé !')
    await expect(page.getByRole('heading', { name: 'Mes objectifs', level: 1 })).toBeFocused()
    await capture(page, '10-objectifs-regle')
    expect(world.goalsOf(world.sam)).toEqual({
      current: { energy_kcal: 2400, protein_g: 160, effective_from: '2026-11-01' },
      pending: { energy_kcal: 2200, protein_g: 160, effective_from: TOMORROW },
    })

    await page.goto('/reglages')
    await expect(page.getByRole('link', { name: /^Mes objectifs/ })).toContainText(spaced('2 200 kcal · 160 g dès demain'))
    await page.goto('/')
    await expect(page.getByRole('progressbar', { name: spaced('Énergie : 1 240 sur 2 400 kcal') })).toBeVisible()
  })

  test('3. 1 150 kcal et 255 g sont refusés avant tout envoi ; la poignée ne sort pas des bornes', async ({ page, world }) => {
    await page.goto('/reglages/objectifs')
    await type(energyField(page), '1150')
    await expect(page.getByRole('alert')).toHaveText(spaced('Entre 1 200 et 4 000 kcal.'))
    await energyField(page).press('Escape')
    await type(proteinField(page), '255')
    await expect(page.getByRole('alert')).toHaveText('Entre 40 et 250 g.')

    const slider = page.getByRole('slider', { name: 'Énergie' })
    await slider.focus()
    await slider.press('End')
    await expect(slider).toHaveValue('4000')
    await slider.press('ArrowRight')
    await expect(slider).toHaveValue('4000')
    await slider.press('Home')
    await slider.press('ArrowLeft')
    await expect(slider).toHaveValue('1200')
    expect(goalWrites(world.requests)).toEqual([])
  })

  test('4 et 27. L’aide propose dans le navigateur ; ni le poids ni les réponses ne quittent la page', async ({ page, world }) => {
    await page.goto('/reglages/objectifs')
    await askForHelp(page, 'Perdre un peu', 'Un peu', 82)
    await expect(bubble(page)).toContainText(spaced('Je propose 2 200 kcal et 150 g.'))
    await capture(page, '16-aide-propose')
    await page.getByRole('button', { name: 'Je prends' }).click()
    await expect(page.getByRole('slider', { name: 'Énergie' })).toHaveValue('2200')
    await expect(page.getByRole('slider', { name: 'Protéines' })).toHaveValue('150')
    expect(goalWrites(world.requests), 'rien n’est enregistré avant « Enregistrer »').toEqual([])

    // La valeur sentinelle du critère 27 : 137 kg, et toutes les réponses possibles.
    await askForHelp(page, 'Prendre du muscle', 'Beaucoup', 137)
    await page.getByRole('button', { name: 'Je prends' }).click()
    await saveGoals(page, 'à partir de demain ?')
    const seen = world.requests.map(({ url, headers, body }) => `${url} ${JSON.stringify(headers)} ${body ?? ''}`)
    expect(seen.filter((request) => /\b(?:137|82)\b|poids|weight|perdre|lose|muscle|activ|beaucoup|aim\b/i.test(request))).toEqual([])
  })

  test('22. Deux changements le même jour : seul le dernier attend, et « Comme avant » le rend', async ({ page, world }) => {
    await page.goto('/reglages/objectifs')
    await type(energyField(page), '2200')
    await saveGoals(page, '2 200 kcal et 160 g, à partir de demain ?')
    await type(energyField(page), '2000')
    await saveGoals(page, '2 000 kcal et 160 g, à partir de demain ?')
    expect(world.goalsOf(world.sam).pending).toEqual({ energy_kcal: 2000, protein_g: 160, effective_from: TOMORROW })

    await page.getByRole('slider', { name: 'Énergie' }).press('End')
    await page.getByRole('button', { name: 'Comme avant' }).click()
    await expect(page.getByRole('slider', { name: 'Énergie' })).toHaveValue('2000')
  })

  test('24, 25 et 48. Les propositions restent dans les bornes, et le disent', async ({ page }) => {
    await page.goto('/reglages/objectifs')
    for (const { aim, activity, weight, proposal, limit } of [
      { aim: 'Tenir mon poids', activity: 'Peu', weight: 40, proposal: 'Je propose 1 200 kcal', limit: 'C’est le minimum que je propose.' },
      { aim: 'Prendre du muscle', activity: 'Beaucoup', weight: 150, proposal: 'Je propose 4 000 kcal et 250 g.', limit: 'C’est le maximum que je propose.' },
      { aim: 'Perdre un peu', activity: 'Peu', weight: 40, proposal: 'Je propose 1 200 kcal', limit: 'C’est le minimum que je propose.' },
    ]) {
      await askForHelp(page, aim, activity, weight)
      await expect(bubble(page)).toContainText(spaced(proposal))
      await expect(bubble(page)).toContainText(limit)
      await page.getByRole('button', { name: 'Je règle moi-même' }).click()
    }
  })

  test('41. « Voir ceux de Léa » montre ses objectifs sans moyen de les changer ; son changement est dit « dès demain »', async ({ page, lea }) => {
    await page.goto('/reglages/objectifs')
    await page.getByRole('link', { name: 'Voir ceux de Léa' }).click()
    await expect(page.getByRole('heading', { name: 'Les objectifs de Léa', level: 1 })).toBeVisible()
    await expect(page.getByText(spaced('2 000 kcal · 110 g'))).toBeVisible()
    await expect(page.getByText(spaced('Aujourd’hui : 980 / 2 000 kcal'))).toBeVisible()
    await expect(page.getByRole('slider')).toHaveCount(0)
    await expect(page.getByRole('textbox')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Enregistrer' })).toHaveCount(0)

    await lea.page.goto('/reglages/objectifs')
    await type(energyField(lea.page), '1900')
    await saveGoals(lea.page, '1 900 kcal et 110 g, à partir de demain ?')
    await page.reload()
    await expect(page.getByText(spaced('1 900 kcal · 110 g dès demain'))).toBeVisible()
  })
})

test.describe('les tout premiers objectifs', () => {
  test.use({ goalsSet: false })

  test('5 et 21. « Régler » mène aux objectifs ; les premiers valent dès aujourd’hui, et l’accueil prend leur « sur… »', async ({ page, world }) => {
    await page.goto('/')
    await page.getByRole('link', { name: 'Régler' }).click()
    await expect(page).toHaveURL(/\/reglages\/objectifs$/)
    await type(energyField(page), '2200')
    await page.getByRole('button', { name: 'Enregistrer' }).click()
    await expect(bubble(page)).toContainText(spaced('2 200 kcal et 100 g, dès aujourd’hui ?'))
    await expect(bubble(page)).not.toContainText('Les jours passés')
    await page.getByRole('button', { name: 'Oui' }).click()
    await expect(bubble(page)).toHaveText('Réglé !')
    expect(world.goalsOf(world.sam)).toEqual({ current: { energy_kcal: 2200, protein_g: 100, effective_from: TODAY }, pending: null })

    await page.goto('/')
    await expect(page.getByRole('progressbar', { name: spaced('Énergie : 1 240 sur 2 200 kcal') })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Régler' })).toHaveCount(0)
  })
})

test.describe('les notifications', () => {
  test('10 et 36. Sur un iPhone sans Popote installée, la carte dit comment faire, et rien ne s’abonne', async ({ page, world, browserName }) => {
    test.skip(browserName !== 'webkit', 'l’iPhone seulement')
    await page.goto('/reglages/notifications')
    await expect(page.getByText('Sur iPhone, installe d’abord Popote sur ton écran d’accueil.')).toBeVisible()
    await page.getByRole('button', { name: 'Comment faire' }).click()
    const sheet = page.getByRole('dialog')
    await expect(sheet).toContainText('Touche le bouton Partager de Safari.')
    await expect(sheet).toContainText('Pas dans Safari ? Ouvre d’abord Popote dans Safari.')
    await sheet.getByRole('button', { name: 'Compris' }).click()
    expect(world.requests.filter(({ method, url }) => method === 'POST' && url.includes('/push-subscriptions'))).toEqual([])
  })

  test('6 et 36. Activer, puis un essai arrive sur cet appareil ; le sixième de l’heure est refusé, et le dit', async ({ page, world, sam, browserName, problemes }) => {
    test.skip(browserName !== 'chromium', 'le faux service de push est celui de Chromium')
    await page.goto('/reglages/notifications')
    await capture(page, '18-notifs')
    await enableNotifications(page)
    const sendTest = page.getByRole('button', { name: 'Envoyer un essai' })
    await sendTest.click()
    await expect(page.getByText('Reçu ?')).toBeVisible()
    await capture(page, '19-notifs-essai')
    expect(world.inbox(sam)).toEqual(['Notification d’essai : Popote peut te prévenir sur cet appareil.'])
    // « Non, rien » : la feuille dit ce qui peut cacher une notification (§ 6).
    await page.getByRole('button', { name: 'Non, rien' }).click()
    await expect(page.getByRole('dialog')).toContainText('Un mode Concentration ou Ne pas déranger peut cacher les notifications.')
    await page.getByRole('button', { name: 'Compris' }).click()

    for (let sent = 2; sent <= 5; sent += 1) {
      await sendTest.click()
      await expect.poll(() => world.inbox(sam).length).toBe(sent)
      await expect(sendTest).toBeEnabled()
    }
    await sendTest.click()
    await expect(page.getByRole('alert')).toHaveText('Tu as déjà fait cinq essais cette heure-ci. Réessaie plus tard.')
    expect(world.inbox(sam)).toHaveLength(5)
    expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 429/)])
  })

  test('7 et 37. Sam coupe « Budget » pour lui seul ; la cuisine n’a pas d’interrupteur', async ({ page, lea, world, browserName }) => {
    test.skip(browserName !== 'chromium', 'le faux service de push est celui de Chromium')
    await page.goto('/reglages/notifications')
    await expect(page.getByText('Cuisine : toujours, pendant une session.')).toBeVisible()
    await expect(page.getByRole('switch', { name: /Cuisine/ })).toHaveCount(0)
    const budget = page.getByRole('switch', { name: 'Budget' })
    await budget.click()
    await expect(budget).not.toBeChecked()
    await expect(page.getByText('L’accès à ta banque te préviendra quand même : sans lui je ne lis plus rien.')).toBeVisible()
    await capture(page, '22-notifs-budget')
    expect(world.requests.filter(({ method, url }) => method === 'PUT' && url.includes('/push-settings/')).map(({ url, body }) => [new URL(url).pathname, body])).toEqual([
      ['/api/v1/me/push-settings/budget', '{"enabled":false}'],
    ])

    await lea.page.goto('/reglages/notifications')
    await expect(lea.page.getByRole('switch', { name: 'Budget' })).toBeChecked()
  })

  test('33. Deux appuis rapides sur un interrupteur ne font qu’un changement', async ({ page, world }) => {
    await page.goto('/reglages/notifications')
    const fridge = page.getByRole('switch', { name: 'Frigo' })
    await fridge.dblclick()
    await expect(fridge).not.toBeChecked()
    await page.reload()
    await expect(page.getByRole('switch', { name: 'Frigo' })).not.toBeChecked()
    expect(world.requests.filter(({ method, url }) => method === 'PUT' && url.endsWith('/push-settings/fridge'))).toHaveLength(1)
  })

  test('49. Sur PC, la carte propose « Activer » ; un navigateur sans notifications le dit', async ({ page, context }, info) => {
    test.skip(info.project.name !== 'pc', 'le PC seulement')
    await page.goto('/reglages/notifications')
    await expect(page.getByRole('button', { name: 'Activer' })).toBeVisible()
    await context.addInitScript(() => {
      Reflect.deleteProperty(globalThis, 'Notification')
      Reflect.deleteProperty(globalThis, 'PushManager')
    })
    await page.reload()
    await expect(page.getByText('Ce navigateur ne sait pas envoyer de notifications.', { exact: false })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Activer' })).toHaveCount(0)
  })
})

test.describe('notre foyer', () => {
  test('13. Sam renomme le foyer et prend l’orange ; la couleur de Léa ne se choisit pas', async ({ page, lea }) => {
    await page.goto('/reglages/foyer')
    await capture(page, '27-foyer')
    await page.getByRole('button', { name: 'Changer le nom' }).click()
    await page.getByRole('textbox', { name: 'Le nom du foyer' }).fill('Chez nous')
    await page.getByRole('button', { name: 'Enregistrer' }).click()
    await expect(page.getByText('Le foyer s’appelle maintenant Chez nous.')).toBeVisible()

    await page.getByRole('button', { name: 'Changer la couleur de Sam' }).click()
    const palette = page.getByRole('group', { name: 'La couleur de Sam' })
    await expect(palette.getByRole('button', { name: 'Menthe, celle de Léa' })).toHaveAttribute('aria-disabled', 'true')
    await capture(page, '30-foyer-palette')
    await palette.getByRole('button', { name: 'Orange' }).click()
    await expect(page.getByTestId('bulle-foyer')).toHaveText('Ça te va bien !')
    await expect(page.getByRole('button', { name: 'Changer la couleur de Sam' })).toBeFocused()
    await capture(page, '31-foyer-orange')

    await page.goto('/')
    await expect(page.getByRole('img', { name: 'Sam' })).toHaveClass(/avatar--orange/)
    await lea.page.goto('/reglages')
    await expect(lea.page.getByText('Chez nous')).toBeVisible()
  })

  test('32. Léa prend l’orange la première : Sam l’apprend, et sa grille se met à jour', async ({ page, lea, problemes }) => {
    await page.goto('/reglages/foyer')
    await page.getByRole('button', { name: 'Changer la couleur de Sam' }).click()
    const palette = page.getByRole('group', { name: 'La couleur de Sam' })
    await expect(palette.getByRole('button', { name: 'Orange' })).toBeVisible()

    await lea.page.goto('/reglages/foyer')
    await lea.page.getByRole('button', { name: 'Changer la couleur de Léa' }).click()
    await lea.page.getByRole('group', { name: 'La couleur de Léa' }).getByRole('button', { name: 'Orange' }).click()
    await expect(lea.page.getByTestId('bulle-foyer')).toHaveText('Ça te va bien !')

    await palette.getByRole('button', { name: 'Orange' }).click()
    await expect(page.getByTestId('bulle-foyer')).toContainText('Léa vient de prendre cette couleur.')
    await expect(palette.getByRole('button', { name: 'Orange, celle de Léa' })).toHaveAttribute('aria-disabled', 'true')
    expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 409/)])
  })

  test('34. Léa partie : plus rien d’elle chez Sam ; Léa, sans foyer, garde ses réglages à elle', async ({ page, lea, world, browserName }) => {
    world.leave(world.lea)
    await page.goto('/reglages/foyer')
    await expect(page.getByRole('button', { name: 'Supprimer mon compte' }).or(page.getByRole('link', { name: 'Supprimer mon compte' }))).toBeVisible()
    await expect(page.getByText('Quitter le foyer')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Changer la couleur de Léa' })).toHaveCount(0)
    await page.goto('/reglages/objectifs')
    await expect(page.getByRole('button', { name: 'Enregistrer' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Voir ceux de Léa' })).toHaveCount(0)

    await lea.page.goto('/reglages/donnees')
    await expect(lea.page).toHaveURL(/\/reglages\/donnees$/)
    await expect(lea.page.getByRole('heading', { name: 'Mes données', level: 1 })).toBeVisible()
    await lea.page.goto('/reglages/notifications')
    await expect(lea.page).toHaveURL(/\/reglages\/notifications$/)
    if (browserName !== 'chromium') return
    await enableNotifications(lea.page)
    await lea.page.getByRole('button', { name: 'Envoyer un essai' }).click()
    await expect.poll(() => world.inbox(lea.device)).toHaveLength(1)
    await expect(lea.page).toHaveURL(/\/reglages\/notifications$/)
  })

  test('50. Un nom de foyer avec un lien ou un caractère invisible est refusé, avant tout envoi', async ({ page, world }) => {
    await page.goto('/reglages/foyer')
    await page.getByRole('button', { name: 'Changer le nom' }).click()
    const field = page.getByRole('textbox', { name: 'Le nom du foyer' })
    for (const name of ['Chez nous https://exemple.fr', 'Chez\u202Enous', 'Chez\u0007nous']) {
      await field.fill(name)
      await page.getByRole('button', { name: 'Enregistrer' }).click()
      await expect(page.getByRole('alert')).toHaveText('Un nom de 1 à 40 caractères, sans lien ni caractère invisible.')
    }
    expect(world.requests.filter(({ method }) => method === 'PATCH')).toEqual([])
  })
})
