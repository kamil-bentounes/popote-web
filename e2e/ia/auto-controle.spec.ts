import { FAKE_SCRIPT } from './routeur-factice.ts'
import { expect, test } from './fixtures.ts'
import { dinnerTonight, DINNER_QUESTION, mealRecap, navigation, NAVIGATION_SENTENCE } from './scenarios.ts'

/*
 * L'auto-contrôle de la passe (I14b) : une base qui ne confirme pas l'écran fait échouer le scénario. Il se joue contre le routeur
 * factice seulement, la passe sur l'essai ne le lit pas (`playwright.ia.config.ts`).
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Le plan joue Popote dans Chromium (§ 5.1).')

test.describe('le fil gardé n’est pas ce que Popote a dit', () => {
  test.use({ fakeApi: { ...FAKE_SCRIPT, disagrees: true } })

  test('le scénario 1 échoue sur le fil relu', async ({ page, server, email }, info) => {
    await expect(dinnerTonight({ page, server, email, target: 'factice' }, info)).rejects.toThrow('le fil relu garde ce que Popote a dit')
  })
})

test.describe('Popote écrit un chiffre que la base ne connaît pas', () => {
  test.use({ fakeApi: { ...FAKE_SCRIPT, replies: { ...FAKE_SCRIPT.replies, [DINNER_QUESTION]: [{ t: 'txt', v: 'Ce soir, des lasagnes : 3 200 kcal.' }] } } })

  test('le scénario 1 échoue sur les chiffres', async ({ page, server, email }, info) => {
    await expect(dinnerTonight({ page, server, email, target: 'factice' }, info)).rejects.toThrow('aucun chiffre hors données')
  })
})

test.describe('« Tout valider » valide le récapitulatif sans rien noter', () => {
  test.use({ fakeApi: { ...FAKE_SCRIPT, forgets: true } })

  test('le scénario 3 échoue sur la journée relue', async ({ page, server, email }, info) => {
    await expect(mealRecap({ page, server, email, target: 'factice' }, info)).rejects.toThrow('la journée relue monte du total, une fois')
  })
})

test.describe('Popote propose un autre écran que celui demandé', () => {
  test.use({ fakeApi: { ...FAKE_SCRIPT, actions: { [NAVIGATION_SENTENCE]: { type: 'go', screen: '/semaine', title: 'Semaine', params: {} } } } })

  test('le scénario 2 échoue sur l’écran proposé', async ({ page, server, email }, info) => {
    await expect(navigation({ page, server, email, target: 'factice' }, info)).rejects.toThrow('Popote propose l’écran attendu')
  })
})
