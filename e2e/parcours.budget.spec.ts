import type { Locator, Page } from '@playwright/test'
import { expectLegendInsideItsBlock } from './aides/legende.ts'
import { bubble, capture, expect, spaced, test } from './parcours/budget-journey.ts'
import { CONDO_SENTENCE, type SeedCharge } from './parcours/budget-world.ts'
import { closePopote, tellPopote } from './parcours/today-journey.ts'

/*
 * Les scénarios de la mise en place et de la banque (spec du monde Budget, § 19, critères 1 à 8, 24 et 27), sur l'API simulée de
 * `budget-world.ts`. Au critère 3, la pastille dit ce que la charge pèse par mois (« 80 € »), comme le compteur « À deux, par
 * mois » et ce que dit Popote ; sa période d'origine (« 240 € par trimestre ») est au récapitulatif. Du critère 27, ce fichier tient le
 * branchement du compte perso ; ses opérations vues par Léa, en lecture seule avec l'avatar de Sam, sont au critère 39
 * (`parcours.budget-mois.spec.ts`), et tous les autres scénarios marchent sans compte perso. Ce que seule l'API prouve (elle ne
 * propose aucun compte perso pour le joint, ni un oubli déjà posé ; le jeton ne sert qu'une fois ; une charge dite deux fois au même
 * moment n'en fait qu'une) est vérifié dans popote-api : ici, l'écran montre ce qu'elle rend, et n'écrit rien d'autre.
 */

/**
 * Une pastille cochée, par son nom : « Électricité 60 €, à deux, cochée ». Chromium compte le texte réservé aux lecteurs d'écran
 * (hors du flux) comme un bloc, et le précède d'une espace : « 60 € , à deux ».
 */
const checkedPill = (page: Page, name: string) =>
  page.getByRole('button', {
    name: new RegExp(`^${spaced(name).source.replace(', ', '\\s?, ')}$`),
  })

/** Les boutons radio sont cachés sous leur étiquette : c'est elle qu'on touche. */
const choose = (page: Page, name: string) =>
  page
    .locator('label')
    .filter({ has: page.getByRole('radio', { name, exact: true }) })
    .click()

const counter = (page: Page, name: string) => page.getByRole('region', { name: 'Les compteurs' }).getByText(name).locator('..')
const card = (page: Page, heading: string) => page.getByRole('region', { name: heading, exact: true })

async function sayCharge(page: Page, pill: string, amount: string, whose: string) {
  await page.getByRole('button', { name: pill, exact: true }).click()
  await page.getByRole('textbox', { name: 'Combien ?' }).fill(amount)
  await page.getByRole('button', { name: whose, exact: true }).click()
}

/** Les thèmes passés sans rien y dire, jusqu'à la carte des oublis. */
async function passThemes(page: Page, ...headings: string[]) {
  for (const heading of headings) {
    await card(page, heading)
      .getByRole('button', { name: /^(Rien ici|C’est tout|Rien d’autre)$/ })
      .click()
  }
  await expect(page.getByRole('heading', { name: 'On oublie souvent' })).toBeVisible()
}

/** L'initiale de chaque personne d'une pastille cochée : le dessin, que le nom de la pastille dit déjà. */
const initials = (pill: Locator) => pill.locator('.avatar')

const charge = (
  code: string,
  label: string,
  theme: number,
  cents: number,
  whose: SeedCharge['whose'] = 'shared',
  period: SeedCharge['period'] = 'month',
): SeedCharge => ({ code, label, theme, period, cents, whose })

/** 1 064 € par mois à deux : 532 € chacun moitié-moitié, 691,60 € et 372,40 € selon les revenus (2 600 € et 1 400 €). */
const HOUSEHOLD_CHARGES = [
  charge('rent', 'Loyer', 1, 85_000),
  charge('electricity', 'Électricité', 1, 6_000),
  charge('internet', 'Internet', 1, 3_000),
  charge('home_insurance', 'Assurance habitation', 1, 2_400),
  charge('groceries', 'Courses', 4, 10_000),
]

