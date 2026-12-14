import { FAKE_SCRIPT } from './routeur-factice.ts'
import { expect, test } from './fixtures.ts'
import { dinnerTonight, DINNER_QUESTION } from './scenarios.ts'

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
