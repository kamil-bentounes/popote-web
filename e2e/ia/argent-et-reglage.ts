import { readFileSync } from 'node:fs'
import type { Page, TestInfo } from '@playwright/test'
import type { components } from '../../src/api/schema.d.ts'
import { capture, expect } from '../garde.ts'
import { fakeClip, playInMicrophone, type Samples } from './dictee-et-photos.ts'
import {
  ADVANCE_CENTS,
  ADVANCE_SENTENCE,
  ask,
  EXPENSE_CENTS,
  EXPENSE_SENTENCE,
  GOALS_KCAL,
  GOALS_SENTENCE,
  nextTurn,
  openPopote,
  pendingBlock,
  signIn,
  textOf,
  turnsReceived,
  type Run,
} from './scenarios.ts'

type Schemas = components['schemas']
type MoneyBlock = Schemas['ExpenseBlock'] | Schemas['AdvanceBlock']
type Advance = Schemas['AvanceDuMois']

declare global {
  interface Window {
    /** Ce que la voix de l'appareil a dit, dans l'ordre (`hearPopote`). */
    popoteSaid: string[]
  }
}

// Un montant dit : le symbole, ou le mot, de l'euro (spec Aujourd'hui § 7).
const MONEY_WORDS = /€|\beuros?\b|\bEUR\b/iu

/**
 * 8. Une dépense dictée en mode vocal : Popote parle, mais ne dit pas le montant, qu'elle affiche ; le bloc relu est la dépense de Sam,
 * en liquide, de la somme dite. Rien n'est noté avant « Valider », dans la feuille ; validée, elle est notée une fois, puis annulée.
 */
export async function cashExpense(run: Run, samples: Samples | null, info: TestInfo) {
  const { page, server } = run
  const spoken = await hearPopote(page)
  // Sur le banc, la dictée du routeur factice comprend le repas du scénario 5 : ici, elle comprend la dépense.
  if (samples === null) await page.route('**/api/v1/assistant/transcriptions', (route) => route.fulfill({ json: { text: EXPENSE_SENTENCE } }))
  await playInMicrophone(page, samples === null ? await fakeClip() : readFileSync(samples.expense))
  await signIn(run)
  const before = await server.advances()
  const earlier = await turnsReceived(page)
  await page.getByRole('button', { name: 'Parler', exact: true }).click()
  const mode = page.getByRole('dialog', { name: 'Mode vocal' })
  const turn = await nextTurn(page, earlier)
  await expect(mode.locator('[data-from="popote"]').first(), 'le mode vocal affiche la réponse').toHaveText(turn.said)

  const block = await pendingBlock(server, 'depense', 'avance')
  const { content } = block
  expect(content.payer.is_me, 'le bloc relu : Sam a payé').toBe(true)
  expect(content.cash, 'en liquide').toBe(true)
  expect(content.state, 'dite par Sam pour lui-même, elle n’attend personne').toBe('confirmed')
  expect(total(block), 'la somme dite').toBe(EXPENSE_CENTS)
  await expect.poll(async () => (await spoken()).length, 'Popote parle').toBeGreaterThan(0)
  const amounts = [content.owed, ...content.lines.map(({ amount }) => amount)].map(({ amount_cents }) => new Intl.NumberFormat('fr-FR').format(amount_cents / 100))
  for (const text of await spoken()) {
    expect(text, 'aucun montant n’est dit à voix haute').not.toMatch(MONEY_WORDS)
    for (const amount of amounts) expect(text, 'aucun montant n’est dit à voix haute').not.toMatch(new RegExp(`(?<![\\d,])${amount}(?![\\d,])`, 'u'))
  }
  await capture(page, info, '8-mode-vocal.png')

  await mode.getByRole('button', { name: 'Fermer' }).click()
  await expect(mode).toBeHidden()
  await openPopote(page)
  await expectMoneyShown(page, block)
  await expect(shownBlock(page).getByRole('button', { name: 'Valider', exact: true })).toBeVisible()
  expect(await server.advances(), 'rien n’est noté avant « Valider »').toEqual(before)
  await capture(page, info, '8-depense.png')
  await validateThenCancel(run, block, before, { kind: 'expense' }, info, '8-notee.png')
}

/**
 * 13. Une avance dite pour Léa : le bloc relu la nomme et attend sa confirmation ; il se corrige en le redisant (« Modifier »), jamais
 * « Me rembourser plutôt », réservé à ce que Sam a payé. Rien n'est noté avant « Valider » ; validée, elle est notée une fois, en
 * attente de Léa, puis annulée.
 */
export async function advanceForTheOther(run: Run, info: TestInfo) {
  const { page, server } = run
  await signIn(run)
  const before = await server.advances()
  await ask(page, ADVANCE_SENTENCE)
  const block = await pendingBlock(server, 'depense', 'avance')
  expect(block.content.payer, 'le bloc relu : Léa a payé').toEqual({ first_name: 'Léa', is_me: false })
  expect(block.content.state, 'Léa la confirmera dans son Budget').toBe('pending_confirmation')
  expect(total(block), 'la somme dite').toBe(ADVANCE_CENTS)
  await expectMoneyShown(page, block)
  const shown = shownBlock(page)
  await expect(shown.getByRole('button', { name: 'Modifier' })).toBeVisible()
  await expect(shown.getByRole('button', { name: 'Me rembourser plutôt' }), 'Sam ne se fait pas rembourser ce que Léa a payé').toHaveCount(0)
  expect(await server.advances(), 'rien n’est noté avant « Valider »').toEqual(before)
  await capture(page, info, '13-avance.png')
  await validateThenCancel(run, block, before, { payer: { first_name: 'Léa', is_me: false } }, info, '13-notee.png')
}