test.describe('la mise en place', () => {
  test('1. un budget pas posé ouvre la mise en place aux revenus ; les deux revenus dits, le Logement s’affiche', async ({ page, world }) => {
    await page.goto('/budget')
    await expect(page).toHaveURL(/\/budget\/poser$/)
    await expect(page.getByRole('list', { name: 'Les étapes' }).getByRole('listitem').and(page.locator('[aria-current="step"]'))).toHaveText(/^Revenus/)
    await expect(bubble(page)).toHaveText('On pose le budget ? Dis-moi vos revenus nets, à tous les deux.')
    await capture(page, '01-pose-depart')

    await page.getByRole('textbox', { name: 'Sam gagne' }).fill('2600')
    await page.getByRole('textbox', { name: 'Sam gagne' }).press('Enter')
    await page.getByRole('textbox', { name: 'Léa gagne' }).fill('1400')
    await page.getByRole('textbox', { name: 'Léa gagne' }).press('Enter')

    await expect(page.getByRole('heading', { name: 'Logement' })).toBeVisible()
    await expect(bubble(page)).toHaveText('Noté ! Les charges, maintenant : un thème à la fois.')
    expect(world.writesTo('/budget/seats').map(({ body }) => body.amount)).toEqual([
      { amount_cents: 260_000, currency: 'EUR' },
      { amount_cents: 140_000, currency: 'EUR' },
    ])
    expect(world.writesTo('/budget/plan').map(({ body }) => body)).toEqual([{ step: 'charges', theme: 1 }])
    await capture(page, '02-pose-revenus')
  })

  test('à deux navigateurs, chacun son revenu en même temps : les deux sont notés, aucune saisie perdue', async ({ page, lea, world, problemes }) => {
    await page.goto('/budget/poser')
    await lea.goto('/budget/poser')
    await expect(page.getByRole('textbox', { name: 'Sam gagne' })).toBeVisible()
    await lea.getByRole('textbox', { name: 'Léa gagne' }).fill('1800')
    await lea.getByRole('textbox', { name: 'Léa gagne' }).press('Tab')
    await expect.poll(() => world.writesTo('/budget/seats').length).toBe(1)

    // L'écran de Sam a lu le brouillon d'avant : son revenu est refusé une fois (`409 plan_perime`), puis repart sur la version rendue.
    await page.getByRole('textbox', { name: 'Sam gagne' }).fill('2100')
    await page.getByRole('textbox', { name: 'Sam gagne' }).press('Tab')

    await expect(page.getByRole('heading', { name: 'Logement' })).toBeVisible()
    await expect(bubble(page)).toHaveText('Noté ! Les charges, maintenant : un thème à la fois.')
    expect(world.writesTo('/budget/seats').map(({ body }) => (body.amount as { amount_cents: number }).amount_cents)).toEqual([180_000, 210_000, 210_000])
    expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 409/)])
  })

  test('chez Léa, qui n’a pas ouvert le brouillon, le revenu de Sam se lit sans s’écrire', async ({ lea, world }) => {
    await lea.goto('/budget/poser')
    const samIncome = lea.getByRole('textbox', { name: 'Sam gagne' })
    await expect(samIncome).toHaveAttribute('readonly')
    await expect(samIncome).toHaveAccessibleDescription('C’est à Sam de le dire.')
    await samIncome.click()
    await lea.keyboard.type('2600')
    await lea.keyboard.press('Enter')
    await expect(samIncome).toHaveValue('')

    await lea.getByRole('textbox', { name: 'Léa gagne' }).fill('1400')
    await lea.getByRole('textbox', { name: 'Léa gagne' }).press('Enter')
    await expect.poll(() => world.writesTo('/budget/seats').map(({ body }) => body.amount)).toEqual([{ amount_cents: 140_000, currency: 'EUR' }])
    await expect(lea.getByRole('textbox', { name: 'Léa gagne' })).toHaveValue(/^1\s400\s€$/)
  })

  test.describe('dites une à une', () => {
    test.use({ start: { step: 'charges', theme: 1 } })

    test('l’écran rogne son décor sans défiler : montrer ce qui est en bas ne cache jamais son haut', async ({ page }) => {
      await page.goto('/budget/poser')
      const back = page.getByRole('link', { name: 'Retour à l’accueil' })
      await expect(back).toBeVisible()
      // Le navigateur montre ce qui prend le focus ou ce qu'on touche en faisant défiler tout ce qui le contient, au-delà du document s'il le faut.
      await page.getByRole('region', { name: 'Les compteurs' }).evaluate((counters) => counters.scrollIntoView({ block: 'start' }))
      await page.evaluate(() => window.scrollTo(0, 0))
      expect((await back.boundingBox())?.y).toBeGreaterThanOrEqual(0)
    })

    test('2. une charge n’est cochée qu’une fois dit à qui elle est ; à Léa, elle ne compte ni à deux ni à toi', async ({ page, world }) => {
      await page.goto('/budget/poser')
      await page.getByRole('button', { name: 'Électricité', exact: true }).click()
      await page.getByRole('textbox', { name: 'Combien ?' }).fill('60')
      await capture(page, '03-pose-logement-touche')
      await page.getByRole('textbox', { name: 'Combien ?' }).press('Enter')
      await expect(page.getByRole('alert')).toHaveText('C’est à deux, à toi, ou à Léa ?')
      expect(world.writesTo('/budget/charges')).toEqual([])
      await expect(page.getByRole('button', { name: /cochée$/ })).toHaveCount(0)

      await page.getByRole('button', { name: 'À deux', exact: true }).click()
      const electricity = checkedPill(page, 'Électricité 60 €, à deux, cochée')
      await expect(electricity).toBeVisible()
      await expect(initials(electricity)).toHaveText(['S', 'L'])
      await expect(counter(page, 'À deux, par mois')).toContainText(spaced('60 €'))
      await expect(counter(page, 'À toi, par mois')).toContainText(spaced('0 €'))
      await capture(page, '04-pose-logement')

      await card(page, 'Logement').getByRole('button', { name: 'C’est tout' }).click()
      await sayCharge(page, 'Prêt personnel', '300', 'À Léa')
      const loan = checkedPill(page, 'Prêt personnel 300 €, à Léa, cochée')
      await expect(loan).toBeVisible()
      await expect(initials(loan)).toHaveText(['L'])
      await expect(counter(page, 'À deux, par mois')).toContainText(spaced('60 €'))
      await expect(counter(page, 'À toi, par mois')).toContainText(spaced('0 €'))

      await passThemes(page, 'Crédits', 'Voiture et transports', 'Manger', 'Abonnements', 'Santé et loisirs', 'Enfants et animaux')
      await page.getByRole('button', { name: 'Rien de tout ça' }).click()
      const people = page.getByRole('list', { name: 'Les charges de chacun' }).getByRole('listitem')
      await expect(people).toHaveCount(1)
      await expect(people).toContainText('À Léa')
      await expect(people).toContainText('1 charge')
      await expect(people).toContainText(spaced('300 €'))
    })

    test('3. « copro 240 par trimestre : à deux », dit à Popote, coche Copropriété à « Tout valider » et compte 80 € par mois', async ({
      page,
      world,
      isMobile,
    }) => {
      await page.goto('/budget/poser')
      await expect(card(page, 'Logement')).toBeVisible()
      const popote = await tellPopote(page, isMobile, CONDO_SENTENCE)
      await expect(popote).toContainText('La copro : je compte 80\u00a0€ par mois.')
      await expect(popote.getByRole('listitem').filter({ hasText: 'Copropriété' })).toHaveText(
        spaced('Copropriété, 240 € par trimestre, la prochaine en janvier, à deux'),
      )
      await expect(page.getByRole('button', { name: /^Copropriété .*cochée$/ })).toHaveCount(0)

      await popote.getByRole('button', { name: 'Tout valider', exact: true }).click()
      await expect(popote.getByRole('button', { name: 'Tout valider', exact: true })).toBeDisabled()
      await closePopote(page, isMobile)
      const condo = checkedPill(page, 'Copropriété 80 €, à deux, cochée')
      await expect(condo).toBeVisible()
      await expect(initials(condo)).toHaveText(['S', 'L'])
      await expect(counter(page, 'À deux, par mois')).toContainText(spaced('80 €'))
      // Posée par la validation du bloc, la charge ne repasse pas par l'écran.
      expect(world.writesTo('/budget/charges')).toEqual([])
      expect(
        world
          .writesTo('/threads')
          .filter(({ path }) => path.endsWith('/validations'))
          .map(({ body }) => body),
      ).toEqual([{ action: 'valider', version: 1 }])
    })

    test('4. un crédit dit au Logement se retrouve dans Crédits, déjà coché, en pointillés, sans compter deux fois', async ({ page, world }) => {
      await page.goto('/budget/poser')
      await page.getByRole('button', { name: 'Loyer ou crédit', exact: true }).click()
      await choose(page, 'Crédit')
      await page.getByRole('textbox', { name: 'Combien ?' }).fill('900')
      await page.getByRole('button', { name: 'À deux', exact: true }).click()
      await expect(checkedPill(page, 'Crédit du logement 900 €, à deux, cochée')).toBeVisible()
      expect(world.writesTo('/budget/charges').map(({ body }) => ({ code: body.code, theme: body.theme }))).toEqual([{ code: 'home_loan', theme: 1 }])

      await card(page, 'Logement').getByRole('button', { name: 'C’est tout' }).click()
      const elsewhere = checkedPill(page, 'Crédit du logement 900 €, à deux, déjà dite dans Logement')
      await expect(elsewhere).toBeVisible()
      await expect(elsewhere).toHaveCSS('border-top-style', 'dashed')
      await expect(card(page, 'Crédits').getByRole('button', { name: 'Rien d’autre' })).toBeVisible()
      await expect(bubble(page)).toHaveText('Les crédits. Celui du logement, je l’ai déjà.')
      await expect(counter(page, 'À deux, par mois')).toContainText(spaced('900 €'))
      await expect(counter(page, 'À toi, par mois')).toContainText(spaced('0 €'))
      await capture(page, '05-pose-credits')
    })
  })

  test.describe('dite par les deux à la fois', () => {
    test.use({ start: { step: 'charges', theme: 1 } })

    test('24. « Internet, 30 €, à deux » dit par Sam puis par Léa n’en fait qu’une, et l’écran périmé de Léa se recharge avant qu’elle avance', async ({
      page,
      lea,
      world,
    }) => {
      await page.goto('/budget/poser')
      await lea.goto('/budget/poser')
      await expect(card(lea, 'Logement')).toBeVisible()

      await sayCharge(page, 'Électricité', '60', 'À deux')
      await expect(checkedPill(page, 'Électricité 60 €, à deux, cochée')).toBeVisible()
      await sayCharge(page, 'Internet', '30', 'À deux')
      await expect(checkedPill(page, 'Internet 30 €, à deux, cochée')).toBeVisible()
      await expect(lea.getByRole('button', { name: /cochée$/ })).toHaveCount(0)

      await sayCharge(lea, 'Internet', '30', 'À deux')
      await expect(lea.getByRole('button', { name: /cochée$/ })).toHaveCount(2)
      await expect(checkedPill(lea, 'Internet 30 €, à deux, cochée')).toBeVisible()
      await expect(checkedPill(lea, 'Électricité 60 €, à deux, cochée')).toBeVisible()
      await expect(counter(lea, 'À deux, par mois')).toContainText(spaced('90 €'))
      expect(world.writesTo('/budget/charges').map(({ body }) => body.code)).toEqual(['electricity', 'internet', 'internet'])

      // Relu, le brouillon de Léa porte la version de l'API : son pas suivant n'est pas refusé comme périmé.
      await card(lea, 'Logement').getByRole('button', { name: 'C’est tout' }).click()
      await expect(lea.getByRole('heading', { name: 'Crédits' })).toBeVisible()
      expect(world.writesTo('/budget/plan').map(({ body }) => body)).toEqual([{ step: 'charges', theme: 2 }])
    })
  })

  test.describe('au dernier thème', () => {
    test.use({
      start: {
        step: 'charges',
        theme: 7,
        charges: [charge('property_tax', 'Taxe foncière', 1, 120_000, 'shared', 'year')],
      },
    })

    test('5. « Rien ici » sur Enfants et animaux ouvre les oublis, sans une charge déjà posée', async ({ page, world }) => {
      await page.goto('/budget/poser')
      await expect(bubble(page)).toHaveText('Enfants, animaux ? Rien chez vous : passe.')
      await capture(page, '07-pose-rien-ici')
      await card(page, 'Enfants et animaux').getByRole('button', { name: 'Rien ici' }).click()

      const forgotten = card(page, 'On oublie souvent')
      await expect(forgotten.getByRole('button', { name: 'Assurance auto', exact: true })).toBeVisible()
      await expect(forgotten.getByRole('button', { name: 'Cadeaux', exact: true })).toBeVisible()
      await expect(forgotten.getByRole('button', { name: /Taxe foncière/ })).toHaveCount(0)
      expect(world.writesTo('/budget/plan').map(({ body }) => body)).toEqual([{ step: 'charges', theme: null }])
      await capture(page, '09-oublis')

      // Un oubli par an, à soi : la pastille et Popote disent ce qu'il pèse par mois, au centime supérieur (301 € par an, 25,09 €).
      await forgotten.getByRole('button', { name: 'Cadeaux', exact: true }).click()
      await forgotten.getByRole('textbox', { name: 'Combien ?' }).fill('301')
      await choose(page, 'déc.')
      await forgotten.getByRole('button', { name: 'À moi', exact: true }).click()
      await expect(checkedPill(page, 'Cadeaux 25,09 €, à toi, cochée')).toBeVisible()
      await expect(bubble(page)).toHaveText(spaced('25,09 € par mois à prévoir. Autre chose ?'))
    })
  })

  test.describe('reprise', () => {
    test.use({
      start: {
        step: 'charges',
        theme: 4,
        charges: [charge('electricity', 'Électricité', 1, 6_000)],
      },
    })

    test('6. fermer l’appli ne pose rien et la rouvre au même thème ; « C’est tout bon » puis « C’est bon » posent le budget', async ({ page, world }) => {
      await page.goto('/budget/poser')
      await sayCharge(page, 'Courses', '400', 'À deux')
      await expect(checkedPill(page, 'Courses 400 €, à deux, cochée')).toBeVisible()

      await page.goto('about:blank')
      await page.goto('/budget')
      await expect(page).toHaveURL(/\/budget\/poser$/)
      await expect(page.getByRole('heading', { name: 'Manger' })).toBeVisible()
      await expect(checkedPill(page, 'Courses 400 €, à deux, cochée')).toBeVisible()
      expect(world.writesTo('/budget/plan-validations')).toEqual([])
      expect(world.state).toBe('drafting')

      await passThemes(page, 'Manger', 'Abonnements', 'Santé et loisirs', 'Enfants et animaux')
      await page.getByRole('button', { name: 'Rien de tout ça' }).click()
      await expect(bubble(page)).toHaveText('Voilà votre budget. Tout est juste ?')
      await capture(page, '11-oublis-recap')
      await page.getByRole('button', { name: 'C’est tout bon' }).click()
      await expect(bubble(page)).toHaveText(spaced('460 € par mois. Reste à voir qui verse quoi.'))
      await capture(page, '12-oublis-valide')

      await expect(page.getByRole('radio', { name: 'Selon les revenus' })).toBeChecked()
      await expect(page.getByRole('list', { name: 'Les parts' })).toContainText(spaced('299 €'))
      expect(world.state).toBe('drafting')
      await page.getByRole('button', { name: 'C’est bon' }).click()
      await expect(bubble(page)).toHaveText(spaced('C’est réglé ! Chaque mois : toi 299 €, Léa 161 €.'))
      expect(world.state).toBe('posed')
      expect(world.writesTo('/budget/share').map(({ body }) => body)).toEqual([{ rule: 'income' }])
      await capture(page, '15-partage-regle')
    })
  })

  test.describe('le partage', () => {
    test.use({ start: { step: 'share', charges: HOUSEHOLD_CHARGES } })

    test('7. passer à « Moitié-moitié » montre les parts rendues par l’API, 532 € chacun, et l’effort de chacun change', async ({ page, world }) => {
      await page.goto('/budget/poser')
      const parts = page.getByRole('list', { name: 'Les parts' }).getByRole('listitem')
      await expect(parts).toHaveText([spaced('Sam verse 691,60 € 27 % de son salaire'), spaced('Léa verse 372,40 € 27 % de son salaire')])
      await expect(bubble(page)).toHaveText('Qui verse combien ? Je propose selon vos revenus.')
      await capture(page, '13-partage')

      await choose(page, 'Moitié-moitié')
      await expect(parts).toHaveText([spaced('Sam verse 532 € 20 % de son salaire'), spaced('Léa verse 532 € 38 % de son salaire')])
      await expect(bubble(page)).toHaveText(spaced('532 € chacun. Léa y laisserait 38 % de son salaire, toi 20 %.'))
      await expect(page.getByText(spaced('= 1 064 € par mois sur le compte joint, pour vos 5 charges.'))).toBeVisible()
      expect(world.writesTo('/budget/share')).toEqual([])
      await capture(page, '14-partage-moitie')
    })
  })
})

