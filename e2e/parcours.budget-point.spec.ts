import type { Page } from '@playwright/test'
import { bubble, expect, reviewTest as test, spaced } from './parcours/budget-journey.ts'

/*
 * Le point du mois, au clic (spec du monde Budget, § 10 et § 19, scénarios 12, 32, 33 et 34), sur téléphone et sur PC : le 1er décembre,
 * novembre est bouclé avec 60 € de reste. Sam fait le point dans son navigateur, Léa répond dans le sien. Les parts de chacun, le
 * reste et ce qui est mis de côté viennent de l'API simulée (`budget-review-world.ts`) : l'écran ne calcule rien.
 */

/** La phrase de la bulle du Budget, sans ses boutons. */
const said = (page: Page) => page.locator('[data-budget-bubble]')
/** Le texte entier, espaces insécables comprises, pas un morceau. */
const exactly = (text: string) => new RegExp(`^${spaced(text).source}$`)
const transferRow = (page: Page, name: string) => page.getByRole('region', { name: 'Les virements' }).getByRole('listitem').filter({ hasText: name })
const topBlock = (page: Page) => page.getByRole('region', { name: 'Pour finir décembre' })
const reviewPost = (page: Page, name: string) => page.getByRole('list', { name: 'Les postes de novembre' }).getByRole('listitem').filter({ hasText: name })
const leftoverQuestion = (page: Page) => page.getByRole('group', { name: 'Les 60 € qui restent ?' })
const choicePhrase = (page: Page) => page.locator('[data-choice-phrase]')
const leftoverSetting = (page: Page) => page.getByRole('list', { name: 'Les réglages' }).getByRole('listitem', { name: 'Le reste du mois' })

/** Du Budget aux réglages, par le bouton du haut. */
async function openSettings(page: Page) {
  await page.goto('/budget')
  await page.getByRole('link', { name: 'Réglages du budget' }).click()
  await expect(page).toHaveURL(/\/budget\/reglages$/)
}

/**
 * Du Budget au point : la bulle le propose dès que le mois est bouclé ; une fois le point validé par l'un, elle pose aux deux la question
 * du reste (§ 10).
 */