/**
 * 16. Un réglage : le bloc relu pose 2 200 kcal, à partir du jour que dit l'action ; rien ne change avant « Valider ». Validé, l'objectif
 * relu est celui du bloc ; puis l'objectif d'avant est remis.
 */
export async function goalsSetting(run: Run, info: TestInfo) {
  const { page, server } = run
  await signIn(run)
  const before = await server.goals()
  const earlier = before.latest
  if (earlier === null) throw new Error('Sam n’a pas d’objectifs sur l’essai : le réglage n’aurait rien à remplacer')
  expect(earlier.energy_kcal, `l’essai part d’un autre objectif que ${GOALS_KCAL} kcal`).not.toBe(GOALS_KCAL)
  await ask(page, GOALS_SENTENCE)
  const block = await pendingBlock(server, 'reglage')
  const { action, summary } = block.content
  if (action.kind !== 'set_goals') throw new Error(`le réglage relu n’est pas un objectif : ${JSON.stringify(action)}`)
  expect(action.energy_kcal, 'le réglage relu pose l’énergie dite').toBe(GOALS_KCAL)
  expect(block.can_validate, 'le réglage relu se valide').toBe(true)
  const shown = shownBlock(page)
  await expect(shown, 'le réglage affiché est celui du fil relu').toContainText(textOf(summary))
  await expect(shown.getByRole('button', { name: 'Modifier' })).toBeVisible()
  expect(await server.goals(), 'rien ne change avant « Valider »').toEqual(before)
  await capture(page, info, '16-reglage.png')

  await shown.getByRole('button', { name: 'Valider', exact: true }).click()
  await expectValidated(run, block.id)
  try {
    const { energy_kcal, protein_g, effective_from } = action
    expect((await server.goals()).latest, 'l’objectif relu est celui du réglage').toEqual({ energy_kcal, protein_g, effective_from })
    await capture(page, info, '16-valide.png')
  } finally {
    await server.changeGoals({ energy_kcal: earlier.energy_kcal, protein_g: earlier.protein_g, effective_from: (await server.goals()).effective_from_next })
  }
  expect((await server.goals()).latest, 'l’objectif d’avant est remis').toMatchObject({ energy_kcal: earlier.energy_kcal, protein_g: earlier.protein_g })
}

/**
 * La voix de l'appareil retient ce qu'elle dit et finit aussitôt sa phrase : la passe entend ce que Popote dirait, sans haut-parleur.
 * « Popote parle » est forcé pour cette page seule, sans toucher au réglage de Sam. À poser avant `page.goto`.
 */
async function hearPopote(page: Page) {
  await page.addInitScript(() => {
    window.popoteSaid = []
    speechSynthesis.speak = (utterance) => {
      window.popoteSaid.push(utterance.text)
      setTimeout(() => utterance.onend?.(new SpeechSynthesisEvent('end', { utterance })))
    }
  })
  const preferences: Schemas['Preferences'] = { person: { speak_replies: true }, device: { hands_free: false } }
  await page.route('**/api/v1/me/preferences', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: preferences }) : route.fallback()))
  return () => page.evaluate(() => window.popoteSaid)
}

/** « Valider » note la somme une fois, telle que le bloc relu l'a comprise ; la remise en état l'annule, même si la preuve échoue. */
async function validateThenCancel(run: Run, block: MoneyBlock, before: Advance[], expected: Partial<Advance>, info: TestInfo, name: string) {
  const { page, server } = run
  await shownBlock(page).getByRole('button', { name: 'Valider', exact: true }).click()
  await expectValidated(run, block.id)
  const added = (await server.advances()).filter(({ id }) => !before.some((earlier) => earlier.id === id))
  try {
    expect(added, 'la somme est notée une fois').toHaveLength(1)
    const { payer, state } = block.content
    expect(added[0], 'telle que le bloc relu l’a comprise').toMatchObject({ payer: { is_me: payer.is_me }, state, amount: { amount_cents: total(block) }, ...expected })
    await capture(page, info, name)
  } finally {
    for (const { id } of added) await server.cancelAdvance(id)
  }
  expect(await server.advances(), 'annulée, la liste relue revient à celle d’avant').toEqual(before)
}

/** Le bloc affiché dit la phrase que le serveur a écrite : la somme, ce que doit le compte joint. */
async function expectMoneyShown(page: Page, block: MoneyBlock) {
  await expect(shownBlock(page), 'le bloc affiché est celui du fil relu').toContainText(textOf(block.content.summary))
}

async function expectValidated({ server }: Run, id: string) {
  await expect.poll(async () => (await server.thread())?.last_block, 'le fil relu garde le bloc validé').toMatchObject({ id, state: 'validated' })
}

const shownBlock = (page: Page) => page.locator('[data-block]').last()

const total = ({ content }: MoneyBlock) => content.lines.reduce((sum, { amount }) => sum + amount.amount_cents, 0)