/** Le départ du parcours de la banque (§ 11.1), pour le compte joint ou un compte perso (§ 11.6) : sa question, et sa promesse des données lues. */
const BANK_STARTS = {
  joint: {
    path: '/budget/banque',
    question: 'Le compte joint. Il est dans quelle banque ?',
    data: 'Date, montant, libellé, et le solde du compte. Rien d’autre.',
  },
  personal: { path: '/budget/banque/perso', question: 'Ton compte perso. Il est dans quelle banque ?', data: 'Date, montant, libellé. Rien d’autre.' },
} as const

/**
 * De l'écran de la banque jusqu'à la banque d'essai : l'adresse de retour qu'elle propose, selon que Sam accepte ou refuse. Seul le
 * compte joint a ses captures de référence.
 */
async function goToBank(page: Page, answer: 'J’accepte' | 'Je refuse', use: keyof typeof BANK_STARTS = 'joint') {
  const { path, question, data } = BANK_STARTS[use]
  await page.goto(path)
  await expect(bubble(page)).toHaveText(question)
  if (use === 'joint') await capture(page, '16-banque')
  await page.getByRole('button', { name: 'Banque d’essai' }).click()
  await expect(page.getByRole('listitem').filter({ hasText: 'Date, montant, libellé' })).toHaveText(data)
  if (use === 'joint') await capture(page, '18-avant')
  await page.getByRole('button', { name: 'Aller chez ma banque' }).click()
  const link = page.getByRole('link', { name: answer })
  const back = await link.getAttribute('href')
  if (back === null) throw new Error('la banque d’essai n’a pas d’adresse de retour')
  await link.click()
  return back
}

