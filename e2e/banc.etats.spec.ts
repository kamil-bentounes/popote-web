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

const LIMITE = '[data-section="Trop de demandes"]'

test('chaque écran « trop de demandes » a la marmite qui dort et une seule région annoncée ; « Réessayer » ne patiente que tant qu’il y a une attente', async ({ page }) => {
  const cas = page.locator(`${LIMITE} .cas`)
  await expect(cas).toHaveCount(5)
  for (let rang = 0; rang < 5; rang++) {
    const un = cas.nth(rang)
    await expect(un.locator('.marmite')).toHaveAttribute('data-etat', 'sommeil')
    await expect(un.getByRole('status')).toHaveCount(1)
    await expect(un.getByRole('alert')).toHaveCount(0)
    const bouton = un.getByRole('button', { name: 'Réessayer' })
    // Le dernier cas est à zéro : le bouton agit ; les autres patientent, sans quitter l'ordre du clavier.
    if (rang < 4) await expect(bouton).toHaveAttribute('aria-disabled', 'true')
    else await expect(bouton).not.toHaveAttribute('aria-disabled')
  }
  await expect(cas.nth(0).getByRole('status')).toHaveText('Trop de demandes. Réessaie dans 30 secondes.')
  await expect(cas.nth(3)).toContainText('Réessaie dans 24 heures.')
  await expect(cas.nth(4).getByRole('status')).toHaveText('Tu peux réessayer.')
})

test('« Réessayer » en attente reçoit le focus au clavier (aria-disabled ne le retire pas de l’ordre de tabulation)', async ({ page }) => {
  const bouton = page.locator(`${LIMITE} .cas`).first().getByRole('button', { name: 'Réessayer' })
  await bouton.focus()
  await expect(bouton).toBeFocused()
})

test('le bandeau du réseau, ailleurs et en cuisine, et la session expirée n’ont chacun qu’une région annoncée, avec leur phrase', async ({
  page,
}) => {
  const reseau = page.locator('[data-section="Perte de réseau"] .cas')
  await expect(reseau).toHaveCount(2)
  await expect(reseau.first().getByRole('status')).toHaveCount(1)
  await expect(reseau.first().getByRole('status')).toHaveText('Tu n’as plus de réseau. Popote reprend toute seule quand il revient.')
  await expect(reseau.last().getByRole('status')).toHaveCount(1)
  await expect(reseau.last().getByRole('status')).toHaveText(
    'Pas de réseau. Je continue ici ; garde l’écran allumé. Écran verrouillé, aucune alarme ne sonne sans réseau.',
  )
  const session = page.locator('[data-section="Session expirée"] .cas')
  const phrases = ['Ta session a expiré. Reconnecte-toi pour continuer.', 'Cet appareil a été déconnecté. Reconnecte-toi pour continuer.', 'Ce compte a été supprimé.']
  await expect(session).toHaveCount(phrases.length)
  for (const [rang, phrase] of phrases.entries()) {
    const cas = session.nth(rang)
    await expect(cas.getByRole('status')).toHaveCount(1)
    await expect(cas.getByRole('status')).toHaveText(phrase)
    await expect(cas.locator('.marmite')).toHaveAttribute('data-etat', 'inquiet')
    await expect(cas.getByRole('alert')).toHaveCount(0)
  }
})
