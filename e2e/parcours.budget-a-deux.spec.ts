import type { Page } from '@playwright/test'
import { coupleTest as test, expect, spaced } from './parcours/budget-journey.ts'

/*
 * Le budget à deux, au clic (spec du monde Budget, § 12.1 et § 19, scénarios 13, 17 et 22), sur l'API simulée de
 * `budget-couple-world.ts` : Sam a posé le budget, Léa le lit et y répond dans son navigateur. Les parts, les virements et ce qu'une
 * proposition changerait viennent de l'API : l'écran ne calcule rien. Ce que seule l'API tient (aucun rappel du 29 ne part pour une
 * part à confirmer, la proposition remise au budget accepté) est vérifié dans popote-api ; ici, l'écran montre ce qu'elle rend.
 */

/** La phrase de la bulle du Budget, sans ses boutons. */
const said = (page: Page) => page.locator('[data-budget-bubble]')
/** Le texte entier, espaces insécables comprises, pas un morceau. */
const exactly = (text: string) => new RegExp(`^${spaced(text).source}$`)
const transfers = (page: Page) => page.getByRole('region', { name: 'Les virements' }).getByRole('listitem')
const setting = (page: Page, name: string) => page.getByRole('list', { name: 'Les réglages' }).getByRole('listitem', { name })
const proposalNote = (page: Page) => page.getByRole('region', { name: 'La proposition' })
const card = (page: Page, heading: string) => page.getByRole('region', { name: heading, exact: true })
/** Une pastille cochée, par son nom entier : « Électricité 60 €, à deux, cochée » (Chromium précède la virgule d'une espace). */
const checkedPill = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${spaced(name).source.replace(', ', '\\s?, ')}$`) })

/** Du Budget aux réglages, par le bouton du haut. */
async function openSettings(page: Page) {
  await page.goto('/budget')
  await page.getByRole('link', { name: 'Réglages du budget' }).click()
  await expect(page).toHaveURL(/\/budget\/reglages$/)
}

/** Une charge changée dans les réglages : la ligne s'ouvre par son titre, la pastille ouvre la charge, « Entrée » envoie le nouveau montant. */
async function changeCharge(page: Page, list: string, pill: string, amount: string) {
  await setting(page, list).getByRole('button', { name: list }).click()
  await checkedPill(page, pill).click()
  await page.getByRole('textbox', { name: 'Combien ?' }).fill(amount)
  await page.getByRole('textbox', { name: 'Combien ?' }).press('Enter')
}

/** Sam passe l'électricité de 60 € à 65 € : c'est une proposition à Léa, qui dit ce que deviendraient les virements de décembre. */
async function proposeElectricity(page: Page) {
  await openSettings(page)
  await changeCharge(page, 'Charges à deux', 'Électricité 60 €, à deux, cochée', '65')
  await expect(proposalNote(page)).toHaveText(
    exactly('C’est proposé à Léa. Si c’est d’accord, à partir de décembre : toi 694 €, Léa 374 €.Retirer ma proposition'),
  )
  await expect(setting(page, 'Charges à deux')).toContainText('En attente de Léa')
}

test.describe('à deux', () => {
  test('13. Léa voit son virement d’abord, les mêmes postes et le même solde ; elle change la charge « à Sam » comme les siennes, sans proposition', async ({
    page,
    lea,
    world,
  }) => {
    await page.goto('/budget')
    await lea.goto('/budget')
    await expect(transfers(lea)).toHaveText([exactly('LTon virement372 €Reçu le 2'), exactly('SSam691 €Reçu le 2')])
    await expect(transfers(page)).toHaveText([exactly('STon virement691 €Reçu le 2'), exactly('LLéa372 €Reçu le 2')])
    for (const region of ['Les postes', 'Pour finir novembre']) {
      await expect(lea.getByRole('region', { name: region })).toHaveText((await page.getByRole('region', { name: region }).textContent())!)
    }
    await expect(lea.getByRole('region', { name: 'Les postes' })).toContainText(spaced('42 / 100 €'))

    await openSettings(lea)
    await setting(lea, 'Charges perso').getByRole('button', { name: 'Charges perso' }).click()
    await expect(setting(lea, 'Charges perso').getByRole('heading', { level: 3 })).toHaveText(['Les tiennes', 'Celles de Sam'])
    await expect(card(lea, 'Les tiennes')).toContainText(spaced('Mutuelle 35 €'))
    await checkedPill(lea, 'Forfait mobile 20 €, à Sam, cochée').click()
    await lea.getByRole('textbox', { name: 'Combien ?' }).fill('25')
    await lea.getByRole('textbox', { name: 'Combien ?' }).press('Enter')
    await expect(checkedPill(lea, 'Forfait mobile 25 €, à Sam, cochée')).toBeVisible()
    // Une charge perso ne touche à aucun virement : rien n'attend Sam.
    await expect(proposalNote(lea)).toHaveCount(0)
    expect(world.writesTo('/budget/charges')).toEqual([
      { method: 'PATCH', path: expect.stringMatching(/^\/budget\/charges\//), body: { amount: { amount_cents: 2_500, currency: 'EUR' } } },
    ])

    await openSettings(page)
    await expect(proposalNote(page)).toHaveCount(0)
    await setting(page, 'Charges perso').getByRole('button', { name: 'Charges perso' }).click()
    await expect(card(page, 'Les tiennes').getByRole('button')).toHaveCount(1)
    await expect(checkedPill(page, 'Forfait mobile 25 €, à toi, cochée')).toBeVisible()
  })

  test('22. l’électricité à 65 € proposée avant le 29 : les virements de décembre restent 691 € et 372 € tant que Léa n’a rien dit', async ({
    page,
    lea,
    world,
  }) => {
    await proposeElectricity(page)
    await lea.goto('/budget')
    await expect(said(lea)).toHaveText(exactly('Sam propose un changement. Électricité : 65 € au lieu de 60 €. À partir de décembre : toi 374 €, Sam 694 €. D’accord ?'))

    world.prepareDecember()
    await page.goto('/budget')
    await expect(transfers(page)).toHaveText([exactly('STon virement de décembre691 €À verser'), exactly('LLéa, décembre372 €À verser')])
    await lea.reload()
    await expect(transfers(lea)).toHaveText([exactly('LTon virement de décembre372 €À verser'), exactly('SSam, décembre691 €À verser')])
    // Décembre préparé, la proposition vaudrait à partir du mois d'après.
    await openSettings(page)
    await expect(proposalNote(page)).toHaveText(
      exactly('C’est proposé à Léa. Si c’est d’accord, à partir de janvier : toi 694 €, Léa 374 €.Retirer ma proposition'),
    )
  })

  test('22. accepté avant le 29, le changement fait les virements de décembre : 694 € et 374 €', async ({ page, lea, world }) => {
    await proposeElectricity(page)
    await lea.goto('/budget')
    await lea.getByRole('button', { name: 'D’accord' }).click()
    await expect(lea.getByRole('button', { name: 'D’accord' })).toHaveCount(0)

    world.prepareDecember()
    await page.goto('/budget')
    await expect(transfers(page)).toHaveText([exactly('STon virement de décembre694 €À verser'), exactly('LLéa, décembre374 €À verser')])
    await lea.reload()
    await expect(transfers(lea)).toHaveText([exactly('LTon virement de décembre374 €À verser'), exactly('SSam, décembre694 €À verser')])
  })

  test('22. « Non » de Léa retire la proposition : l’électricité revient à 60 €, Sam lit son refus dans sa bulle et peut en proposer une autre', async ({
    page,
    lea,
    world,
  }) => {
    await proposeElectricity(page)
    await lea.goto('/budget')
    await lea.getByRole('button', { name: 'Non' }).click()
    await expect(lea.getByRole('button', { name: 'Non' })).toHaveCount(0)
    expect(world.writesTo('/budget/proposals')).toEqual([{ method: 'POST', path: expect.stringMatching(/answers$/), body: { answer: 'refuse' } }])

    await page.goto('/budget')
    await expect(said(page)).toHaveText(exactly('Léa a dit non pour la charge « Électricité » à 65 €.'))
    await page.locator('.bulle').getByRole('button', { name: 'Compris' }).click()
    await expect(said(page)).not.toContainText('a dit non')
    expect(world.writesTo('/budget/proposals').map(({ path }) => path)).toEqual([expect.stringMatching(/answers$/), expect.stringMatching(/acknowledgements$/)])

    await openSettings(page)
    await expect(proposalNote(page)).toHaveText(exactly('Léa a dit non pour la charge « Électricité » à 65 €.'))
    await expect(setting(page, 'Charges à deux')).toContainText(spaced('5 charges, 1 063 € par mois'))
    // Le doigt sur le résumé, pas sur le titre : toute la ligne ouvre ses charges.
    const summary = setting(page, 'Charges à deux').getByText(spaced('5 charges, 1 063 € par mois'))
    await summary.scrollIntoViewIfNeeded()
    const box = await summary.boundingBox()
    if (box === null) throw new Error('résumé invisible')
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await expect(checkedPill(page, 'Électricité 60 €, à deux, cochée')).toBeVisible()
  })
})

test.describe('la part de Léa à confirmer', () => {
  test.use({ couple: { day: 30, leaAgreed: false, samPaid: true } })

  test('17. Léa voit sa part et « D’accord », sa ligne « À confirmer » sans rappel ; l’avance que Sam dit pour elle ne change rien avant sa confirmation', async ({
    page,
    lea,
    world,
  }) => {
    await lea.goto('/budget')
    await expect(said(lea)).toHaveText(exactly('Sam a posé le budget. Ta part : 372 € par mois. D’accord ?'))
    await expect(transfers(lea)).toHaveText([exactly('LTon virement de décembre372 €À confirmer'), exactly('SSam, décembre691 €Reçu le 29')])
    // « Voir le détail » : son revenu tel que Sam l'a dit, à corriger, puis le retour à sa part.
    await lea.getByRole('link', { name: 'Voir le détail' }).click()
    await expect(lea).toHaveURL(/\/budget\/reglages$/)
    await expect(setting(lea, 'Revenus').getByRole('button', { name: 'Revenus' })).toBeVisible()
    await lea.goBack()
    await expect(said(lea)).toHaveText(exactly('Sam a posé le budget. Ta part : 372 € par mois. D’accord ?'))
    // Sam a versé le sien ; celui de Léa n'attend rien d'elle tant qu'elle n'a pas dit « D'accord » : il ne peut pas le lui rappeler.
    await page.goto('/budget')
    await expect(transfers(page)).toHaveText([exactly('STon virement de décembre691 €Reçu le 29'), exactly('LLéa, décembre372 €À confirmer')])
    await expect(page.getByRole('button', { name: 'Lui rappeler' })).toHaveCount(0)

    await lea.getByRole('button', { name: 'D’accord' }).click()
    await expect(transfers(lea).first()).toHaveText(exactly('LTon virement de décembre372 €À verser'))
    expect(world.writesTo('/budget/acceptances')).toEqual([{ method: 'POST', path: '/budget/acceptances', body: { plan_version: 1 } }])
    await page.reload()
    await expect(page.getByRole('button', { name: 'Lui rappeler' })).toBeVisible()

    world.samSaysLeaPaidGroceries(4_500)
    await lea.reload()
    await expect(said(lea)).toContainText(spaced('Sam dit que tu as payé : Courses, 45 €. C’est ça ?'))
    await expect(lea.locator('.bulle').getByRole('button')).toHaveText(['Oui, c’est ça', 'Non'])
    await expect(transfers(lea).first()).toHaveText(exactly('LTon virement de décembre372 €À verser'))
    await page.reload()
    await expect(transfers(page).last()).toHaveText(exactly('LLéa, décembre372 €À verser'))

    await lea.getByRole('button', { name: 'Oui, c’est ça' }).click()
    await expect(said(lea)).toHaveText(exactly('C’est compté. Merci.'))
    await expect(transfers(lea).first()).toHaveText(exactly('LTon virement de décembre327 €À verser'))
    await expect(lea.getByText(spaced('Tu as avancé 45 €. Décembre : 327 € à verser.'))).toBeVisible()
    expect(world.writesTo('/budget/advances')).toEqual([{ method: 'POST', path: expect.stringMatching(/confirmations$/), body: {} }])
  })
})

test('sur un iPhone 14 (390×664), la charge ouverte dans les réglages garde son champ focalisé au-dessus de la barre « Parle-moi »', async ({ page }, info) => {
  test.skip(info.project.name === 'pc', 'un petit téléphone')
  await page.setViewportSize({ width: 390, height: 664 })
  await openSettings(page)
  await setting(page, 'Charges à deux').getByRole('button', { name: 'Charges à deux' }).click()
  await checkedPill(page, 'Internet 30 €, à deux, cochée').click()
  const field = page.getByRole('textbox', { name: 'Combien ?' })
  await expect(field).toBeFocused()
  // Dans un foyer aux nombreuses charges, le champ s'ouvre au bas de l'écran, sous la barre fixe (capture du second passage) : il y
  // est mis, puis focalisé comme l'écran le fait à l'ouverture.
  await field.evaluate((element) => {
    element.blur()
    window.scrollBy(0, element.getBoundingClientRect().bottom - (window.innerHeight - 10))
  })
  await field.focus()
  await expect(field).toBeInViewport({ ratio: 1 })
  const bar = await page.getByRole('button', { name: 'Parle-moi, ou écris' }).locator('..').boundingBox()
  const box = await field.boundingBox()
  expect(box!.y + box!.height, 'le bas du champ « Combien ? », au-dessus du haut de la barre').toBeLessThanOrEqual(bar!.y)
})