test.describe('brancher le compte joint', () => {
  test.use({ start: { step: 'posed', charges: HOUSEHOLD_CHARGES } })

  test('8. revenu avec son accord, Sam choisit le compte joint, rien n’est coché d’avance, et la première lecture s’affiche', async ({
    page,
    world,
    problemes,
  }) => {
    const back = await goToBank(page, 'J’accepte')
    await expect(page).toHaveURL(/\/budget\/banque\/retour\?issue=received&usage=joint&geste=new&banque=Banque\+d%E2%80%99essai$/)
    await expect(page.getByRole('radio')).toHaveCount(2)
    await expect(page.getByRole('radio', { name: 'Finit par 4821' })).not.toBeChecked()
    await expect(page.getByRole('radio', { name: 'Finit par 0937' })).not.toBeChecked()
    const connect = page.getByRole('button', { name: 'Brancher le compte joint' })
    await expect(connect).toHaveAttribute('aria-disabled', 'true')
    // Le bouton en pause se touche, mais n'ouvre rien : Playwright attend d'ordinaire qu'il cesse d'être en pause.
    await connect.click({ force: true })
    await expect(page.getByText('Léa verra toutes les opérations de ce compte.')).toBeHidden()
    await capture(page, '20-comptes')

    await page.getByRole('radio', { name: 'Finit par 4821' }).check()
    await connect.click()
    await expect(page.getByText('Léa verra toutes les opérations de ce compte.')).toBeVisible()
    await expectLegendInsideItsBlock(page.getByRole('group', { name: 'Léa verra toutes les opérations de ce compte. C’est bien votre compte joint ?' }))
    await page.getByRole('button', { name: 'Oui, c’est lui' }).click()
    await expect(page.getByText('37 opérations lues', { exact: true })).toBeVisible()
    await expect(bubble(page)).toHaveText('37 opérations. Je les range ce soir, et tu valides.')
    await capture(page, '21-branche')
    expect(
      world.bankConnections().map(({ state, accounts: chosen }) => ({
        state,
        accounts: chosen.map(({ last4 }) => last4),
      })),
    ).toEqual([{ state: 'connected', accounts: ['4821'] }])

    // L'adresse de retour rejouée (l'historique, un lien gardé) : le jeton a déjà servi, rien de plus n'est branché.
    await page.goto(back)
    await expect(page).toHaveURL(/\/budget\/banque\/retour\?issue=lost$/)
    await expect(bubble(page)).toHaveText('Le délai est dépassé. Rien n’est branché.')
    expect(world.bankConnections()).toHaveLength(1)
    expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 404/)])
  })

  test('8. revenu après un refus, rien n’est branché', async ({ page, world }) => {
    await goToBank(page, 'Je refuse')
    await expect(page).toHaveURL(/\/budget\/banque\/retour\?issue=refused&usage=joint&geste=new&banque=Banque\+d%E2%80%99essai$/)
    await expect(bubble(page)).toHaveText('Tu as dit non à ta banque. Rien n’est branché.')
    expect(world.bankConnections()).toEqual([])
    expect(world.writesTo('/budget/bank-connections')).toEqual([])
    expect(world.writesTo('/budget/bank-readings')).toEqual([])

    // « Réessayer » repart vers la même banque, sans redemander laquelle (§ 11.1).
    await page.getByRole('link', { name: 'Réessayer' }).click()
    await expect(page).toHaveURL(/\/budget\/banque\?banque=Banque\+d%E2%80%99essai$/)
    await expect(page.getByRole('listitem').filter({ hasText: 'Date, montant, libellé' })).toHaveText(BANK_STARTS.joint.data)
    await expect(page.getByRole('button', { name: 'Aller chez ma banque' })).toBeVisible()
  })
})

