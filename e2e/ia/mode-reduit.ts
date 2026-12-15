import type { TestInfo } from '@playwright/test'
import { capture, expect } from '../garde.ts'
import type { Owner } from './proprietaire.ts'
import { ask, DINNER_QUESTION, expectStoredOnce, openPopote, signIn, type Run } from './scenarios.ts'

/**
 * 11. Le propriétaire coupe le palier payant : Popote répond en mode réduit, et l'avis en tête de sa réponse dit le modèle qui répond,
 * ce qu'il lui reste et jusqu'à quand (`popote-api`, `ia/mode_reduit.py`). Puis il coupe l'assistant : « Je me repose », on ne peut plus
 * lui écrire, et le reste de l'appli marche. Popote est remise à son plein niveau, même si la preuve échoue.
 */
export async function reducedThenResting(run: Run, owner: Owner, info: TestInfo) {
  const { page, server } = run
  await signIn(run)
  try {
    await owner.switchAssistant('reduced')
    const before = await server.thread()
    const turn = await ask(page, DINNER_QUESTION)
    const { mode, reduced_reason, served_by, remaining_today, back_at } = turn.reply
    expect(mode, 'Popote répond en mode réduit').toBe('reduced')
    expect(reduced_reason, 'parce que le propriétaire a coupé le palier').toBe('off')
    if (served_by === null || served_by === '') throw new Error('la réponse en mode réduit ne dit pas quel modèle répond')
    expect(turn.said.startsWith(`Je suis en mode réduit. Je réponds avec un autre modèle (${served_by})`), `l’avis vient en tête de la réponse : ${turn.said}`).toBe(true)
    if (remaining_today !== null) {
      expect(turn.said, 'l’avis dit ce qu’il reste').toContain(remaining_today === 0 ? 'il ne me reste plus de réponse' : `il me reste ${remaining_today} réponse`)
    }
    if (back_at !== null) expect(turn.said, 'l’avis dit l’heure du retour').toContain('Retour à la normale')
    await expectStoredOnce(run, before, DINNER_QUESTION, turn.said)
    await capture(page, info, '11-mode-reduit.png')

    await owner.switchAssistant('rest')
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Aujourd’hui', level: 1 })).toBeVisible()
    const field = await openPopote(page)
    await expect(page.getByRole('heading', { name: 'Je me repose' }), 'Popote dit qu’elle se repose').toBeVisible()
    await expect(field, 'on ne peut plus lui écrire').toBeDisabled()
    await expect(page.getByText('Tout le reste de l’appli marche.')).toBeVisible()
    await capture(page, info, '11-repos.png')

    await page.goto('/frigo')
    await expect(page.getByRole('heading', { name: 'Frigo', level: 1 })).toBeAttached()
    await expect(page.getByRole('link', { name: 'Ajouter', exact: true }), 'le reste de l’appli marche').toBeVisible()
    await capture(page, info, '11-frigo.png')
  } finally {
    await owner.switchAssistant('normal')
  }
}
