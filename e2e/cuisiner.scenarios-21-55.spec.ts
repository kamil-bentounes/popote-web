import { connect, household, LEA, recipeId, retained, SAM, session, sessionId, titleOf } from './aides/cuisiner.ts'
import { dressingAndStoring } from './aides/dresser-et-ranger.ts'
import { bubbleSaying, containerWeights, dressingCard, secondPhone, storingOf, sum, toStore } from './aides/ecrans-cuisiner.ts'
import { expect, test } from './garde.ts'

// Les scénarios au clic du monde Cuisiner, critères 21 à 55 (spec § 20), joués contre les fausses API de `aides/`, aux réponses fixées.
// Les critères que l'API tient se rejouent ici avec ses réponses, sans les recalculer.

test.use({ serviceWorkers: 'block' })

test('36. un ingrédient sans quantité qui n’est pas un assaisonnement : les valeurs sont inconnues sur la fiche et au dressage', async ({
  page,
}) => {
  const unexpected: string[] = []
  const api = household([session(1, { state: 'to_store', recipes: [retained(3, 2)] })])
  const end = dressingAndStoring(api, sessionId(1), { dishes: [{ rank: 3, containers: 2, estimated: 800, valuesUnknown: true }] })
  await connect(page, SAM, [...api.handlers, ...end.handlers], unexpected)
  await page.goto(`/recettes/${recipeId(3)}`)
  await expect(page.getByRole('paragraph').filter({ hasText: 'Valeurs inconnues :' })).toHaveText(
    'Valeurs inconnues : 1 ingrédient sans quantité',
  )

  await page.goto(storingOf(sessionId(1)))
  const gratin = dressingCard(page, 3)
  await expect(gratin.getByText('Valeurs inconnues : parts égales.')).toBeVisible()
  await expect(gratin.getByRole('paragraph').first()).not.toContainText('selon vos objectifs')
  expect(await containerWeights(gratin)).toEqual([400, 400])
  expect(unexpected).toEqual([])
})

test('37. Sam pèse un plat à plus du double de l’estimation : Popote demande confirmation avant de changer les poids', async ({
  page,
  problemes,
}) => {
  const unexpected: string[] = []
  const api = toStore()
  const end = dressingAndStoring(api, sessionId(1))
  await connect(page, SAM, [...api.handlers, ...end.handlers], unexpected)
  await page.goto(storingOf(sessionId(1)))
  const lasagna = dressingCard(page, 1)
  await expect(lasagna.getByRole('paragraph').first()).toContainText('estimé')
  const estimated = await containerWeights(lasagna)

  await lasagna.getByRole('button', { name: 'Peser le plat' }).click()
  await lasagna.getByRole('textbox', { name: 'Le plat cuit, sans son récipient' }).fill('2500')
  await lasagna.getByRole('button', { name: 'C’est pesé' }).click()
  await expect(lasagna.getByText('sans le récipient ?')).toHaveText(/^2\s500\sg, sans le récipient \?$/)
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 422/)])
  expect(await containerWeights(lasagna)).toEqual(estimated)
  await expect(lasagna.getByRole('paragraph').first()).toContainText('estimé')

  await lasagna.getByRole('button', { name: 'Oui', exact: true }).click()
  await expect(bubbleSaying(page, 'Pesé !')).toBeVisible()
  await expect(lasagna.getByRole('paragraph').first()).toContainText('pesé')
  expect(sum(await containerWeights(lasagna))).toBe(2500)
  expect(unexpected).toEqual([])
})

test('38. Léa change le dressage pendant que Sam touche « Tout ranger » : rien n’est rangé, l’écran de Sam se met à jour', async ({
  page,
  browser,
  problemes,
}, info) => {
  const unexpected: string[] = []
  const api = toStore()
  const end = dressingAndStoring(api, sessionId(1))
  const lea = await secondPhone(browser, info)
  await connect(page, SAM, [...api.handlers, ...end.handlers], unexpected)
  await connect(lea.context, LEA, [...api.handlers, ...end.handlers], unexpected)
  await page.goto(storingOf(sessionId(1)))
  await lea.page.goto(storingOf(sessionId(1)))
  const curry = dressingCard(page, 2)
  await expect(curry.getByRole('paragraph').first()).toContainText('estimé')

  // « Tout ranger » est parti du téléphone de Sam, sur le dressage qu'il a lu, quand Léa pèse le curry.
  const release = end.holdNextStorage()
  await page.getByRole('button', { name: 'Tout ranger' }).click()
  await expect.poll(() => end.storages.length).toBe(1)
  const curryOnLea = dressingCard(lea.page, 2)
  await curryOnLea.getByRole('button', { name: 'Peser le plat' }).click()
  await curryOnLea.getByRole('textbox', { name: 'Le plat cuit, sans son récipient' }).fill('1000')
  await curryOnLea.getByRole('button', { name: 'C’est pesé' }).click()
  await expect(curryOnLea.getByRole('paragraph').first()).toContainText('pesé')
  release()

  await expect(bubbleSaying(page, 'Le dressage vient de changer.')).toHaveText('Le dressage vient de changer. Regarde, et range.')
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 409/)])
  await expect(curry.getByRole('paragraph').first()).toContainText('pesé')
  expect(sum(await containerWeights(curry))).toBe(1000)
  expect(end.stored()).toBeNull()
  expect(end.pantryWithdrawals()).toBe(0)
  await expect(page.getByRole('button', { name: 'Tout ranger' })).toBeVisible()
  expect(lea.problems).toEqual([])
  expect(unexpected).toEqual([])
  await lea.context.close()
})

test('48. des objectifs différents : le dressage montre les parts de chacun en grammes, sans objectif, repas visé ni pourcentage, et ne dit rien à voix haute', async ({
  page,
}) => {
  const unexpected: string[] = []
  const api = toStore()
  const end = dressingAndStoring(api, sessionId(1))
  await page.addInitScript(() => {
    const said: string[] = []
    Object.assign(window, { said })
    speechSynthesis.speak = (utterance) => void said.push(utterance.text)
  })
  await connect(page, SAM, [...api.handlers, ...end.handlers], unexpected)
  await page.goto(storingOf(sessionId(1)))
  const lasagna = dressingCard(page, 1)
  const shares = lasagna.getByRole('paragraph').first()
  await expect(shares).toContainText(/Sam : 3 × \d+\sg/)
  await expect(shares).toContainText(/Léa : \d+\sg/)
  const [sam, lea] = await containerWeights(lasagna).then((weights) => [weights[0]!, weights[5]!])
  expect(sam).toBeGreaterThan(lea)

  const screen = page.getByRole('main')
  await expect(screen).toContainText(titleOf(2))
  await expect(screen).not.toContainText(/%|kcal|repas visé/)
  expect(await page.evaluate(() => (window as unknown as { said: string[] }).said)).toEqual([])
  expect(unexpected).toEqual([])
})