test.describe('brancher un compte perso', () => {
  test.use({ start: { step: 'posed', charges: HOUSEHOLD_CHARGES } })

  test('27. Sam suit le même parcours que le compte joint, rien n’est coché d’avance, la confirmation dit « Léa verra les opérations de ce compte. », puis la première lecture', async ({
    page,
    world,
  }) => {
    await goToBank(page, 'J’accepte', 'personal')
    await expect(page).toHaveURL(/\/budget\/banque\/retour\?issue=received&usage=personal&geste=new&banque=Banque\+d%E2%80%99essai$/)
    await expect(page.getByRole('checkbox')).toHaveCount(2)
    await expect(page.getByRole('checkbox', { name: 'Finit par 5310' })).not.toBeChecked()
    await expect(page.getByRole('checkbox', { name: 'Finit par 2264' })).not.toBeChecked()

    await page.getByRole('checkbox', { name: 'Finit par 5310' }).check()
    await page.getByRole('button', { name: 'Brancher ce compte perso' }).click()
    const confirmation = page.getByRole('group', { name: 'Léa verra les opérations de ce compte. C’est bien ton compte perso ?' })
    await expect(confirmation).toBeVisible()
    await expectLegendInsideItsBlock(confirmation)
    await page.getByRole('button', { name: 'Oui, c’est lui' }).click()
    await expect(page.getByText('37 opérations lues', { exact: true })).toBeVisible()
    expect(
      world.bankConnections().map(({ account_use, state, accounts: chosen }) => ({
        account_use,
        state,
        accounts: chosen.map(({ last4 }) => last4),
      })),
    ).toEqual([{ account_use: 'personal', state: 'connected', accounts: ['5310'] }])
  })
})