async function openReview(page: Page, bubbleSays = 'Novembre est bouclé ! On fait le point ?') {
  await page.goto('/budget')
  await expect(said(page)).toHaveText(exactly(bubbleSays))
  await page.getByRole('link', { name: 'Faire le point' }).click()
  await expect(page).toHaveURL(/\/budget\/point$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Le point de novembre')
}

/** Sam valide le point, puis propose « Le déduire » à Léa. */
async function proposeToDeduct(page: Page) {
  await openReview(page)
  await page.getByRole('button', { name: 'C’est noté' }).click()
  await leftoverQuestion(page).getByRole('button', { name: 'Le déduire' }).click()
  await page.getByRole('button', { name: 'Proposer' }).click()
  await expect(bubble(page)).toHaveText(exactly('C’est proposé à Léa.'))
}

test.describe('le point du 1er', () => {
  test('12. le point montre chaque poste et le reste, les trois réponses disent les parts de l’API, et rien ne change avant le « D’accord » de Léa', async ({
    page,
    lea,
    world,
  }) => {
    await openReview(page)
    await expect(bubble(page)).toHaveText(exactly('Novembre est bouclé ! 60 € n’ont pas été dépensés.'))
    await expect(reviewPost(page, 'Courses')).toContainText(spaced('470 / 500 €'))
    await expect(reviewPost(page, 'Courses')).toContainText('30 € de moins')
    await expect(reviewPost(page, 'Restaurants')).toContainText(spaced('188 / 200 €'))
    await expect(reviewPost(page, 'Restaurants')).toContainText('12 € de moins')
    await expect(reviewPost(page, 'Sorties et culture')).toContainText(spaced('94 / 100 €'))
    await expect(reviewPost(page, 'Fast-food à emporter')).toContainText(spaced('68 / 80 €'))
    await expect(reviewPost(page, 'Charges fixes')).toContainText(spaced('1 200 €'))
    await expect(reviewPost(page, 'Charges fixes')).toContainText('pile')

    await page.getByRole('button', { name: 'C’est noté' }).click()
    const question = leftoverQuestion(page)
    await expect(question.getByRole('button')).toHaveText(['Le reprendre', 'Le garder en coussin', 'Le déduire'])
    const propose = page.getByRole('button', { name: 'Choisis pour les 60 €' })
    await expect(propose).toBeVisible()

    await question.getByRole('button', { name: 'Le reprendre' }).click()
    await expect(choicePhrase(page)).toHaveText(
      exactly('Chacun reprend sa part. Sam : 39 €, Léa : 21 €. Vous faites le virement vers vos comptes perso : je ne vire jamais.'),
    )
    await question.getByRole('button', { name: 'Le garder en coussin' }).click()
    await expect(choicePhrase(page)).toHaveText(exactly('Un coussin. Ils restent sur le compte, pour un mois plus cher.'))
    await question.getByRole('button', { name: 'Le déduire' }).click()
    await expect(choicePhrase(page)).toHaveText(exactly('Moins à verser. 39 € de moins pour toi, 21 € de moins pour Léa, en janvier.'))
    expect(world.writesTo('/budget/leftovers'), 'choisir n’écrit rien').toEqual([])

    await page.getByRole('button', { name: 'Proposer' }).click()
    await expect(bubble(page)).toHaveText(exactly('C’est proposé à Léa.'))
    expect(world.writesTo('/budget/leftovers').map(({ body }) => body)).toEqual([{ choice: 'deduct', always: false }])

    // Avant la réponse de Léa, les 60 € restent à décider, chez l'un comme chez l'autre, et aucun virement ne bouge.
    await page.getByRole('link', { name: 'Retour au budget' }).click()
    await expect(topBlock(page)).toContainText(spaced('dont 80 € gardés pour « Copropriété » et 60 € à décider.'))
    await lea.goto('/budget')
    await expect(said(lea)).toHaveText(exactly('Sam propose : déduire les 60 € de novembre. Toi 21 €, Sam 39 €. D’accord ?'))
    await expect(topBlock(lea)).toContainText(spaced('dont 80 € gardés pour « Copropriété » et 60 € à décider.'))
    await expect(transferRow(lea, 'Ton virement')).toHaveText(exactly('LTon virement372 €Reçu le 30'))

    // « Non » : la question revient à Sam, telle quelle ; chez Léa, la bulle repose la question du reste, le point étant fait.
    await lea.getByRole('button', { name: 'Non' }).click()
    await expect(said(lea)).toHaveText(exactly('Les 60 € qui restent ?'))
    await expect(topBlock(lea)).toContainText(spaced('et 60 € à décider.'))
    await page.reload()
    await page.getByRole('link', { name: 'Faire le point' }).click()
    await expect(bubble(page)).toHaveText(exactly('Léa a dit non pour les 60 € de novembre.'))
    await expect(leftoverQuestion(page).getByRole('button')).toHaveText(['Le reprendre', 'Le garder en coussin', 'Le déduire'])
  })

  test('32. le reste est demandé aux deux, et tant que personne n’a répondu, il est « à décider », hors de « Pour finir le mois »', async ({ page, lea }) => {
    await openReview(page)
    await page.getByRole('button', { name: 'C’est noté' }).click()
    await expect(page.getByText('60 € à décider', { exact: true })).toBeVisible()

    await openReview(lea, 'Les 60 € qui restent ?')
    await expect(bubble(lea)).toHaveText(exactly('Novembre est bouclé ! 60 € n’ont pas été dépensés.'))
    await expect(leftoverQuestion(lea).getByRole('button')).toHaveText(['Le reprendre', 'Le garder en coussin', 'Le déduire'])
    await expect(lea.getByText('60 € à décider', { exact: true })).toBeVisible()
    await leftoverQuestion(lea).getByRole('button', { name: 'Le déduire' }).click()
    await expect(choicePhrase(lea)).toHaveText(exactly('Moins à verser. 21 € de moins pour toi, 39 € de moins pour Sam, en janvier.'))

    await lea.getByRole('link', { name: 'Retour au budget' }).click()
    const top = topBlock(lea)
    await expect(top).toContainText(spaced('1 020 €'))
    await expect(top).toContainText(spaced('Sur le compte : 1 160 €, dont 80 € gardés pour « Copropriété » et 60 € à décider.'))
  })

  test('33. « Le déduire », accepté par Léa, met 60 € à déduire de janvier ; les virements de décembre, déjà préparés, ne bougent pas', async ({
    page,
    lea,
    world,
  }) => {
    await proposeToDeduct(page)

    await lea.goto('/budget')
    await expect(said(lea)).toHaveText(exactly('Sam propose : déduire les 60 € de novembre. Toi 21 €, Sam 39 €. D’accord ?'))
    await lea.getByRole('button', { name: 'D’accord' }).click()
    await expect(said(lea)).toHaveText(exactly('Tout est rangé. 1 020 € pour finir décembre.'))
    expect(world.writesTo('/budget/proposals').map(({ body }) => body)).toEqual([{ answer: 'accept' }])
    await expect(topBlock(lea)).toContainText(spaced('Sur le compte : 1 160 €, dont 80 € gardés pour « Copropriété » et 60 € à déduire.'))
    await expect(transferRow(lea, 'Ton virement')).toHaveText(exactly('LTon virement372 €Reçu le 30'))
    await expect(transferRow(lea, 'Sam')).toHaveText(exactly('SSam691 €Reçu le 30'))

    await page.reload()
    await expect(bubble(page)).toHaveText(exactly('Novembre est rangé ! Les 60 € sont déduits du virement de janvier.'))
    await page.getByRole('link', { name: 'Retour au budget' }).click()
    await expect(transferRow(page, 'Ton virement')).toHaveText(exactly('STon virement691 €Reçu le 30'))
    await expect(topBlock(page)).toContainText(spaced('60 € à déduire.'))
  })
})

test.describe('« Toujours pareil »', () => {
  test('34. « Le déduire », toujours pareil, accepté par Léa, devient la règle du foyer pour le reste', async ({ page, lea, world }) => {
    await openReview(page)
    await page.getByRole('button', { name: 'C’est noté' }).click()
    await leftoverQuestion(page).getByRole('button', { name: 'Le déduire' }).click()
    await page.getByRole('checkbox', { name: 'Toujours pareil' }).check()
    await page.getByRole('button', { name: 'Proposer' }).click()
    await expect(bubble(page)).toHaveText(exactly('C’est proposé à Léa.'))
    expect(world.writesTo('/budget/leftovers').map(({ body }) => body)).toEqual([{ choice: 'deduct', always: true }])

    await openSettings(lea)
    await expect(leftoverSetting(lea)).toContainText('On vous le demande chaque mois.')
    await lea.getByRole('link', { name: 'Retour au budget' }).click()
    await lea.getByRole('button', { name: 'D’accord' }).click()
    await expect(said(lea)).toHaveText(exactly('Tout est rangé. 1 020 € pour finir décembre.'))

    await openSettings(lea)
    await expect(leftoverSetting(lea)).toContainText('Toujours : le déduire.')
    await openSettings(page)
    await expect(leftoverSetting(page)).toContainText('Toujours : le déduire.')
  })

  test.describe('avec « Toujours : le déduire »', () => {
    test.use({ review: { rule: 'deduct' } })

    test('34. le point suivant applique la règle sans question et le dit ; elle se change dans les réglages, par une proposition à Léa', async ({
      page,
      lea,
      world,
    }) => {
      await openReview(page)
      await page.getByRole('button', { name: 'C’est noté' }).click()
      await expect(bubble(page)).toHaveText(exactly('Novembre : les 60 € sont déduits de janvier, comme d’habitude.'))
      await expect(leftoverQuestion(page)).toHaveCount(0)
      await page.getByRole('link', { name: 'Retour au budget' }).click()
      await expect(topBlock(page)).toContainText(spaced('dont 80 € gardés pour « Copropriété » et 60 € à déduire.'))
      expect(world.writesTo('/budget/leftovers'), 'aucune question, aucune proposition').toEqual([])

      await openSettings(page)
      const setting = leftoverSetting(page)
      await expect(setting).toContainText('Toujours : le déduire.')
      await setting.getByRole('button', { name: 'Le reste du mois' }).click()
      // Le bouton radio est caché sous son étiquette : c'est elle qu'on touche.
      await setting
        .locator('label')
        .filter({ has: page.getByRole('radio', { name: 'On nous le demande' }) })
        .click()
      await expect(setting.getByRole('radio', { name: 'On nous le demande' })).toBeChecked()
      await setting.getByRole('button', { name: 'Proposer' }).click()
      await expect(setting).toContainText(spaced('C’est proposé à Léa. À partir du prochain point : « On nous le demande ».'))
      await expect(setting).toContainText('Toujours : le déduire.')
      expect(world.writesTo('/budget/settings').map(({ body }) => body)).toEqual([{ rule: 'ask' }])

      await openSettings(lea)
      await expect(leftoverSetting(lea)).toContainText(spaced('Sam propose « On nous le demande ».'))
      await expect(leftoverSetting(lea)).toContainText('Toujours : le déduire.')
      await lea.getByRole('link', { name: 'Retour au budget' }).click()
      await expect(said(lea)).toHaveText(
        exactly('Sam propose un changement. Le reste du mois : « On nous le demande » au lieu de « Le déduire », à partir du prochain point. D’accord ?'),
      )
      await lea.getByRole('button', { name: 'D’accord' }).click()
      await expect(said(lea)).toHaveText(exactly('Tout est rangé. 1 020 € pour finir décembre.'))
      expect(world.writesTo('/budget/proposals').map(({ body }) => body)).toEqual([{ answer: 'accept' }])
      await openSettings(lea)
      await expect(leftoverSetting(lea)).toContainText('On vous le demande chaque mois.')
      await openSettings(page)
      await expect(leftoverSetting(page)).toContainText('On vous le demande chaque mois.')
    })
  })
})
