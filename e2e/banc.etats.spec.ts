import { test, expect } from './garde.ts'
import { ouvreLeBanc } from './banc.ts'

const ERREUR = '[data-section="Écran d’erreur"]'
const CHARGEMENT = '[data-section="Chargement"]'

test.beforeEach(async ({ page }) => {
  await ouvreLeBanc(page)
})

test('chaque écran d’erreur n’a qu’une alerte, la marmite inquiète, et rien du texte d’origine', async ({ page }) => {
  const cas = page.locator(`${ERREUR} .cas`)
  await expect(cas).toHaveCount(4)
  for (let rang = 0; rang < 4; rang++) {
    const un = cas.nth(rang)
    await expect(un.getByRole('alert')).toHaveCount(1)
    await expect(un.locator('.marmite')).toHaveAttribute('data-etat', 'inquiet')
    await expect(un.getByRole('button', { name: 'Réessayer' })).toBeVisible()
  }
  const texte = (await page.locator(ERREUR).innerText()).toLowerCase()
  for (const interdit of ['nullpointer', 'internal server', 'undefined', 'failed to fetch', 'service.java', 'exemple.test']) expect(texte).not.toContain(interdit)
  await expect(page.locator(`${ERREUR} .cas`).first().getByRole('alert')).toContainText('req_exemple_01')
})

test('le squelette pulse 5 fois puis se pose à pleine opacité ; en mouvement réduit il ne bouge pas', async ({ page }) => {
  const animation = await page.locator(`${CHARGEMENT} .squelette`).first().evaluate((noeud) => {
    const a = noeud.getAnimations().find((x) => x instanceof CSSAnimation && x.animationName === 'pulse-squelette')
    const timing = a?.effect?.getComputedTiming()
    return { trouvee: a !== undefined, iterations: timing?.iterations, duree: timing?.duration, sens: timing?.direction }
  })
  expect(animation).toEqual({ trouvee: true, iterations: 5, duree: 900, sens: 'alternate' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const nom = await page.locator(`${CHARGEMENT} .squelette`).first().evaluate((noeud) => getComputedStyle(noeud).animationName)
  expect(nom).toBe('none')
})

test('la région du chargement dit « Un instant… », et les squelettes sont cachés des lecteurs d’écran', async ({ page }) => {
  await expect(page.locator(`${CHARGEMENT} [role="status"], ${CHARGEMENT} output`)).toHaveText('Un instant…')
  const caches = await page.locator(`${CHARGEMENT} .squelette`).evaluateAll((noeuds) => noeuds.every((n) => n.getAttribute('aria-hidden') === 'true'))
  expect(caches).toBe(true)
})
